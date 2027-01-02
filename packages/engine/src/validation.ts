// Валидация сохранения (validateSave) и миграция старых форматов.
import {
  BALANCE,
  DUNGEON_BY_ID,
  LOCATION_BY_ID,
  SAVE_KEY,
  SAVE_VERSION,
  STAGE_A_SAVE_VERSION,
  WORLD21_DUNGEON_BY_ID,
  getWorldItemDef,
  isStageAFaction,
} from '@urba/shared';
import type { AttackZone, BattleState, DungeonState, Faction, GameState, InventoryItem, TravelState } from '@urba/shared';
import { getPlayerLoadout } from './loadout';

export { SAVE_KEY, SAVE_VERSION };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((entry) => typeof entry === 'string');
}

/**
 * Действующее правило выбора зон: от 1 до max зон из 1–4 без повторов. При лимите 1
 * допустима ровно одна зона; пары и смежность больше не применяются. Проверяем форму
 * до отрисовки боя, чтобы повреждённое поле не роняло экран.
 */
function isZoneList(v: unknown, max: number): boolean {
  if (!Array.isArray(v) || v.length < 1 || v.length > max) return false;
  if (!v.every((z) => z === 1 || z === 2 || z === 3 || z === 4)) return false;
  return new Set(v).size === v.length;
}

/**
 * Совместимость сохранений до правила «одна зона»: 1–2 смежные зоны. Такие значения
 * не считаем повреждением — при загрузке от них остаётся первая зона.
 */
function isLegacyZoneList(v: unknown): boolean {
  if (!Array.isArray(v) || v.length < 1 || v.length > 2) return false;
  if (!v.every((z) => z === 1 || z === 2 || z === 3 || z === 4)) return false;
  const sorted = [...v].sort((a, b) => a - b);
  if (new Set(sorted).size !== sorted.length) return false;
  return sorted.every((z, i) => i === 0 || z === sorted[i - 1] + 1);
}

/**
 * Структурная проверка сохранённого активного боя. Намеренно не принимает
 * завершённый бой: после победы/поражения он должен быть очищен, иначе
 * загрузка вернёт игрока в уже законную схватку.
 */
export function isValidSavedBattle(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.status !== 'ongoing') return false;
  if (typeof value.enemyId !== 'string' || value.enemyId.length === 0) return false;
  if (!isRecord(value.player) || !isRecord(value.enemy)) return false;
  for (const fighter of [value.player, value.enemy]) {
    if (!isFiniteNumber(fighter.hp) || !isFiniteNumber(fighter.maxHp) || fighter.maxHp <= 0 || fighter.hp < 0) return false;
    if (!isFiniteNumber(fighter.maxSpirit) || fighter.maxSpirit < 0 || !isFiniteNumber(fighter.spirit)) return false;
    if (!isStringArray(fighter.abilities)) return false;
  }
  if (value.playerCombos !== undefined && !isStringArray(value.playerCombos)) return false;
  if (!isFiniteNumber(value.turn) || value.turn < 1) return false;
  if (!Array.isArray(value.log) || !Array.isArray(value.history)) return false;
  if (!isRecord(value.rewards) || !isFiniteNumber(value.rewards.exp) || !isFiniteNumber(value.rewards.gold)) return false;
  if (value.selectedZones !== undefined) {
    if (!isRecord(value.selectedZones)) return false;
    const { attackZones, defenseZones } = value.selectedZones;
    // Принимаем действующее правило и старый формат (1–2 смежные зоны): старый выбор
    // не должен отправлять игрока на экран восстановления, его приводит к одной зоне
    // normalizeSavedBattleZones при загрузке.
    if (!isZoneList(attackZones, BALANCE.combat.attackZonesMax) && !isLegacyZoneList(attackZones)) return false;
    if (!isZoneList(defenseZones, BALANCE.combat.defenseZonesMax) && !isLegacyZoneList(defenseZones)) return false;
    if (value.selectedZones.auto !== undefined && typeof value.selectedZones.auto !== 'boolean') return false;
  }
  return true;
}

/**
 * Приводит выбор зон активного боя к действующему правилу «одна зона»: из старой пары
 * (1–2 смежные зоны) остаётся первая зона. Старые пары — совместимый формат, а не
 * повреждение. Вход не мутируется; если менять нечего, возвращается тот же объект боя.
 */
