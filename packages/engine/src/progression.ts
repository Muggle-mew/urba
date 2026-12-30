// Опыт, уровни, производные характеристики и создание персонажа. Чистые функции.
import {
  BALANCE,
  FACTIONS,
  LOCATION_BY_ID,
  STAGE_A_FACTIONS,
  STARTING_RESOURCES,
  STARTING_STATS,
  WORLD21_MAX_LEVEL,
  getItemDef,
  isLegacyFaction,
  isStageAFaction,
  stageAStatBonus,
  worldExpForLevel,
} from '@urba/shared';
import type {
  ArmorByZone,
  CharacterState,
  CharacterStats,
  DerivedStats,
  EquipmentState,
  Faction,
  GameState,
  InventoryItem,
} from '@urba/shared';

/** Порог опыта для перехода на следующий уровень (exp(1)=100, далее ×1.2). */
export function expForLevel(level: number): number {
  const l = Math.max(1, Math.floor(level));
  return Math.round(BALANCE.progression.baseExp * Math.pow(BALANCE.progression.expGrowth, l - 1));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sumBonuses(equipment: EquipmentState) {
  const total = {
    strength: 0,
    dexterity: 0,
    intuition: 0,
    intelligence: 0,
    maxHp: 0,
    maxSpirit: 0,
    critChance: 0,
    dodgeChance: 0,
    parryChance: 0,
  };
  for (const item of Object.values(equipment)) {
    const b = item?.bonuses;
    if (!b) continue;
    total.strength += b.strength ?? 0;
    total.dexterity += b.dexterity ?? 0;
    total.intuition += b.intuition ?? 0;
    total.intelligence += b.intelligence ?? 0;
    total.maxHp += b.maxHp ?? 0;
    total.maxSpirit += b.maxSpirit ?? 0;
    total.critChance += b.critChance ?? 0;
    total.dodgeChance += b.dodgeChance ?? 0;
    total.parryChance += b.parryChance ?? 0;
  }
  return total;
}

export function totalStats(stats: CharacterStats, equipment: EquipmentState): CharacterStats {
  const b = sumBonuses(equipment);
  return {
    strength: stats.strength + b.strength,
    dexterity: stats.dexterity + b.dexterity,
    intuition: stats.intuition + b.intuition,
    intelligence: stats.intelligence + b.intelligence,
  };
}

/**
 * Действующие характеристики героя: постоянные очки + экипировка + бонус новой фракции.
 * У v2-героев старый фракционный бонус уже лежит в character.stats, поэтому stageAStatBonus = 0.
 */
export function effectiveStats(
  character: Pick<CharacterState, 'stats' | 'faction'>,
  equipment: EquipmentState,
): CharacterStats {
  const base = totalStats(character.stats, equipment);
  const f = stageAStatBonus(character.faction);
  return {
    strength: base.strength + f.strength,
    dexterity: base.dexterity + f.dexterity,
    intuition: base.intuition + f.intuition,
    intelligence: base.intelligence + f.intelligence,
  };
}

/** Производные характеристики персонажа с учётом экипировки и фракции. Формулы не менялись. */
export function recalcDerived(
  character: Pick<CharacterState, 'stats' | 'level' | 'faction'>,
  equipment: EquipmentState,
): DerivedStats {
  const c = BALANCE.combat;
  const bonus = sumBonuses(equipment);
  const stats = effectiveStats(character, equipment);
  const legacyFaction = isLegacyFaction(character.faction) ? FACTIONS[character.faction] : undefined;
  const newFaction = isStageAFaction(character.faction) ? STAGE_A_FACTIONS[character.faction] : undefined;
  const hpBonus = legacyFaction?.hpBonus ?? newFaction?.bonus.hp ?? 0;
  const spiritBonus = legacyFaction?.spiritBonus ?? newFaction?.bonus.spirit ?? 0;
  const critBonus = legacyFaction?.critBonus ?? newFaction?.bonus.critChance ?? 0;
  const damageMultiplier = legacyFaction?.damageMultiplier ?? newFaction?.bonus.damageMul ?? 1;
  const weapon = equipment.weapon;

  const weaponMastery = 1 + Math.floor((character.level - 1) / 5);
  const masteryMultiplier = 1 + (weaponMastery - 1) * 0.05;

  const baseMin = weapon?.damageMin ?? c.unarmedMinDamage;
  const baseMax = weapon?.damageMax ?? c.unarmedMaxDamage;

  const minDamage = (baseMin + stats.strength * c.minDamagePerStrength) * masteryMultiplier;
  const maxDamage = (baseMax + stats.strength * c.maxDamagePerStrength) * masteryMultiplier;

  const armor: ArmorByZone = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const item of Object.values(equipment)) {
    if (!item?.armor) continue;
    for (const z of [1, 2, 3, 4] as const) {
      armor[z] += item.armor[z] ?? 0;
    }
  }

  const maxHp =
    c.hpBase +
    stats.strength * c.hpPerStrength +
    character.level * c.hpPerLevel +
    hpBonus +
    bonus.maxHp;
  const maxSpirit = c.spiritBase + stats.intelligence * c.spiritPerIntelligence + spiritBonus + bonus.maxSpirit;

  const critChance = clamp(
    c.critBase + stats.intuition * c.critPerIntuition + bonus.critChance + critBonus,
    0,
    c.maxChance,
  );
  const dodgeChance = clamp(
    c.dodgeBase + stats.dexterity * c.dodgePerDexterity + bonus.dodgeChance,
    0,
    c.maxChance,
  );
  const parryChance = clamp(
    c.parryBase + stats.strength * c.parryPerStrength + bonus.parryChance,
    0,
    c.maxChance,
  );

  return {
    maxHp: Math.round(maxHp),
    maxSpirit: Math.round(maxSpirit),
    minDamage: Math.round(minDamage * 10) / 10,
    maxDamage: Math.round(maxDamage * 10) / 10,
    armor,
    critChance,
    dodgeChance,
    parryChance,
    weaponMastery,
    damageMultiplier,
  };
}

