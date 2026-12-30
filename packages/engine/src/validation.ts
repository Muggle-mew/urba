// Валидация сохранения (validateSave) и миграция старых форматов.
import {
  DUNGEON_BY_ID,
  ENEMY_BY_ID,
  LOCATION_BY_ID,
  SAVE_KEY,
  SAVE_VERSION,
  STAGE_A_SAVE_VERSION,
  isStageAFaction,
} from '@urba/shared';
import type {
  BattleState,
  CharacterState,
  DungeonState,
  EquipmentState,
  Faction,
  GameState,
  InventoryItem,
  QuestState,
  TravelState,
} from '@urba/shared';
import { getPlayerLoadout } from './loadout';

export { SAVE_KEY, SAVE_VERSION };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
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

// ---------- Строгая проверка и безопасная нормализация сохранения v3 (#12) ----------

// Причины, по которым v3-сохранение нельзя открыть без риска для исходника.
// `version` — неизвестная/чужая версия (включая v1/v2: перенос старых героев не выполняется).
export type StageASaveProblem =
  | 'json' // строка не разбирается как JSON (определяется до нормализации, в репозитории)
  | 'not-object'
  | 'version'
  | 'character'
  | 'inventory'
  | 'equipment'
  | 'location'
  | 'travel'
  | 'quests'
  | 'dungeon'
  | 'battle'
  | 'settings'
  | 'structure';

export type NormalizeStageASaveResult =
  | { ok: true; state: GameState; normalized: boolean }
  | { ok: false; problem: StageASaveProblem };

const EQUIP_SLOTS = ['weapon', 'shield', 'head', 'chest', 'waist', 'legs'] as const;
const ITEM_KINDS = ['weapon', 'armor', 'shield', 'consumable', 'quest'];
const BATTLE_STATUSES = ['ongoing', 'victory', 'defeat', 'draw'];
const BEHAVIORS = ['aggressive', 'defensive', 'tactical'];
const LOG_TONES = ['normal', 'damage', 'heal', 'crit', 'effect', 'system'];
const EFFECT_KINDS = ['dot', 'buff', 'debuff', 'hot'];
const STAT_KEYS = ['strength', 'dexterity', 'intuition', 'intelligence'] as const;
const ARMOR_ZONES = ['1', '2', '3', '4'] as const;

function isNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function isNumberArray(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((x) => isNumber(x));
}

/**
 * Предмет инвентаря/экипировки. Требуем только то, без чего интерфейс и правила
 * не смогут безопасно отрисовать и применить предмет; остальные поля берутся из справочника.
 */
function isItemLike(v: unknown): v is Record<string, unknown> {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    typeof v.uid === 'string' &&
    typeof v.name === 'string' &&
    typeof v.kind === 'string' &&
    ITEM_KINDS.includes(v.kind)
  );
}

function isCharacterV3(ch: unknown): ch is CharacterState {
  if (!isRecord(ch)) return false;
  if (typeof ch.name !== 'string') return false;
  if (!(ch.faction === null || isStageAFaction(ch.faction))) return false;
  if (typeof ch.hasSworn !== 'boolean') return false;
  if (!isNumber(ch.avatarIndex) || !isNumber(ch.level) || !isNumber(ch.exp)) return false;
  if (!isNumber(ch.freePoints) || !isNumber(ch.hp) || !isNumber(ch.spirit) || !isNumber(ch.hpUpdatedAt)) {
    return false;
  }
  const stats = ch.stats;
  if (!isRecord(stats)) return false;
  return STAT_KEYS.every((key) => isNumber(stats[key]));
}

function isTravelV3(raw: unknown): raw is TravelState {
  if (!isRecord(raw)) return false;
  if (typeof raw.fromId !== 'string' || !LOCATION_BY_ID[raw.fromId]) return false;
  if (typeof raw.toId !== 'string' || !LOCATION_BY_ID[raw.toId]) return false;
  return isNumber(raw.startedAt) && isNumber(raw.endsAt);
}

function isQuestStateV3(raw: unknown): raw is QuestState {
  return (
    isRecord(raw) &&
    typeof raw.id === 'string' &&
    (raw.status === 'active' || raw.status === 'completed' || raw.status === 'rewarded') &&
    isNumber(raw.progress)
  );
}

function isDungeonV3(raw: unknown): raw is DungeonState {
  if (!isRecord(raw)) return false;
  if (typeof raw.dungeonId !== 'string' || !DUNGEON_BY_ID[raw.dungeonId]) return false;
  return (
    isNumber(raw.seed) &&
    isNumber(raw.floor) &&
    isNumber(raw.roomIndex) &&
    isStringArray(raw.resolved)
  );
}

