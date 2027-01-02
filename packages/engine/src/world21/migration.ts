// #21: чистый движок переноса подтверждённого профиля v3 (#12) в профиль v4 (мир трёх карт).
// Без localStorage, записи файлов, React и браузера. Вход не изменяется: результат собран из новых объектов.
//
// Правила (решения автора от 30.12.2026 + проект URBA-21-migration):
// - уровень L (1–20) сохраняется, остаток опыта пересчитывается floor(exp × T21(L) / T12(L));
// - Контур у героев ниже 20-го снимается (hasSworn сохраняется);
// - 13 старых локаций переводятся по таблице «место + уровень», допуски — только по таблице;
// - корректный старый переход разово завершается при импорте, с поправками для Пепелища;
// - активный старый бой/поход не завершается и не награждается: переселение откладывается до выхода
//   (бои и походы помечаются rules: 'v3'), затем worldCompleteLegacyActivity переносит героя;
// - никаких новых уровней, очков, наград, зачёта О6/С6 и фиктивных визитов.
import {
  DUNGEON_BY_ID,
  LOCATION_BY_ID as LEGACY_LOCATION_BY_ID,
  STAGE_A_SAVE_VERSION,
  WORLD21_DUNGEON_BY_ID,
  WORLD21_LOCATION_BY_ID,
  WORLD_SAVE_VERSION,
  isStageAFaction,
  worldExpForLevel,
  type BattleState,
  type CharacterState,
  type DungeonState,
  type EquipmentState,
  type FactionRef,
  type GameState,
  type QuestState,
  type WorldMigrationState,
  type WorldPermit,
  type WorldState,
} from '@urba/shared';
import { expForLevel, recalcDerived } from '../progression';
import {
  isValidSavedBattle,
  isValidSavedDungeon,
  normalizeLoadedState,
  normalizeSavedBattleZones,
  validateSave,
  validateStageASaveBase,
} from '../validation';

// ---------- Публичные типы ----------

/** Отчёт о переносе: что было, что стало и почему. */
export interface WorldMigrationReport {
  /** Исходная старая локация (до перехода/переселения). */
  fromLocationId: string;
  /** Куда герой попадёт (сейчас или после выхода из боя/похода). */
  toLocationId: string;
  /** Ждёт завершения старого боя/похода. */
  deferred: boolean;
  /** На импорте завершён старый переход. */
  travelCompleted: boolean;
  /** Исходное направление перехода, если он был. */
  travelToId?: string;
  /** Итоговые допуски (сейчас или после переселения). */
  permits: WorldPermit[];
  level: number;
  expBefore: number;
  expAfter: number;
  /** Старый порог T12(level) = expForLevel(level). */
  oldThreshold: number;
  /** Новый порог T21(level) = worldExpForLevel(level). */
  newThreshold: number;
  factionBefore: FactionRef;
  factionAfter: FactionRef;
  konturRemoved: boolean;
  legacyDungeonId?: string;
  legacyDungeonBossId?: string;
  legacyBattle?: boolean;
  notes: string[];
}

export interface WorldMigrationResult {
  state: GameState | null;
  report?: WorldMigrationReport;
  error?: string;
}

export interface WorldLegacyActivityResult {
  state: GameState;
  ok: boolean;
  relocated: boolean;
  respawned: boolean;
  locationId?: string;
  error?: string;
}

/** Итог таблицы места и уровня: куда герой попадёт и какие допуски получит. */
export interface WorldMigrationPlace {
  locationId: string;
  permits: WorldPermit[];
}

// ---------- Старые данные и константы ----------

const LEGACY_MAX_LEVEL = 20;
const MIGRATION_SEED_SALT = 0x51ed270b;