export interface ExperienceResult {
  state: GameState;
  leveledUp: number[];
}

/**
 * Начисляет опыт, повышает уровни и очки характеристик. Возвращает новое состояние.
 * applyXp — имя из ТЗ; applyExperience — исторический алиас.
 */
export function applyXp(state: GameState, amount: number): ExperienceResult {
  const leveledUp: number[] = [];
  // #21: у схемы v4 своя кривая до 30-го уровня; v2/v3 сохраняют прежнюю шкалу.
  const isWorld = state.version >= 4;
  const maxLevel = isWorld ? WORLD21_MAX_LEVEL : BALANCE.progression.maxLevel;
  const thresholdOf = isWorld ? worldExpForLevel : expForLevel;
  let level = state.character.level;
  let exp = state.character.exp + Math.max(0, Math.floor(amount));
  let freePoints = state.character.freePoints;

  while (level < maxLevel && exp >= thresholdOf(level)) {
    exp -= thresholdOf(level);
    level += 1;
    freePoints += BALANCE.progression.pointsPerLevel;
    leveledUp.push(level);
  }
  // На максимальном уровне опыт не копится: v4 показывает «Максимальный уровень», старые схемы — прежний зажим.
  if (level >= maxLevel) {
    exp = isWorld ? 0 : Math.min(exp, expForLevel(level) - 1);
  }

  const next: GameState = {
    ...state,
    character: { ...state.character, level, exp, freePoints },
  };
  const derived = recalcDerived(next.character, next.equipment);
  next.character = {
    ...next.character,
    hp: clamp(next.character.hp, 0, derived.maxHp),
    spirit: clamp(next.character.spirit, 0, derived.maxSpirit),
  };
  return { state: next, leveledUp };
}

export const applyExperience = applyXp;

/** Распределение свободного очка в характеристику. */
export function spendStatPoint(state: GameState, stat: keyof CharacterStats): GameState {
  if (state.character.freePoints <= 0) return state;
  const next: GameState = {
    ...state,
    character: {
      ...state.character,
      freePoints: state.character.freePoints - 1,
      stats: { ...state.character.stats, [stat]: state.character.stats[stat] + 1 },
    },
  };
  return next;
}