function isCombatantV3(raw: unknown): boolean {
  if (!isRecord(raw)) return false;
  if (typeof raw.name !== 'string') return false;
  for (const key of [
    'level',
    'hp',
    'maxHp',
    'spirit',
    'maxSpirit',
    'minDamage',
    'maxDamage',
    'critChance',
    'dodgeChance',
    'parryChance',
    'weaponMastery',
    'damageMultiplier',
  ]) {
    if (!isNumber(raw[key])) return false;
  }
  const armor = raw.armor;
  if (!isRecord(armor)) return false;
  if (!ARMOR_ZONES.every((zone) => isNumber(armor[zone]))) return false;
  if (!Array.isArray(raw.effects)) return false;
  for (const effect of raw.effects) {
    if (
      !isRecord(effect) ||
      typeof effect.id !== 'string' ||
      typeof effect.name !== 'string' ||
      !isNumber(effect.turnsLeft) ||
      !isNumber(effect.value) ||
      typeof effect.kind !== 'string' ||
      !EFFECT_KINDS.includes(effect.kind)
    ) {
      return false;
    }
  }
  return isStringArray(raw.abilities);
}

/**
 * Сохранённый бой v3. `player.abilities` и `playerCombos` здесь только проверяются на форму:
 * их содержимое при загрузке всё равно сверяется с getPlayerLoadout (см. normalizeBattleV3).
 */
function isBattleV3(raw: unknown): raw is BattleState {
  if (!isRecord(raw)) return false;
  if (!isCombatantV3(raw.player) || !isCombatantV3(raw.enemy)) return false;
  if (typeof raw.enemyId !== 'string' || !ENEMY_BY_ID[raw.enemyId]) return false;
  if (typeof raw.behavior !== 'string' || !BEHAVIORS.includes(raw.behavior)) return false;
  if (!isNumber(raw.turn)) return false;
  if (typeof raw.status !== 'string' || !BATTLE_STATUSES.includes(raw.status)) return false;
  if (raw.bossPhase !== 1 && raw.bossPhase !== 2) return false;
  if (!Array.isArray(raw.log)) return false;
  for (const entry of raw.log) {
    if (
      !isRecord(entry) ||
      !isNumber(entry.id) ||
      !isNumber(entry.turn) ||
      typeof entry.text !== 'string' ||
      typeof entry.tone !== 'string' ||
      !LOG_TONES.includes(entry.tone)
    ) {
      return false;
    }
  }
  if (!Array.isArray(raw.history)) return false;
  for (const turn of raw.history) {
    if (
      !isRecord(turn) ||
      !isNumberArray(turn.playerAttackZones) ||
      !isNumberArray(turn.playerDefenseZones) ||
      !isNumberArray(turn.enemyAttackZones) ||
      !isNumberArray(turn.enemyDefenseZones)
    ) {
      return false;
    }
  }
  if (!isRecord(raw.rewards) || !isNumber(raw.rewards.exp) || !isNumber(raw.rewards.gold)) return false;
  if (raw.rewards.itemId !== undefined && typeof raw.rewards.itemId !== 'string') return false;
  if (raw.playerCombos !== undefined && !isStringArray(raw.playerCombos)) return false;
  return true;
}

/** Настройки безопасно восстанавливаются: отсутствие sound = включённый звук. */
function normalizeSettings(raw: unknown): { settings: GameState['settings']; normalized: boolean } | null {
  if (raw === undefined) return { settings: { sound: true }, normalized: true };
  if (!isRecord(raw)) return null;
  if (raw.sound !== undefined && typeof raw.sound !== 'boolean') return null;
  if (raw.battleTutorialDone !== undefined && typeof raw.battleTutorialDone !== 'boolean') return null;
  const settings: GameState['settings'] = {
    sound: raw.sound === undefined ? true : (raw.sound as boolean),
    ...(typeof raw.battleTutorialDone === 'boolean' ? { battleTutorialDone: raw.battleTutorialDone } : {}),
  };
  // battleTutorialDone — необязательный флаг: его отсутствие не является восстановлением.
  const normalized = raw.sound === undefined;
  return { settings, normalized };
}

function sameStringList(actual: unknown, expected: readonly string[]): boolean {
  return (
    isStringArray(actual) &&
    actual.length === expected.length &&
    actual.every((value, index) => value === expected[index])
  );
}

/**
 * Сверка набора героя в сохранённом бою v3: abilities и playerCombos берутся из
 * getPlayerLoadout(level). Отсутствующий/подменённый playerCombos не должен открывать
 * связки и навыки, которых у героя нет (обход сохранённым боем).
 */