const LEGACY_OSTROG_LOCATIONS = [
  'loc_shelter12',
  'loc_dump',
  'loc_old_city_ruins',
  'loc_dead_forest',
] as const;
const LEGACY_SALT_LOCATIONS = [
  'loc_salt_tract',
  'loc_salt',
  'loc_chem_floodplain',
  'loc_glass_waste',
] as const;
const LEGACY_KUZNYA_LOCATIONS = ['loc_slag_hills', 'loc_kuznya', 'loc_rust_field', 'loc_pit'] as const;
/** Все 13 старых локаций (Пепелище — бывшая локация, в новом мире её нет). */
const LEGACY_LOCATION_IDS: readonly string[] = [
  ...LEGACY_OSTROG_LOCATIONS,
  'loc_ashfield',
  ...LEGACY_SALT_LOCATIONS,
  ...LEGACY_KUZNYA_LOCATIONS,
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLegacyLocationId(value: unknown): value is string {
  return typeof value === 'string' && LEGACY_LOCATION_IDS.includes(value);
}

function isWorldPermit(value: unknown): value is WorldPermit {
  return value === 'salt' || value === 'kuznya';
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isPermitArray(value: unknown): value is WorldPermit[] {
  return Array.isArray(value) && value.every((entry) => isWorldPermit(entry));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Активный бой должен содержать участников, ход, журнал и награды: иначе экран боя упадёт. */
function isValidBattleData(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.status !== 'ongoing') return false;
  if (typeof value.enemyId !== 'string' || value.enemyId.length === 0) return false;
  if (!isRecord(value.player) || !isRecord(value.enemy)) return false;
  for (const fighter of [value.player, value.enemy]) {
    if (!isRecord(fighter)) return false;
    if (!isFiniteNumber(fighter.hp) || !isFiniteNumber(fighter.maxHp) || fighter.maxHp <= 0 || fighter.hp < 0) return false;
    if (!isFiniteNumber(fighter.maxSpirit)) return false;
  }
  if (!isFiniteNumber(value.turn) || value.turn < 1) return false;
  if (!Array.isArray(value.log) || !Array.isArray(value.history)) return false;
  if (!isRecord(value.rewards) || !isFiniteNumber(value.rewards.exp) || !isFiniteNumber(value.rewards.gold)) return false;
  return true;
}

/** Поход должен содержать известное подземелье, seed, позицию в пределах сетки и resolved-массив. */
function isValidDungeonData(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (typeof value.dungeonId !== 'string' || value.dungeonId.length === 0) return false;
  const legacy = DUNGEON_BY_ID[value.dungeonId];
  const world = WORLD21_DUNGEON_BY_ID[value.dungeonId];
  const rules = value.rules;
  const def = rules === 'v3' ? legacy : rules === 'v4' ? world : legacy ?? world;
  if (!def) return false;
  if (!isFiniteNumber(value.seed)) return false;
  if (typeof value.floor !== 'number' || !Number.isInteger(value.floor) || value.floor < 0 || value.floor >= def.floors) return false;
  if (typeof value.roomIndex !== 'number' || !Number.isInteger(value.roomIndex) || value.roomIndex < 0 || value.roomIndex >= def.roomsPerFloor) return false;
  if (!isStringArray(value.resolved)) return false;
  return true;
}

/** Полная структурная копия простых данных (объекты/массивы/примитивы). */
function cloneData<T>(value: T): T {
  if (Array.isArray(value)) return value.map((entry) => cloneData(entry)) as unknown as T;
  if (isRecord(value)) {
    const copy: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) copy[key] = cloneData(entry);
    return copy as T;
  }
  return value;
}

function uniquePermits(permits: readonly WorldPermit[]): WorldPermit[] {
  return [...new Set(permits)];
}

// ---------- Таблица места и уровня ----------

/**
 * Куда герой попадёт из старой локации при данном уровне и какие получит допуски.
 * Начальные допуски определяются только местом и минимумом региона — не заданиями.
 * Неизвестная локация → null. Уровень выше диапазона региона не мешает остаться/вернуться.
 */
export function worldMigrationPlace(locationId: string, level: number): WorldMigrationPlace | null {
  if (locationId === 'loc_ashfield') {
    // Пепелище стало подземельем у Свалки: герой появляется у входа, визит в Пепелище не засчитывается.
    return { locationId: 'loc_dump', permits: [] };
  }
  if ((LEGACY_OSTROG_LOCATIONS as readonly string[]).includes(locationId)) {
    return { locationId, permits: [] };
  }
  if ((LEGACY_SALT_LOCATIONS as readonly string[]).includes(locationId)) {
    return level >= 10
      ? { locationId, permits: ['salt'] }
      : { locationId: 'loc_shelter12', permits: [] };
  }
  if ((LEGACY_KUZNYA_LOCATIONS as readonly string[]).includes(locationId)) {
    return level >= 20
      ? { locationId, permits: ['salt', 'kuznya'] }
      : { locationId: 'loc_shelter12', permits: [] };
  }
  return null;
}

/**
 * Поправки к цели старого перехода до применения таблицы уровня:
 * dump → ashfield остаётся на Свалке; salt_tract → ashfield остаётся на Соляном тракте;
 * остальные направления ведут в toId. Неизвестное направление на Пепелище → null.
 */
export function worldLegacyTravelDestination(fromId: string, toId: string): string | null {
  if (toId === 'loc_ashfield') {
    if (fromId === 'loc_dump') return 'loc_dump';
    if (fromId === 'loc_salt_tract') return 'loc_salt_tract';
    return null;
  }
  return toId;
}

// ---------- Проверка v4 ----------

/**
 * Структурная проверка сохранения мира v4. Не требует отсутствия необязательных старых полей
 * и не отклоняет новый профиль без migration/pendingRewards. Для v3 и старых версий — false.
 */
export function validateWorldSave(raw: unknown): raw is GameState {
  if (!validateSave(raw)) return false;
  if (raw.version !== WORLD_SAVE_VERSION) return false;

  const character = raw.character;
  if (!(character.faction === null || isStageAFaction(character.faction))) return false;
  if (typeof character.hasSworn !== 'boolean') return false;

  const world = raw.world;
  if (!isRecord(world)) return false;
  if (world.schema !== 1) return false;
  if (!isNonNegativeInteger(world.seed) || !isNonNegativeInteger(world.serial) || !isNonNegativeInteger(world.rewardSerial)) {
    return false;
  }
  if (!isStringArray(world.visited) || !world.visited.every((id) => Boolean(WORLD21_LOCATION_BY_ID[id]))) return false;
  if (!isPermitArray(world.permits)) return false;
  if (!isRecord(world.encounters)) return false;
  for (const cards of Object.values(world.encounters)) {
    if (!Array.isArray(cards)) return false;
  }

  // quests — обязательный массив: без него панель заданий и обработчики падают.
  // Пустой массив не подставляем молча, чтобы не потерять прогресс.
  if (!Array.isArray(raw.quests)) return false;
  for (const quest of raw.quests) {
    if (!isRecord(quest) || typeof quest.id !== 'string' || typeof quest.status !== 'string') return false;
  }

  if (raw.pendingRewards !== undefined && !Array.isArray(raw.pendingRewards)) return false;

  if (raw.migration !== undefined) {
    const migration: unknown = raw.migration;
    if (!isRecord(migration)) return false;
    if (migration.sourceVersion !== STAGE_A_SAVE_VERSION) return false;
    if (typeof migration.migratedAt !== 'number' || !Number.isFinite(migration.migratedAt)) return false;
    if (migration.pendingRelocation !== undefined) {
      const pending: unknown = migration.pendingRelocation;
      if (!isRecord(pending)) return false;
      if (typeof pending.locationId !== 'string') return false;
      if (typeof pending.legacyLocationId !== 'string') return false;
      if (!isPermitArray(pending.permits)) return false;
    }
  }

  // Локация должна быть известна миру. Исключение — отложенное переселение
  // старого боя/похода: до его завершения герой может оставаться в старой локации.
  if (!WORLD21_LOCATION_BY_ID[raw.locationId]) {
    const pending =
      isRecord(raw.migration) && isRecord(raw.migration.pendingRelocation)
        ? raw.migration.pendingRelocation
        : null;
    if (!pending || pending.legacyLocationId !== raw.locationId) return false;
  }

  // Активные бой/поход проверяются структурно: неполные данные не должны ронять экран после загрузки.
  if (raw.dungeon !== undefined && raw.dungeon !== null && !isValidSavedDungeon(raw.dungeon)) return false;
  if (raw.battle !== undefined && raw.battle !== null && !isValidSavedBattle(raw.battle)) return false;
  return true;
}

/**
 * Нормализация v4 для загрузки: безопасные настройки по умолчанию, сверка
 * сохранённого боя с getPlayerLoadout и сведение выбора зон к одной зоне.
 * Исходный объект не мутируется.
 */
export function normalizeWorldSave(raw: unknown): GameState | null {
  if (!validateWorldSave(raw)) return null;
  return normalizeLoadedState(raw);
}

// ---------- Перенос v3 → v4 ----------

function migrationError(error: string): WorldMigrationResult {
  return { state: null, error };
}

/**
 * Переносит подтверждённое сохранение v3 в v4. Чистая функция: вход не мутируется, ничего не пишется.
 * `now` используется для savedAt, migratedAt и детерминированного seed мира.
 * Любая ошибка возвращается как { state: null, error } без исключений.
 */
export function migrateV3ToV4(raw: unknown, now?: number): WorldMigrationResult {
  try {
    // 1. Вход: только подтверждённый v3.
  // Базовая проверка v3 (версия, герой, quests) — без локации/боя/похода:
  // их конкретные ошибки миграция формирует ниже, сохраняя понятные сообщения.
  if (!validateStageASaveBase(raw)) {
      return migrationError('Перенос возможен только из подтверждённого сохранения v3 (профиль #12); v1/v2/v4 и повреждённые данные не импортируются.');
    }
    const state = raw;
    const stamp = now === undefined ? Date.now() : now;
    if (typeof stamp !== 'number' || !Number.isFinite(stamp)) {
      return migrationError('Некорректное время переноса.');
    }

    // 2. Уровень и остаток опыта: уровень сохраняется, никаких applyXp/новых уровней/очков.
    const level = state.character.level;
    if (!Number.isInteger(level) || level < 1 || level > LEGACY_MAX_LEVEL) {
      return migrationError(
        `Некорректный уровень героя ${String(level)}: ожидается целое число от 1 до ${LEGACY_MAX_LEVEL}.`,
      );
    }
    const expBefore = state.character.exp;
    const oldThreshold = expForLevel(level);
    const newThreshold = worldExpForLevel(level);
    if (!Number.isInteger(expBefore) || expBefore < 0 || expBefore >= oldThreshold) {
      return migrationError(
        `Некорректный остаток опыта ${String(expBefore)} для уровня ${level}: ожидается целое число от 0 до ${oldThreshold - 1}.`,
      );
    }
    const expAfter = Math.floor((expBefore * newThreshold) / oldThreshold);
    if (!Number.isInteger(expAfter) || expAfter < 0 || expAfter >= newThreshold) {
      return migrationError(`Остаток опыта после пересчёта вне диапазона нового уровня ${level}.`);
    }

    // 3. Контур: ниже 20-го снимается (герой — нейтрал), hasSworn сохраняется. Остальные фракции не меняются.
    const factionBefore: FactionRef = state.character.faction;
    const konturRemoved = factionBefore === 'kontur' && level < 20;
    const factionAfter: FactionRef = konturRemoved ? null : factionBefore;

    // 4. Исходная старая локация.
    const fromLocationId = state.locationId;
    if (!isLegacyLocationId(fromLocationId)) {
      return migrationError(`Неизвестная старая локация: ${String(fromLocationId)}.`);
    }

    // 5. Старый переход: проверка по старому графу и разовое завершение при импорте.
    const travelRaw: unknown = state.travel;
    const hasTravel = travelRaw !== null && travelRaw !== undefined;
    let travelToId: string | undefined;
    let travelTargetId: string | undefined;
    if (hasTravel) {
      if (!isRecord(travelRaw)) return migrationError('Старый переход повреждён: ожидается объект перехода.');
      const { fromId, toId, startedAt, endsAt } = travelRaw;
      if (typeof fromId !== 'string' || typeof toId !== 'string') {
        return migrationError('Старый переход повреждён: не указаны локации.');
      }
      if (typeof startedAt !== 'number' || !Number.isFinite(startedAt) || typeof endsAt !== 'number' || !Number.isFinite(endsAt)) {
        return migrationError('Старый переход повреждён: таймер должен быть числом.');
      }
      if (fromId !== fromLocationId) {
        return migrationError('Старый переход повреждён: путь начат не из текущей локации.');
      }
      if (!isLegacyLocationId(fromId) || !isLegacyLocationId(toId)) {
        return migrationError('Старый переход повреждён: неизвестный узел старого графа.');
      }
      const edgeExists = LEGACY_LOCATION_BY_ID[fromId]?.neighbors.some((neighbor) => neighbor.id === toId) ?? false;
      if (!edgeExists) {
        return migrationError(`Старый переход повреждён: дороги ${fromId} → ${toId} нет в старом графе.`);
      }
      const destination = worldLegacyTravelDestination(fromId, toId);
      if (!destination) {
        return migrationError(`Старый переход на Пепелище из ${fromId} невозможен.`);
      }
      travelToId = toId;
      travelTargetId = destination;
    }

    // 6. Незавершённые старые бой/поход: не терять и не завершать.
    const battleRaw: unknown = state.battle;
    const dungeonRaw: unknown = state.dungeon;
    const hasBattle = battleRaw !== null && battleRaw !== undefined;
    const hasDungeon = dungeonRaw !== null && dungeonRaw !== undefined;
    if (hasTravel && (hasBattle || hasDungeon)) {
      return migrationError('В сохранении одновременно старый переход и активный бой/поход — перенос остановлен.');
    }

    let legacyBattle = false;
    let battle: BattleState | null = null;
    if (hasBattle) {
      if (!isRecord(battleRaw)) return migrationError('Старый бой повреждён: ожидается объект боя.');
      if (battleRaw.status !== 'ongoing') {
        return migrationError(
          `Старый бой уже завершён (статус «${String(battleRaw.status)}»): награда могла быть не выдана, перенос остановлен.`,
        );
      }
      if (!isValidBattleData(battleRaw)) {
        return migrationError('Старый бой повреждён: не хватает участников, хода, журнала или наград.');
      }
      // Выбор зон старого боя сводим к одной зоне: пара из сохранения — совместимый
      // формат, а не повреждение; история прошлых ходов остаётся как есть.
      battle = normalizeSavedBattleZones({
        ...cloneData(battleRaw as unknown as BattleState),
        rules: 'v3',
      });
      legacyBattle = true;
    }

    let legacyDungeonId: string | undefined;
    let legacyDungeonBossId: string | undefined;
    let dungeon: DungeonState | null = null;
    if (hasDungeon) {
      if (!isRecord(dungeonRaw) || typeof dungeonRaw.dungeonId !== 'string') {
        return migrationError('Старый поход повреждён: не указано подземелье.');
      }
      const dungeonId = dungeonRaw.dungeonId;
      const def = DUNGEON_BY_ID[dungeonId];
      if (!def) {
        return migrationError(`Неизвестное старое подземелье: ${dungeonId}. Новые подземелья v4 в v3-сохранении невозможны.`);
      }
      if (!isValidDungeonData(dungeonRaw)) {
        return migrationError('Старый поход повреждён: не хватает seed, позиции в сетке или списка пройденных комнат.');
      }
      legacyDungeonId = dungeonId;
      legacyDungeonBossId = def.bossId;
      dungeon = { ...cloneData(dungeonRaw as unknown as DungeonState), rules: 'v3' };
    }

    // 7. Итоговая точка: цель перехода (или исходная локация) → таблица места и уровня.
    const placeSourceId = travelTargetId ?? fromLocationId;
    const place = worldMigrationPlace(placeSourceId, level);
    if (!place) {
      return migrationError(`Неизвестная старая локация: ${placeSourceId}.`);
    }
    const toLocationId = place.locationId;
    if (!WORLD21_LOCATION_BY_ID[toLocationId]) {
      return migrationError(`Итоговая локация ${toLocationId} отсутствует в мире #21.`);
    }
    const permits = uniquePermits(place.permits);
    const deferred = hasBattle || hasDungeon;

    // 8. Мир v4: посещения и допуски — только фактические/по таблице. При отложенном переносе пусто.
    const world: WorldState = {
      schema: 1,
      seed: (stamp ^ MIGRATION_SEED_SALT) >>> 0,
      serial: 0,
      rewardSerial: 0,
      visited: deferred ? [] : [toLocationId],
      permits: deferred ? [] : [...permits],
      encounters: {},
    };

    const migration: WorldMigrationState = deferred
      ? {
          sourceVersion: 3,
          migratedAt: stamp,
          pendingRelocation: {
            locationId: toLocationId,
            permits: [...permits],
            legacyLocationId: fromLocationId,
          },
        }
      : { sourceVersion: 3, migratedAt: stamp };

    // 9. Остальные поля: структурные копии, без наград и пересчёта уровней.
    const character: CharacterState = {
      name: state.character.name,
      faction: factionAfter,
      hasSworn: state.character.hasSworn,
      avatarIndex: state.character.avatarIndex,
      level,
      exp: expAfter,
      stats: { ...state.character.stats },
      freePoints: state.character.freePoints,
      hp: state.character.hp,
      spirit: state.character.spirit,
      hpUpdatedAt: state.character.hpUpdatedAt,
    };
    // Снятие Контура снижает максимум заряда: не оставляем героя с зарядом выше нового максимума.
    const derived = recalcDerived(character, state.equipment);
    character.hp = Math.min(character.hp, derived.maxHp);
    character.spirit = Math.min(character.spirit, derived.maxSpirit);
    const inventory = state.inventory.map((item) => cloneData(item));
    const equipment: EquipmentState = cloneData(state.equipment);
    const quests: QuestState[] = Array.isArray(state.quests) ? state.quests.map((quest) => cloneData(quest)) : [];
    const settings: GameState['settings'] = isRecord(state.settings) ? cloneData(state.settings) : { sound: true };

    const next: GameState = {
      version: WORLD_SAVE_VERSION,
      savedAt: stamp,
      character,
      inventory,
      equipment,
      locationId: deferred ? fromLocationId : toLocationId,
      travel: null,
      gold: state.gold,
      quests,
      dungeon,
      battle,
      ...(state.battleSource !== undefined ? { battleSource: state.battleSource } : {}),
      world,
      pendingRewards: [],
      migration,
      settings,
    };

    // 10. Проверка результата и инвариантов; при провале — ошибка без частичного состояния.
    if (!validateWorldSave(next)) {
      return migrationError('Перенос остановлен: собранное состояние не прошло проверку профиля v4.');
    }
    if (!WORLD21_LOCATION_BY_ID[toLocationId]) {
      return migrationError(`Итоговая локация ${toLocationId} отсутствует в мире #21.`);
    }
    if (!deferred && !WORLD21_LOCATION_BY_ID[next.locationId]) {
      return migrationError(`Локация героя ${next.locationId} отсутствует в мире #21.`);
    }
    if (next.character.level < 1 || next.character.level > LEGACY_MAX_LEVEL) {
      return migrationError('Перенос остановлен: уровень героя вне диапазона 1–20.');
    }
    if (!Number.isInteger(next.character.exp) || next.character.exp < 0 || next.character.exp >= newThreshold) {
      return migrationError('Перенос остановлен: остаток опыта вне нового порога.');
    }
    if (
      world.schema !== 1 ||
      typeof world.seed !== 'number' ||
      !Number.isInteger(world.seed) ||
      world.seed < 0 ||
      typeof world.serial !== 'number' ||
      typeof world.rewardSerial !== 'number' ||
      !Array.isArray(world.visited) ||
      !Array.isArray(world.permits) ||
      !isRecord(world.encounters)
    ) {
      return migrationError('Перенос остановлен: обязательные поля мира v4 не заполнены.');
    }

    // 11. Отчёт и пояснения для героя.
    const notes: string[] = [];
    if (konturRemoved) {
      notes.push(`Контур снят: герой ${level}-го уровня стал нейтралом; признак прежней присяги сохранён.`);
    }
    if (hasTravel) {
      notes.push(`Старый переход ${fromLocationId} → ${travelToId} завершён при переносе.`);
      if (travelToId === 'loc_ashfield') {
        notes.push(
          travelTargetId === 'loc_dump'
            ? 'Переход на Пепелище не засчитан: герой остаётся на Свалке.'
            : 'Переход на Пепелище не засчитан: герой остаётся на Соляном тракте; допуск Соли — по уровню.',
        );
      }
    } else if (fromLocationId === 'loc_ashfield') {
      notes.push('Пепелище не засчитано: герой перенесён ко входу на Свалку.');
    }
    if (hasDungeon) {
      notes.push(`Старый поход ${String(legacyDungeonId)} продолжается по правилам v3; награды при переносе не начислялись.`);
    } else if (hasBattle) {
      notes.push('Старый бой продолжается по правилам v3; награды при переносе не начислялись.');
    }
    if (deferred) {
      notes.push(`Герой остаётся в старой локации до выхода из старого похода/завершения старого боя; затем — переселение в ${toLocationId}.`);
    }
    if (expAfter !== expBefore) {
      notes.push(`Остаток опыта пересчитан по шкале мира: ${expBefore} → ${expAfter} (порог ${oldThreshold} → ${newThreshold}).`);
    }
    if (!deferred && permits.length > 0) {
      notes.push(`Допуски по таблице региона: ${permits.join(', ')}.`);
    }

    const report: WorldMigrationReport = {
      fromLocationId,
      toLocationId,
      deferred,
      travelCompleted: hasTravel,
      ...(travelToId !== undefined ? { travelToId } : {}),
      permits: [...permits],
      level,
      expBefore,
      expAfter,
      oldThreshold,
      newThreshold,
      factionBefore,
      factionAfter,
      konturRemoved,
      ...(legacyDungeonId !== undefined ? { legacyDungeonId } : {}),
      ...(legacyDungeonBossId !== undefined ? { legacyDungeonBossId } : {}),
      ...(legacyBattle ? { legacyBattle: true } : {}),
      notes,
    };
    return { state: next, report };
  } catch (error) {
    return migrationError(
      `Перенос остановлен из-за непредвиденной ошибки: ${error instanceof Error ? error.message : String(error)}.`,
    );
  }
}

// ---------- Завершение старого боя/похода ----------

function addVisited(visited: readonly string[], locationId: string): string[] {
  return visited.includes(locationId) ? [...visited] : [...visited, locationId];
}

/**
 * Вызывается после выхода из старого похода/завершения старого боя. Переносит героя в отложенную
 * точку (или фиксирует штатное возрождение в Убежище). При любой ошибке состояние не меняется.
 */
export function worldCompleteLegacyActivity(state: GameState): WorldLegacyActivityResult {
  const fail = (error: string): WorldLegacyActivityResult => ({
    state,
    ok: false,
    relocated: false,
    respawned: false,
    error,
  });

  const migration = state.migration;
  if (!migration || migration.pendingRelocation === undefined) {
    return fail('Нет отложенного переселения: герой уже в новом мире или перенос не требуется.');
  }
  if (state.dungeon !== null && state.dungeon !== undefined) {
    return fail('Старый поход ещё не завершён: переселение отложено до выхода.');
  }
  if (state.battle !== null && state.battle !== undefined) {
    return fail('Старый бой ещё не завершён: переселение отложено до его окончания.');
  }

  const pending: unknown = migration.pendingRelocation;
  if (!isRecord(pending)) return fail('Отложенное переселение повреждено.');
  const target = pending.locationId;
  const legacyLocationId = pending.legacyLocationId;
  const pendingPermits = pending.permits;
  if (typeof target !== 'string' || typeof legacyLocationId !== 'string' || !isPermitArray(pendingPermits)) {
    return fail('Отложенное переселение повреждено: не хватает точки, допусков или старой локации.');
  }
  if (!WORLD21_LOCATION_BY_ID[target]) {
    return fail(`Итоговая локация ${target} отсутствует в мире #21.`);
  }

  const world = state.world;
  if (
    !isRecord(world) ||
    !isStringArray(world.visited) ||
    !world.visited.every((id) => typeof id === 'string') ||
    !Array.isArray(world.permits)
  ) {
    return fail('Состояние мира v4 повреждено: некуда записать переселение.');
  }

  const cleanMigration: WorldMigrationState = {
    sourceVersion: migration.sourceVersion,
    migratedAt: migration.migratedAt,
  };

  // Выход из похода/завершение боя: герой всё ещё в старой локации — переносим в отложенную точку.
  if (state.locationId === legacyLocationId) {
    const nextWorld: WorldState = {
      ...world,
      visited: addVisited(world.visited, target),
      permits: uniquePermits(pendingPermits),
    };
    const next: GameState = {
      ...state,
      locationId: target,
      travel: null,
      world: nextWorld,
      migration: cleanMigration,
    };
    return { state: next, ok: true, relocated: true, respawned: false, locationId: target };
  }

  // Штатное возрождение после смерти: старый applyDefeatWithXp уже вернул героя в Убежище 12.
  if (state.locationId === 'loc_shelter12' && legacyLocationId !== 'loc_shelter12') {
    if (!WORLD21_LOCATION_BY_ID['loc_shelter12']) {
      return fail('Стартовая локация loc_shelter12 отсутствует в мире #21.');
    }
    const nextWorld: WorldState = {
      ...world,
      visited: addVisited(world.visited, 'loc_shelter12'),
      permits: [],
    };
    const next: GameState = {
      ...state,
      locationId: 'loc_shelter12',
      travel: null,
      world: nextWorld,
      migration: cleanMigration,
    };
    return { state: next, ok: true, relocated: false, respawned: true, locationId: 'loc_shelter12' };
  }

  // Герой оказался в другой локации: не выдумываем перенос и оставляем сохранение как есть.
  return fail('Герой оказался в другой локации: перенос не выполнен, чтобы не выдумывать маршрут.');
}