export function normalizeSavedBattleZones(battle: BattleState): BattleState {
  const selected = battle.selectedZones;
  if (!selected) return battle;
  if (!isLegacyZoneList(selected.attackZones) || !isLegacyZoneList(selected.defenseZones)) return battle;
  const attackZones: AttackZone[] = [selected.attackZones[0]];
  const defenseZones: AttackZone[] = [selected.defenseZones[0]];
  if (attackZones.length === selected.attackZones.length && defenseZones.length === selected.defenseZones.length) {
    return battle;
  }
  return {
    ...battle,
    selectedZones: { attackZones, defenseZones, ...(selected.auto !== undefined ? { auto: selected.auto } : {}) },
  };
}

/** Структурная проверка активного похода: известное подземелье, seed, позиция, resolved. */
export function isValidSavedDungeon(value: unknown): boolean {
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

/**
 * Безопасные настройки: отсутствие/повреждение settings не должно ронять экран.
 * Это единственное поле, которое восстанавливается молча; остальные обязательные
 * данные (quests, locationId, бой/поход) проверяются до отрисовки.
 */
export function withSafeSettings(state: GameState): GameState {
  const source = isRecord((state as unknown as Record<string, unknown>).settings)
    ? ((state as unknown as Record<string, unknown>).settings as Record<string, unknown>)
    : {};
  const settings: GameState['settings'] = {
    ...(source as Partial<GameState['settings']>),
    sound: typeof source.sound === 'boolean' ? source.sound : true,
  };
  if (typeof source.battleTutorialDone === 'boolean') settings.battleTutorialDone = source.battleTutorialDone;
  else delete settings.battleTutorialDone;
  return { ...state, settings };
}

/**
 * Сверяет сохранённый бой с фактическим набором героя на его уровне. Старый v3-бой
 * без playerCombos не должен открывать все связки, а abilities не могут содержать
 * приёмы вне getPlayerLoadout. Для v1/v2 поведение не меняем.
 */
export function reconcileBattleLoadout(state: GameState): GameState {
  if (state.version < STAGE_A_SAVE_VERSION || !state.battle) return state;
  const battle = state.battle;
  const loadout = getPlayerLoadout(state.character.level);
  const abilities = battle.player.abilities.filter((id) => loadout.abilities.includes(id));
  const currentCombos = battle.playerCombos ?? loadout.combos;
  const combos = currentCombos.filter((id) => loadout.combos.includes(id));
  const sameAbilities = abilities.length === battle.player.abilities.length;
  const sameCombos = battle.playerCombos !== undefined && combos.length === battle.playerCombos.length;
  if (sameAbilities && sameCombos) return state;
  return {
    ...state,
    battle: {
      ...battle,
      player: { ...battle.player, abilities },
      playerCombos: combos,
    },
  };
}

/**
 * Нормализация загруженного состояния: безопасные настройки, сверка набора героя
 * с уровнем и приведение выбора зон активного боя к правилу «одна зона». Исходные
 * данные не мутируются.
 */
export function normalizeLoadedState(state: GameState): GameState {
  const withLoadout = reconcileBattleLoadout(withSafeSettings(state));
  const withFreshItems = refreshV4ItemSnapshots(withLoadout);
  if (!withFreshItems.battle) return withFreshItems;
  const battle = normalizeSavedBattleZones(withFreshItems.battle);
  return battle === withFreshItems.battle ? withFreshItems : { ...withFreshItems, battle };
}

/**
 * task-28: старые v4-сейвы хранят снимок предмета. «Винтовка выжившего» получила
 * новые статы (4–8 + сила), поэтому её экземпляры в v4-сохранениях обновляем из
 * каталога при загрузке. UID и прочность сохраняются; остальные предметы не трогаем.
 * Для v3/v2 снимки не обновляем: это legacy-совместимость.
 */
const REFRESHED_V4_ITEM_IDS = new Set(['w_survivor_rifle']);

function refreshV4Item(item: InventoryItem): InventoryItem {
  if (!item || !REFRESHED_V4_ITEM_IDS.has(item.id)) return item;
  const current = getWorldItemDef(item.id);
  if (!current) return item;
  const next: InventoryItem = { ...current, uid: item.uid };
  if (item.durability !== undefined) {
    next.durability = Math.min(item.durability, next.maxDurability ?? item.durability);
  }
  if (item.maxDurability !== undefined) next.maxDurability = current.maxDurability ?? item.maxDurability;
  return next;
}

function refreshV4ItemSnapshots(state: GameState): GameState {
  if (state.version < 4) return state;
  let changed = false;
  const equipment: GameState['equipment'] = { ...state.equipment };
  for (const slot of Object.keys(equipment) as (keyof GameState['equipment'])[]) {
    const item = equipment[slot];
    if (!item) continue;
    const next = refreshV4Item(item);
    if (next !== item) {
      equipment[slot] = next;
      changed = true;
    }
  }
  let inventory = state.inventory;
  if (Array.isArray(state.inventory)) {
    let inventoryChanged = false;
    inventory = state.inventory.map((item) => {
      const next = refreshV4Item(item);
      if (next !== item) inventoryChanged = true;
      return next;
    });
    if (inventoryChanged) changed = true;
  }
  return changed ? { ...state, equipment, inventory } : state;
}

/** Проверка минимально необходимой структуры сохранения. */
export function validateSave(raw: unknown): raw is GameState {
  if (!isRecord(raw)) return false;
  if (!isRecord(raw.character)) return false;
  const ch = raw.character;
  if (typeof ch.name !== 'string' || typeof ch.level !== 'number' || !isRecord(ch.stats)) return false;
  if (!Array.isArray(raw.inventory)) return false;
  if (!isRecord(raw.equipment)) return false;
  if (typeof raw.locationId !== 'string' || typeof raw.gold !== 'number') return false;
  if (typeof raw.version !== 'number' || typeof raw.savedAt !== 'number') return false;
  return true;
}

/** Исторический алиас validateSave. */
export const validateState = validateSave;

/**
 * Проверка сохранения нового профиля #12 (v3). Старые v1/v2 сюда не подходят:
 * перенос старых героев не выполняется. Старый ключ читает прежняя версия.
 */
export function validateStageASaveBase(raw: unknown): raw is GameState {
  if (!validateSave(raw)) return false;
  if (raw.version !== STAGE_A_SAVE_VERSION) return false;
  const ch = raw.character;
  if (!(ch.faction === null || isStageAFaction(ch.faction))) return false;
  if (typeof ch.hasSworn !== 'boolean') return false;
  // Без quests экран задания и обработчики падают; пустой массив не подставляем,
  // чтобы не потерять прогресс молча — это повод для экрана восстановления.
  if (!Array.isArray(raw.quests)) return false;
  return true;
}

export function validateStageASave(raw: unknown): raw is GameState {
  if (!validateStageASaveBase(raw)) return false;
  if (!LOCATION_BY_ID[raw.locationId]) return false;
  if (raw.battle !== undefined && raw.battle !== null && !isValidSavedBattle(raw.battle)) return false;
  if (raw.dungeon !== undefined && raw.dungeon !== null && !isValidSavedDungeon(raw.dungeon)) return false;
  return true;
}

/**
 * Нормализация v3 для загрузки: проверяет структуру и восстанавливает только
 * безопасные настройки, а выбор зон старого боя сводит к одной зоне. Возвращает
 * новый объект, исходные данные не мутирует.
 */
export function normalizeStageASave(raw: unknown): GameState | null {
  if (!validateStageASave(raw)) return null;
  return normalizeLoadedState(raw);
}

// ---------- Миграция v1 (прототип, старый сеттинг) → v2 ----------

const OLD_FACTIONS: Record<string, Faction> = { light: 'ark', dark: 'ash', chaos: 'rusted' };
const OLD_LOCATIONS: Record<string, string> = {
  loc_haven: 'loc_shelter12',
  loc_forest: 'loc_dead_forest',
  loc_ruins: 'loc_old_city_ruins',
};
const OLD_ITEMS: Record<string, string> = {
  w_rusty_sword: 'w_rusty_pistol',
  w_iron_axe: 'w_sawed_shotgun',
  w_iron_axe_plus: 'w_sawed_shotgun_plus',
  w_hunting_spear: 'w_patrol_revolver',
  w_bone_club: 'w_heavy_crossbow',
  w_shadow_dagger: 'w_shadow_sniper',
  w_apprentice_staff: 'w_survivor_rifle',
  w_steel_sword: 'w_assault_rifle',
  w_steel_sword_plus: 'w_assault_rifle_plus',
  w_warden_glaive: 'w_psionic_mg',
  h_leather_cap: 'h_dust_helmet',
  h_iron_helm: 'h_army_helmet',
  h_iron_helm_plus: 'h_army_helmet_plus',
  c_padded_jacket: 'c_padded_vest',
  c_chain_mail: 'c_chain_vest',
  b_leather_belt: 'b_scrap_belt',
  b_iron_belt: 'b_heavy_belt',
  l_cloth_pants: 'l_knee_pads',
  l_iron_greaves: 'l_combat_greaves',
  s_wooden_shield: 's_scrap_shield',
  s_wooden_shield_plus: 's_scrap_shield_plus',
  p_small_heal: 'p_small_stim',
  p_greater_heal: 'p_field_medkit',
  p_spirit_tonic: 'p_antirad',
  q_silver_herb: 'q_serum',
  q_guard_seal: 'q_drone_chip',
};
const OLD_QUESTS: Record<string, string> = {
  qst_brigands: 'qst_raiders',
  qst_silver_herb: 'qst_serum',
  qst_visit_healer: 'qst_visit_medic',
};

function mapLocationId(id: unknown): string {
  if (typeof id !== 'string') return 'loc_shelter12';
  const mapped = OLD_LOCATIONS[id] ?? id;
  return LOCATION_BY_ID[mapped] ? mapped : 'loc_shelter12';
}

function mapItem(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const id = typeof raw.id === 'string' ? OLD_ITEMS[raw.id] ?? raw.id : raw.id;
  return { ...raw, id };
}

function mapDungeon(raw: unknown): DungeonState | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.seed !== 'number' || typeof raw.floor !== 'number' || typeof raw.roomIndex !== 'number') return null;
  if (!Array.isArray(raw.resolved)) return null;
  const dungeonId = typeof raw.dungeonId === 'string' ? raw.dungeonId : 'dungeon_bunker';
  return {
    dungeonId,
    seed: raw.seed,
    floor: raw.floor,
    roomIndex: raw.roomIndex,
    resolved: raw.resolved.filter((r): r is string => typeof r === 'string'),
  };
}