function normalizeBattleV3(raw: BattleState, level: number): { battle: BattleState; normalized: boolean } {
  const loadout = getPlayerLoadout(level);
  const player = raw.player;
  const normalized =
    !sameStringList(player.abilities, loadout.abilities) ||
    !sameStringList(raw.playerCombos, loadout.combos);
  if (!normalized) return { battle: raw, normalized: false };
  return {
    battle: {
      ...raw,
      player: { ...player, abilities: [...loadout.abilities] },
      playerCombos: [...loadout.combos],
    },
    normalized: true,
  };
}

/**
 * Нормализует только безопасно восстановимое и проверяет всё остальное до отрисовки.
 * - отсутствующий settings → { sound: true } (и отсутствие savedAt/battleSource);
 * - сохранённый бой v3 → abilities/playerCombos сверяются с getPlayerLoadout(level);
 * - всё остальное (нет quests, невалидный locationId, неполные battle/dungeon/travel,
 *   битый JSON до вызова, неизвестная версия) → отказ, исходник не изменяется.
 */
export function normalizeStageASave(raw: unknown): NormalizeStageASaveResult {
  if (!isRecord(raw)) return { ok: false, problem: 'not-object' };
  // Чужая/неизвестная версия и v1/v2: перенос старых героев не выполняется.
  if (raw.version !== STAGE_A_SAVE_VERSION) return { ok: false, problem: 'version' };
  if (!isCharacterV3(raw.character)) return { ok: false, problem: 'character' };
  if (!Array.isArray(raw.inventory) || !raw.inventory.every(isItemLike)) {
    return { ok: false, problem: 'inventory' };
  }
  if (!isRecord(raw.equipment)) return { ok: false, problem: 'equipment' };
  for (const [slot, item] of Object.entries(raw.equipment)) {
    if (!(EQUIP_SLOTS as readonly string[]).includes(slot) || !isItemLike(item)) {
      return { ok: false, problem: 'equipment' };
    }
  }
  if (typeof raw.locationId !== 'string' || !LOCATION_BY_ID[raw.locationId]) {
    return { ok: false, problem: 'location' };
  }
  if (!(raw.travel === null || isTravelV3(raw.travel))) return { ok: false, problem: 'travel' };
  if (!isNumber(raw.gold)) return { ok: false, problem: 'structure' };
  if (!Array.isArray(raw.quests) || !raw.quests.every(isQuestStateV3)) {
    return { ok: false, problem: 'quests' };
  }
  if (!(raw.dungeon === null || isDungeonV3(raw.dungeon))) return { ok: false, problem: 'dungeon' };
  let battle: BattleState | null = null;
  if (raw.battle !== undefined && raw.battle !== null) {
    if (!isBattleV3(raw.battle)) return { ok: false, problem: 'battle' };
    battle = raw.battle;
  }
  let battleSource: 'location' | 'dungeon' = 'location';
  if (raw.battleSource !== undefined) {
    if (raw.battleSource !== 'location' && raw.battleSource !== 'dungeon') {
      return { ok: false, problem: 'battle' };
    }
    battleSource = raw.battleSource;
  }
  const settingsRes = normalizeSettings(raw.settings);
  if (!settingsRes) return { ok: false, problem: 'settings' };

  let normalized = settingsRes.normalized || raw.battleSource === undefined;
  let normalizedBattle: BattleState | null = battle;
  if (battle) {
    const res = normalizeBattleV3(battle, (raw.character as CharacterState).level);
    normalizedBattle = res.battle;
    if (res.normalized) normalized = true;
  }
  const savedAt = isNumber(raw.savedAt) ? raw.savedAt : Date.now();
  if (!isNumber(raw.savedAt)) normalized = true;

  const state: GameState = {
    version: STAGE_A_SAVE_VERSION,
    savedAt,
    character: raw.character as CharacterState,
    inventory: raw.inventory as unknown as InventoryItem[],
    equipment: raw.equipment as EquipmentState,
    locationId: raw.locationId,
    travel: raw.travel as TravelState | null,
    gold: raw.gold,
    quests: raw.quests as QuestState[],
    dungeon: raw.dungeon as DungeonState | null,
    battle: normalizedBattle,
    battleSource,
    settings: settingsRes.settings,
  };
  return { ok: true, state, normalized };
}

/**
 * Проверка сохранения нового профиля #12 (v3). Старые v1/v2 сюда не подходят:
 * перенос старых героев не выполняется. Старый ключ читает прежняя версия.
 * Сохранение считается пригодным, если normalizeStageASave может безопасно его открыть
 * (в частности, отсутствующий settings восстанавливается значением по умолчанию).
 */
export function validateStageASave(raw: unknown): raw is GameState {
  return normalizeStageASave(raw).ok;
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