/** Характеристики с учётом бонусов (для отображения). */
export function recalcDerivedFromState(state: GameState): DerivedStats {
  return recalcDerived(state.character, state.equipment);
}

/** Создание начального состояния после экрана создания персонажа. */
export function createInitialState(faction: Faction, name: string, avatarIndex: number, now: number = Date.now()): GameState {
  const f = FACTIONS[faction];
  const stats: CharacterStats = {
    strength: STARTING_STATS.strength + (f.statBonus.strength ?? 0),
    dexterity: STARTING_STATS.dexterity + (f.statBonus.dexterity ?? 0),
    intuition: STARTING_STATS.intuition + (f.statBonus.intuition ?? 0),
    intelligence: STARTING_STATS.intelligence + (f.statBonus.intelligence ?? 0),
  };
  const character: CharacterState = {
    name: name.trim() || 'Безымянный',
    faction,
    avatarIndex,
    level: 1,
    exp: 0,
    stats,
    freePoints: BALANCE.progression.pointsOnFirstLevel,
    hp: 1,
    spirit: 1,
    hpUpdatedAt: now,
  };

  const equipment: EquipmentState = {};
  const inv: InventoryItem[] = [];
  let seq = 1;
  const addEquip = (id: string, slot: 'weapon' | 'chest') => {
    const def = getItemDef(id);
    if (def) equipment[slot] = { ...def, uid: `it_${seq++}` };
  };
  addEquip(STARTING_RESOURCES.weaponId, 'weapon');
  addEquip(STARTING_RESOURCES.armorId, 'chest');
  const potion = getItemDef(STARTING_RESOURCES.potionId);
  if (potion) inv.push({ ...potion, uid: `it_${seq++}` });

  const derived = recalcDerived(character, equipment);
  character.hp = derived.maxHp;
  character.spirit = derived.maxSpirit;

  const locationExists = Boolean(LOCATION_BY_ID[STARTING_RESOURCES.startLocationId]);
  return {
    version: 2,
    savedAt: now,
    character,
    inventory: inv,
    equipment,
    locationId: locationExists ? STARTING_RESOURCES.startLocationId : 'loc_shelter12',
    travel: null,
    gold: STARTING_RESOURCES.gold,
    quests: [],
    dungeon: null,
    battle: null,
    battleSource: 'location',
    settings: { sound: true },
  };
}

/** Новая игра #12 (схема v3): нейтрал без фракции, фракционных бонусов и способностей. */
export function createStageAInitialState(
  name: string,
  avatarIndex: number,
  now: number = Date.now(),
): GameState {
  const character: CharacterState = {
    name: name.trim() || 'Безымянный',
    faction: null,
    hasSworn: false,
    avatarIndex,
    level: 1,
    exp: 0,
    stats: { ...STARTING_STATS },
    freePoints: BALANCE.progression.pointsOnFirstLevel,
    hp: 1,
    spirit: 1,
    hpUpdatedAt: now,
  };

  const equipment: EquipmentState = {};
  const inv: InventoryItem[] = [];
  let seq = 1;
  const addEquip = (id: string, slot: 'weapon' | 'chest') => {
    const def = getItemDef(id);
    if (def) equipment[slot] = { ...def, uid: `it_${seq++}` };
  };
  addEquip(STARTING_RESOURCES.weaponId, 'weapon');
  addEquip(STARTING_RESOURCES.armorId, 'chest');
  const potion = getItemDef(STARTING_RESOURCES.potionId);
  if (potion) inv.push({ ...potion, uid: `it_${seq++}` });

  const derived = recalcDerived(character, equipment);
  character.hp = derived.maxHp;
  character.spirit = derived.maxSpirit;

  const locationExists = Boolean(LOCATION_BY_ID[STARTING_RESOURCES.startLocationId]);
  return {
    version: 3,
    savedAt: now,
    character,
    inventory: inv,
    equipment,
    locationId: locationExists ? STARTING_RESOURCES.startLocationId : 'loc_shelter12',
    travel: null,
    gold: STARTING_RESOURCES.gold,
    quests: [],
    dungeon: null,
    battle: null,
    battleSource: 'location',
    settings: { sound: true },
  };
}