/** Миграция старых форматов. v1 (прототип) конвертируется в v2; прочие версии отклоняются. */
export function migrate(raw: unknown): GameState | null {
  if (!isRecord(raw)) return null;
  if (raw.version === 1) {
    const legacy = raw as Record<string, unknown>;
    if (!isRecord(legacy.character)) return null;
    const ch = legacy.character as Record<string, unknown>;
    const faction = typeof ch.faction === 'string' ? OLD_FACTIONS[ch.faction] ?? ch.faction : 'ark';
    const equipmentRaw = isRecord(legacy.equipment) ? legacy.equipment : {};
    const equipment: Record<string, unknown> = {};
    for (const [slot, item] of Object.entries(equipmentRaw)) equipment[slot] = mapItem(item);
    const inventory = Array.isArray(legacy.inventory) ? legacy.inventory.map(mapItem) : [];
    const quests = Array.isArray(legacy.quests)
      ? legacy.quests
          .filter(isRecord)
          .map((q) => ({ ...q, id: typeof q.id === 'string' ? OLD_QUESTS[q.id] ?? q.id : q.id }))
      : [];
    let travel: TravelState | null = null;
    if (isRecord(legacy.travel)) {
      const t = legacy.travel;
      if (typeof t.startedAt === 'number' && typeof t.endsAt === 'number') {
        travel = {
          fromId: mapLocationId(t.fromId),
          toId: mapLocationId(t.toId),
          startedAt: t.startedAt,
          endsAt: t.endsAt,
        };
      }
    }
    const migrated: GameState = {
      ...(legacy as unknown as GameState),
      version: SAVE_VERSION,
      character: { ...(ch as unknown as GameState['character']), faction },
      equipment: equipment as GameState['equipment'],
      inventory: inventory as GameState['inventory'],
      quests: quests as GameState['quests'],
      locationId: mapLocationId(legacy.locationId),
      travel,
      dungeon: mapDungeon(legacy.dungeon),
      battle: null,
      battleSource: 'location',
    };
    return validateSave(migrated) ? migrated : null;
  }
  if (raw.version !== SAVE_VERSION) return null;
  if (!validateSave(raw)) return null;
  return raw;
}
