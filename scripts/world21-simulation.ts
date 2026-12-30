// #21: первичная симуляция мира трёх карт. Только чтение данных и вызовы движка;
// никакие правила/цены/награды здесь не меняются. Все прогоны детерминированы seed'ами.
// Запуск: node scripts/simulate-world21.mjs (см. registerHooks в .mjs).
import {
  ABILITY_BY_ID,
  BALANCE,
  ENEMY_BY_ID as LEGACY_ENEMY_BY_ID,
  WORLD21_BOSS_SPECIES,
  WORLD21_DUNGEONS,
  WORLD21_DUNGEON_BY_ID,
  WORLD21_ENEMY_BY_ID,
  WORLD21_ITEM_BY_ID,
  WORLD21_ITEMS,
  WORLD21_ORDINARY_SPECIES,
  WORLD21_QUESTS,
  WORLD21_SERIES,
  worldBossRewards,
  worldEnemyRewards,
  worldExpForLevel,
  worldSeriesForLevel,
} from '../packages/shared/src/index.ts';
import type {
  AttackZone,
  BattleState,
  EnemyDef,
  GameState,
  ItemDef,
  PlayerAction,
} from '../packages/shared/src/index.ts';
import {
  applyDefeatWithXp,
  armorForAggressive,
  createBattle,
  createRng,
  createWorldDungeonBattle,
  createWorldInitialState,
  equipItem,
  recalcDerived,
  resolveTurn,
  scaleWorldEnemy,
  worldAdvanceRoom,
  worldApplyVictoryRewards,
  worldCanDropRewardItem,
  worldCurrentRoom,
  worldEnterDungeon,
  worldMarkRoomResolved,
  worldOnEnemyKilled,
  worldResolveChest,
  worldResolveHazard,
  worldResolveRest,
  effectiveStats,
  checkRequirements,
  worldBossTrophyItem,
} from '../packages/engine/src/index.ts';

// ---------------------------------------------------------------------------
// Допущения героя
// ---------------------------------------------------------------------------

export type KitId = 'series' | 'mixed' | 'old' | 'prev';

export const KIT_LABELS: Record<KitId, string> = {
  series: 'Серия (6 слотов текущей серии)',
  mixed: 'Микс (броня серии + старое оружие)',
  old: 'Старый (старая броня + старое оружие)',
  prev: 'Предыдущая серия (6 слотов)',
};

/** Очки характеристик: все свободные очки тратятся по политике 50% сила / 25% ловкость / 25% интуиция, интеллект не растёт. */
export function buildStats(level: number) {
  const extra = 3 + 2 * (Math.max(1, Math.floor(level)) - 1);
  const str = Math.floor(extra * 0.5);
  const dex = Math.floor(extra * 0.25);
  const intuition = extra - str - dex;
  return { strength: 5 + str, dexterity: 5 + dex, intuition: 5 + intuition, intelligence: 5 };
}

const OLD_ARMOR = ['s_scrap_shield_plus', 'h_army_helmet_plus', 'c_chain_vest', 'b_heavy_belt', 'l_combat_greaves'];

/** Старое оружие: до 10-го включительно — Автомат +1 (Владыка ещё не побеждён); с 14-го — пулемёт Владыки. */
export function oldWeaponFor(level: number): string {
  return level >= 14 ? 'w_psionic_mg' : 'w_assault_rifle_plus';
}

/** Состав комплекта: id предметов по слотам. */
export function kitItemIds(level: number, kit: KitId): string[] {
  const series = worldSeriesForLevel(level);
  if (!series) throw new Error(`Нет серии для уровня ${level}`);
  if (kit === 'prev') {
    const index = WORLD21_SERIES.findIndex((s) => s.id === series.id);
    const previous = WORLD21_SERIES[Math.max(0, index - 1)];
    return [...previous.itemIds];
  }
  const seriesWeapon = series.itemIds[0];
  const seriesArmor = series.itemIds.slice(1);
  if (kit === 'series') return [seriesWeapon, ...seriesArmor];
  if (kit === 'mixed') return [oldWeaponFor(level), ...seriesArmor];
  return [oldWeaponFor(level), ...OLD_ARMOR];
}

/** Создаёт нейтрального героя заданного уровня с указанным комплектом (требования проверяются equipItem). */
export function makeHero(level: number, kit: KitId, locationId: string): GameState {
  let state = createWorldInitialState('Нейтрал', 0, 0, 0x21);
  state = {
    ...state,
    locationId,
    travel: null,
    gold: 0,
    quests: [],
    battle: null,
    battleSource: 'location',
    inventory: [],
    equipment: {},
    pendingRewards: [],
    character: {
      ...state.character,
      faction: null,
      hasSworn: false,
      level,
      exp: 0,
      stats: buildStats(level),
      freePoints: 0,
      hp: 1,
      spirit: 1,
    },
  };
  for (const id of kitItemIds(level, kit)) {
    const def = WORLD21_ITEM_BY_ID[id];
    if (!def) throw new Error(`Нет предмета ${id}`);
    const item = { ...def, uid: `kit_${def.id}` };
    state = { ...state, inventory: [...state.inventory, item] };
    const res = equipItem(state, item.uid);
    if (!res.ok) throw new Error(`Комплект ${kit} ур. ${level}: ${def.name} — ${res.error}`);
    state = res.state;
  }
  const derived = recalcDerived(state.character, state.equipment);
  return {
    ...state,
    character: { ...state.character, hp: derived.maxHp, spirit: derived.maxSpirit },
  };
}

/** Автотрата новых очков по той же политике (после applyXp). Не лечит: HP/дух только отсекаются по максимуму. */
export function alignHeroBuild(state: GameState): GameState {
  const level = state.character.level;
  const character = { ...state.character, stats: buildStats(level), freePoints: 0 };
  const derived = recalcDerived(character, state.equipment);
  return {
    ...state,
    character: {
      ...character,
      hp: Math.min(character.hp, derived.maxHp),
      spirit: Math.min(character.spirit, derived.maxSpirit),
    },
  };
}

export interface HeroSnapshot {
  level: number;
  kit: KitId;
  items: { id: string; name: string; slot: string | undefined; price: number }[];
  priceSum: number;
  stats: { strength: number; dexterity: number; intuition: number; intelligence: number };
  maxHp: number;
  maxSpirit: number;
  armor: { 1: number; 2: number; 3: number; 4: number };
  minDamage: number;
  maxDamage: number;
  critChance: number;
  dodgeChance: number;
  parryChance: number;
  weaponMastery: number;
}

export function heroSnapshot(level: number, kit: KitId, locationId = 'loc_shelter12'): HeroSnapshot {
  const hero = makeHero(level, kit, locationId);
  const derived = recalcDerived(hero.character, hero.equipment);
  const stats = effectiveStats(hero.character, hero.equipment);
  const items = kitItemIds(level, kit).map((id) => {
    const def = WORLD21_ITEM_BY_ID[id];
    return { id, name: def.name, slot: def.slot, price: def.price };
  });
  return {
    level,
    kit,
    items,
    priceSum: items.reduce((sum, item) => sum + item.price, 0),
    stats,
    maxHp: derived.maxHp,
    maxSpirit: derived.maxSpirit,
    armor: derived.armor,
    minDamage: derived.minDamage,
    maxDamage: derived.maxDamage,
    critChance: derived.critChance,
    dodgeChance: derived.dodgeChance,
    parryChance: derived.parryChance,
    weaponMastery: derived.weaponMastery,
  };
}

// ---------------------------------------------------------------------------
// Тактика нейтрала: только обычная атака; выбор зон по ожидаемому урону.
// ---------------------------------------------------------------------------

const ZONES: AttackZone[] = [1, 2, 3, 4];
const PAIRS: [AttackZone, AttackZone][] = [
  [1, 2],
  [2, 3],
  [3, 4],
];
const BLOCK_FACTOR = 1 - BALANCE.combat.blockReduction * (1 - BALANCE.combat.blockBreakChance);
const UNPROTECTED = 1 + BALANCE.combat.unprotectedBonus;

function guardValue(c: { effects: { id: string; value: number }[] }): number {
  return c.effects.filter((e) => e.id === 'guard').reduce((sum, e) => sum + e.value, 0);
}

function critFactor(chance: number): number {
  return 1 + (BALANCE.combat.critMultiplier - 1) * chance;
}

/**
 * Вероятность того, что зона окажется в защите врага на этот ход.
 * Честная информация: для тактического ИИ защита этого хода = прошлые зоны атаки игрока (правило);
 * для остальных ИИ зоны защиты прошлого хода случайны и игроку не показаны — берём вероятность по правилу ИИ.
 * На первом ходу history пуст, resolveTurn подставляет защиту [2,3].
 */
function enemyDefenseProbability(battle: BattleState, zone: AttackZone): number {
  const last = battle.history[battle.history.length - 1];
  if (battle.behavior === 'tactical') {
    if (!last) return zone === 2 || zone === 3 ? 1 : 0;
    return last.playerAttackZones.includes(zone) ? 1 : 0;
  }
  if (!last) return zone === 2 || zone === 3 ? 1 : 0;
  if (battle.behavior === 'aggressive') return 0.25;
  // defensive: start ∈ {1,2,3}, защищаются [start, start+1]; зоны 1 и 4 — в 1/3 пар, 2 и 3 — в 2/3.
  return zone === 2 || zone === 3 ? 2 / 3 : 1 / 3;
}

/** Ожидаемый урон одного удара игрока по зоне (без учёта уклонения — оно одинаково для всех зон). */
function expectedPlayerStrike(battle: BattleState, zone: AttackZone): number {
  const p = battle.player;
  const e = battle.enemy;
  const avgRoll = (p.minDamage + p.maxDamage) / 2;
  const raw = avgRoll * critFactor(p.critChance) * p.damageMultiplier;
  const armor = Math.max(0, e.armor[zone] + guardValue(e));
  const defended = Math.max(BALANCE.combat.minHitDamage, raw * BLOCK_FACTOR - armor);
  const open = Math.max(BALANCE.combat.minHitDamage, raw * UNPROTECTED * (1 - e.parryChance) - armor);
  const pDefended = enemyDefenseProbability(battle, zone);
  return pDefended * defended + (1 - pDefended) * open;
}

function bestAttackPair(battle: BattleState): [AttackZone, AttackZone] {
  let best: [AttackZone, AttackZone] = PAIRS[0];
  let bestScore = -1;
  for (const pair of PAIRS) {
    const score = expectedPlayerStrike(battle, pair[0]) + expectedPlayerStrike(battle, pair[1]);
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = pair;
    }
  }
  return best;
}

/** Возможные наборы зон для makeAttack(primary): 50% — одна зона, 50% — плюс соседняя (см. aiChooseAction). */
function attackZoneOutcomes(primary: AttackZone): { zones: AttackZone[]; p: number }[] {
  const adj: AttackZone[] = [];
  if (primary > 1) adj.push((primary - 1) as AttackZone);
  if (primary < 4) adj.push((primary + 1) as AttackZone);
  const sorted = (zones: AttackZone[]) => [...zones].sort((a, b) => a - b) as AttackZone[];
  if (adj.length === 1) {
    return [
      { zones: [primary], p: 0.5 },
      { zones: sorted([primary, adj[0]]), p: 0.5 },
    ];
  }
  // Две соседние зоны: внешний бросок 0.5, затем фильтр каждой соседней с шансом 0.5; берётся adj[0].
  return [
    { zones: [primary], p: 0.625 },
    { zones: sorted([primary, adj[0]]), p: 0.25 },
    { zones: sorted([primary, adj[1]]), p: 0.125 },
  ];
}

interface StrikePlan {
  hits: { zone: AttackZone; multiplier: number }[];
  p: number;
}

function abilityInfo(enemy: BattleState['enemy'], kind: string) {
  for (const id of enemy.abilities) {
    const ability = ABILITY_BY_ID[id];
    if (ability && ability.kind === kind) {
      return { id, cost: ability.spiritCost, affordable: enemy.spirit >= ability.spiritCost };
    }
  }
  return undefined;
}

/**
 * Точное (по ветвям ИИ) распределение входящих ударов врага на этот ход.
 * Учитывает поведение, прошлый ход (для тактического ИИ), дух, запасные способности.
 * Не учитывает тики токсинов (кровотечения) — они не зависят от выбранных зон защиты.
 */
function enemyStrikePlans(battle: BattleState): StrikePlan[] {
  const e = battle.enemy;
  const plans: StrikePlan[] = [];
  const last = battle.history[battle.history.length - 1];
  const salvo = abilityInfo(e, 'damage');
  const guard = abilityInfo(e, 'guard');
  const bleed = abilityInfo(e, 'bleed');
  const push = (base: { zones: AttackZone[]; p: number }, kind: 'normal' | 'salvo' | 'bleed' | 'guard') => {
    if (kind === 'guard') {
      plans.push({ hits: [], p: base.p });
    } else if (kind === 'salvo') {
      // applyAbility берёт только первую зону из attackZones и бьёт с множителем 2.
      plans.push({ hits: [{ zone: base.zones[0], multiplier: 2 }], p: base.p });
    } else if (kind === 'bleed') {
      plans.push({ hits: [{ zone: base.zones[0], multiplier: 1 }], p: base.p });
    } else {
      plans.push({ hits: base.zones.map((zone) => ({ zone, multiplier: 1 })), p: base.p });
    }
  };

  if (battle.behavior === 'aggressive') {
    const primary = armorForAggressive(battle.player.armor);
    const pSalvo = salvo && salvo.affordable ? 0.45 : 0;
    for (const outcome of attackZoneOutcomes(primary)) {
      if (pSalvo > 0) push({ zones: outcome.zones, p: outcome.p * pSalvo }, 'salvo');
      push({ zones: outcome.zones, p: outcome.p * (1 - pSalvo) }, 'normal');
    }
    return plans;
  }

  if (battle.behavior === 'defensive') {
    const pGuard = guard && guard.affordable ? 0.6 : 0;
    const pSalvo = salvo && salvo.affordable ? (1 - pGuard) * 0.25 : 0;
    const pNormal = 1 - pGuard - pSalvo;
    for (let z = 1; z <= 4; z++) {
      const primary = z as AttackZone;
      for (const outcome of attackZoneOutcomes(primary)) {
        const baseP = outcome.p * 0.25;
        if (pGuard > 0) push({ zones: outcome.zones, p: baseP * pGuard }, 'guard');
        if (pSalvo > 0) push({ zones: outcome.zones, p: baseP * pSalvo }, 'salvo');
        if (pNormal > 0) push({ zones: outcome.zones, p: baseP * pNormal }, 'normal');
      }
    }
    return plans;
  }

  // tactical
  const playerDefended = last?.playerDefenseZones ?? [];
  const open = ZONES.filter((z) => !playerDefended.includes(z));
  const pool = open.length > 0 ? open : ZONES;
  const pBleed = bleed && bleed.affordable ? 0.5 : 0;
  const pSalvo = salvo && salvo.affordable ? 0.35 * (1 - pBleed) : 0;
  const pNormal = 1 - pBleed - pSalvo;
  for (const primary of pool) {
    for (const outcome of attackZoneOutcomes(primary)) {
      const baseP = outcome.p / pool.length;
      if (pBleed > 0) push({ zones: outcome.zones, p: baseP * pBleed }, 'bleed');
      if (pSalvo > 0) push({ zones: outcome.zones, p: baseP * pSalvo }, 'salvo');
      if (pNormal > 0) push({ zones: outcome.zones, p: baseP * pNormal }, 'normal');
    }
  }
  return plans;
}

function expectedIncoming(battle: BattleState, defenseZones: AttackZone[]): number {
  const e = battle.enemy;
  const p = battle.player;
  const avgRoll = (e.minDamage + e.maxDamage) / 2;
  let total = 0;
  for (const plan of enemyStrikePlans(battle)) {
    let damage = 0;
    for (const hit of plan.hits) {
      let value = avgRoll * critFactor(e.critChance) * hit.multiplier * e.damageMultiplier;
      const defended = defenseZones.includes(hit.zone);
      if (defended) value *= BLOCK_FACTOR;
      else value *= UNPROTECTED * (1 - p.parryChance);
      value -= Math.max(0, p.armor[hit.zone] + guardValue(p));
      damage += Math.max(BALANCE.combat.minHitDamage, value);
    }
    total += plan.p * damage;
  }
  return total;
}

function bestDefensePair(battle: BattleState): [AttackZone, AttackZone] {
  let best: [AttackZone, AttackZone] = [2, 3];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const pair of PAIRS) {
    const score = expectedIncoming(battle, pair);
    if (score < bestScore - 1e-9) {
      bestScore = score;
      best = pair;
    }
  }
  return best;
}

/**
 * Тактика игрока: каждый ход — обычная атака по двум смежным зонам с максимальным ожидаемым уроном
 * (с учётом известной защиты врага на этот ход) и защита двух смежных зон с минимальным ожидаемым
 * входящим уроном (с учётом поведения врага и истории прошлого хода). Без способностей, связок и расходников.
 */
export function choosePlayerAction(battle: BattleState): PlayerAction {
  const fixedAttack = currentTactic === 'fixed' || currentTactic === 'fixedAttack';
  const fixedDefense = currentTactic === 'fixed' || currentTactic === 'fixedDefense';
  return {
    attackZones: fixedAttack ? [2, 3] : bestAttackPair(battle),
    defenseZones: fixedDefense ? [2, 3] : bestDefensePair(battle),
  };
}

/**
 * Смена тактики для чувствительности:
 * smart — обе стороны по ожидаемому урону; fixed — всегда [2,3]/[2,3];
 * fixedAttack — атака всегда [2,3], защита умная; fixedDefense — защита всегда [2,3], атака умная.
 */
export type PlayerTactic = 'smart' | 'fixed' | 'fixedAttack' | 'fixedDefense';
let currentTactic: PlayerTactic = 'smart';
export function setTactic(tactic: PlayerTactic): void {
  currentTactic = tactic;
}

export interface FightResult {
  battle: BattleState;
  turns: number;
  phase2Triggered: boolean;
  phase2Turns: number;
  hpAfter: number;
  maxHpAfter: number;
}

/** Ведёт бой до исхода. disablePhase — контрфактический прогон без второй фазы босса (анализ вклада фазы). */
export function simulateFight(battleInput: BattleState, rngSeed: number, disablePhase = false): FightResult {
  let battle = battleInput;
  if (disablePhase && battle.boss) {
    // Важно: у Владыки тот же enemyId есть в старом ENEMY_BY_ID с прежней фазой;
    // finishTurn берёт battle.boss ?? ENEMY_BY_ID[enemyId].boss. Подменяем enemyId,
    // чтобы контрфактический прогон действительно шёл без второй фазы.
    const copy = { ...battle, enemyId: '__nophase__' };
    delete copy.boss;
    battle = copy;
  }
  const rng = createRng(rngSeed);
  let phase2Turns = 0;
  while (battle.status === 'ongoing') {
    if (battle.bossPhase === 2) phase2Turns += 1;
    battle = resolveTurn(battle, choosePlayerAction(battle), rng);
  }
  return {
    battle,
    turns: battle.history.length,
    phase2Triggered: battle.bossPhase === 2,
    phase2Turns,
    hpAfter: battle.player.hp,
    maxHpAfter: battle.player.maxHp,
  };
}

// ---------------------------------------------------------------------------
// Подземелья: поход 3×4 с боссом, нейтрал, N seed'ов.
// ---------------------------------------------------------------------------

function mixSeed(a: number, b: number, salt: number): number {
  let h = (Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export interface DungeonRunResult {
  seed: number;
  outcome: 'cleared' | 'defeat' | 'draw';
  reachedBoss: boolean;
  bossWin: boolean;
  diedAtBoss: boolean;
  diedAtFloor: number | null;
  diedEnemy: string | null;
  diedEnemyLevel: number | null;
  turns: number;
  battles: number;
  clearedTurns: number;
  clearedBattles: number;
  hpAfter: number;
  maxHpAfter: number;
  hpAtBoss: number | null;
  levelAtEnd: number;
  goldAtEnd: number;
  chests: number;
  hazards: number;
  rests: number;
  bossHpStart: number | null;
  bossTurns: number;
  bossPhase2Triggered: boolean;
  bossHpAtEnd: number | null;
}

export function runDungeon(seed: number, dungeonId: string, level: number, kit: KitId): DungeonRunResult {
  const def = WORLD21_DUNGEON_BY_ID[dungeonId];
  if (!def) throw new Error(`Неизвестное подземелье ${dungeonId}`);
  let state = makeHero(level, kit, def.locationId);
  state = worldEnterDungeon(state, dungeonId, seed, 0);
  let ordinal = 0;
  let turns = 0;
  let battles = 0;
  let clearedTurns = 0;
  let clearedBattles = 0;
  let reachedBoss = false;
  let bossWin = false;
  let bossHpStart: number | null = null;
  let bossTurns = 0;
  let bossPhase2Triggered = false;
  let bossHpAtEnd: number | null = null;
  let hpAtBoss: number | null = null;
  let chests = 0;
  let hazards = 0;
  let rests = 0;
  let outcome: DungeonRunResult['outcome'] = 'draw';
  let diedAtFloor: number | null = null;
  let diedEnemy: string | null = null;
  let diedEnemyLevel: number | null = null;
  let diedAtBoss = false;

  for (let guard = 0; guard < 20; guard++) {
    if (!state.dungeon) break;
    const room = worldCurrentRoom(state);
    if (!room) throw new Error(`Нет комнаты ${dungeonId}/${seed}/${ordinal}`);
    if (room.kind === 'combat' || room.kind === 'boss') {
      const isBoss = room.kind === 'boss';
      if (isBoss) {
        reachedBoss = true;
        hpAtBoss = state.character.hp;
      }
      const battleSeed = mixSeed(seed, ordinal, 1);
      const battle = createWorldDungeonBattle(state, battleSeed);
      if (isBoss) {
        bossHpStart = battle.enemy.hp;
        bossHpAtEnd = battle.enemy.hp;
      }
      const fight = simulateFight(battle, battleSeed);
      battles += 1;
      turns += fight.turns;
      if (isBoss) {
        bossTurns = fight.turns;
        bossPhase2Triggered = fight.phase2Triggered;
        bossHpAtEnd = fight.battle.enemy.hp;
      }
      // Как в клиенте после боя: герой переносит в мир остаток HP/духа из боя.
      state = {
        ...state,
        character: {
          ...state.character,
          hp: Math.max(0, fight.battle.player.hp),
          spirit: fight.battle.player.spirit,
          hpUpdatedAt: 0,
        },
      };
      if (fight.battle.status === 'victory') {
        const applied = worldApplyVictoryRewards(state, fight.battle, {
          canDropItem: (s, itemId) => worldCanDropRewardItem(s, itemId),
        });
        state = alignHeroBuild(applied.state);
        // В подземелье убийства не засчитываются локационным заданиям (как в клиенте: явный undefined).
        state = worldOnEnemyKilled(state, fight.battle.enemyId, undefined);
        state = worldMarkRoomResolved(state);
        if (isBoss) bossWin = true;
      } else if (fight.battle.status === 'defeat') {
        diedAtFloor = state.dungeon.floor;
        diedEnemy = fight.battle.enemyId;
        diedEnemyLevel = fight.battle.enemy.level;
        diedAtBoss = isBoss;
        const defeated = applyDefeatWithXp(state, fight.battle.rewards.exp, 0);
        state = alignHeroBuild(defeated.state);
        outcome = 'defeat';
        break;
      } else {
        // Ничья: бой не завершён, комната не закрыта. На практике нейтрал до ничьей не доходит;
        // учитываем отдельно как незавершённый поход.
        outcome = 'draw';
        break;
      }
    } else if (room.kind === 'chest') {
      const res = worldResolveChest(state, createRng(mixSeed(seed, ordinal, 2)));
      state = res.state;
      chests += 1;
    } else if (room.kind === 'hazard') {
      const res = worldResolveHazard(state, createRng(mixSeed(seed, ordinal, 3)));
      state = res.state;
      hazards += 1;
    } else {
      state = worldResolveRest(state).state;
      rests += 1;
    }
    const adv = worldAdvanceRoom(state);
    if (!adv.ok) throw new Error(`worldAdvanceRoom: ${adv.error}`);
    state = adv.state;
    if (adv.completed) {
      outcome = 'cleared';
      break;
    }
    ordinal += 1;
  }

  if (outcome === 'cleared') {
    clearedTurns = turns;
    clearedBattles = battles;
  }
  return {
    seed,
    outcome,
    reachedBoss,
    bossWin,
    diedAtBoss,
    diedAtFloor,
    diedEnemy,
    diedEnemyLevel,
    turns,
    battles,
    clearedTurns,
    clearedBattles,
    hpAfter: state.character.hp,
    maxHpAfter: recalcDerived(state.character, state.equipment).maxHp,
    hpAtBoss,
    levelAtEnd: state.character.level,
    goldAtEnd: state.gold,
    chests,
    hazards,
    rests,
    bossHpStart,
    bossTurns,
    bossPhase2Triggered,
    bossHpAtEnd,
  };
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
}

function pct(part: number, total: number): number {
  return total === 0 ? 0 : (part / total) * 100;
}

function round(value: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export interface DungeonSummary {
  dungeonId: string;
  dungeonName: string;
  level: number;
  kit: KitId;
  seeds: number;
  cleared: number;
  clearedPct: number;
  reachedBoss: number;
  reachedBossPct: number;
  bossWins: number;
  bossWinPct: number;
  bossWinPctGivenReached: number;
  defeats: number;
  defeatsBeforeBoss: number;
  defeatsAtBoss: number;
  draws: number;
  avgTurnsPerRun: number;
  avgTurnsPerBattle: number;
  avgBattlesPerRun: number;
  avgTurnsClearedRun: number;
  avgHpAfterClear: number;
  avgHpAtBoss: number;
  avgHpAfterClearPct: number;
  avgGoldAtEnd: number;
  avgLevelAtEnd: number;
  avgLevelCleared: number;
  avgChests: number;
  deathsByEnemy: { enemyId: string; name: string; boss: boolean; count: number; avgLevel: number }[];
  deathsByFloor: number[];
  bossPhase2Triggered: number;
  bossTurns: { avg: number; min: number; max: number } | null;
}

export function summarizeDungeon(
  dungeonId: string,
  level: number,
  kit: KitId,
  runs: DungeonRunResult[],
): DungeonSummary {
  const n = runs.length;
  const cleared = runs.filter((r) => r.outcome === 'cleared');
  const reached = runs.filter((r) => r.reachedBoss);
  const defeats = runs.filter((r) => r.outcome === 'defeat');
  const deaths = new Map<string, { enemyId: string; name: string; boss: boolean; count: number; levelSum: number }>();
  for (const r of runs) {
    if (r.outcome !== 'defeat' || !r.diedEnemy) continue;
    const def = WORLD21_ENEMY_BY_ID[r.diedEnemy];
    const entry = deaths.get(r.diedEnemy) ?? {
      enemyId: r.diedEnemy,
      name: def?.name ?? r.diedEnemy,
      boss: Boolean(def?.boss),
      count: 0,
      levelSum: 0,
    };
    entry.count += 1;
    entry.levelSum += r.diedEnemyLevel ?? 0;
    deaths.set(r.diedEnemy, entry);
  }
  const deathsByEnemy = [...deaths.values()]
    .map((d) => ({ enemyId: d.enemyId, name: d.name, boss: d.boss, count: d.count, avgLevel: round(d.levelSum / d.count, 1) }))
    .sort((a, b) => b.count - a.count);
  const deathsByFloor = [0, 0, 0];
  for (const r of defeats) if (r.diedAtFloor !== null) deathsByFloor[r.diedAtFloor] += 1;
  const bossRuns = runs.filter((r) => r.reachedBoss && r.bossTurns > 0);
  const bossTurnsArr = bossRuns.map((r) => r.bossTurns);
  return {
    dungeonId,
    dungeonName: WORLD21_DUNGEON_BY_ID[dungeonId].name,
    level,
    kit,
    seeds: n,
    cleared: cleared.length,
    clearedPct: round(pct(cleared.length, n)),
    reachedBoss: reached.length,
    reachedBossPct: round(pct(reached.length, n)),
    bossWins: cleared.length,
    bossWinPct: round(pct(cleared.length, n)),
    bossWinPctGivenReached: round(pct(cleared.length, reached.length)),
    defeats: defeats.length,
    defeatsBeforeBoss: defeats.filter((r) => !r.diedAtBoss).length,
    defeatsAtBoss: defeats.filter((r) => r.diedAtBoss).length,
    draws: runs.filter((r) => r.outcome === 'draw').length,
    avgTurnsPerRun: round(mean(runs.map((r) => r.turns))),
    avgTurnsPerBattle: round(mean(runs.filter((r) => r.battles > 0).map((r) => r.turns / r.battles))),
    avgBattlesPerRun: round(mean(runs.map((r) => r.battles))),
    avgTurnsClearedRun: round(mean(cleared.map((r) => r.clearedTurns))),
    avgHpAfterClear: round(mean(cleared.map((r) => r.hpAfter))),
    avgHpAtBoss: round(mean(reached.map((r) => r.hpAtBoss ?? 0))),
    avgHpAfterClearPct: round(mean(cleared.map((r) => pct(r.hpAfter, r.maxHpAfter)))),
    avgGoldAtEnd: round(mean(runs.map((r) => r.goldAtEnd))),
    avgLevelAtEnd: round(mean(runs.map((r) => r.levelAtEnd)), 2),
    avgLevelCleared: round(mean(cleared.map((r) => r.levelAtEnd)), 2),
    avgChests: round(mean(runs.map((r) => r.chests))),
    deathsByEnemy,
    deathsByFloor,
    bossPhase2Triggered: runs.filter((r) => r.bossPhase2Triggered).length,
    bossTurns: bossTurnsArr.length
      ? { avg: round(mean(bossTurnsArr)), min: Math.min(...bossTurnsArr), max: Math.max(...bossTurnsArr) }
      : null,
  };
}

export interface DungeonConfig {
  dungeonId: string;
  levels: number[];
}

/** Уровни для походов: нижняя и верхняя граница рекомендованного диапазона. */
export const DUNGEON_CONFIGS: DungeonConfig[] = WORLD21_DUNGEONS.map((d) => ({
  dungeonId: d.id,
  levels: [d.levelRange[0], d.levelRange[1]],
}));

export function simulateDungeons(seeds: number, kits: KitId[], configs: DungeonConfig[] = DUNGEON_CONFIGS, log?: (text: string) => void) {
  const summaries: DungeonSummary[] = [];
  const raw: Record<string, DungeonRunResult[]> = {};
  for (const cfg of configs) {
    for (const level of cfg.levels) {
      for (const kit of kits) {
        const runs: DungeonRunResult[] = [];
        for (let seed = 1; seed <= seeds; seed++) runs.push(runDungeon(seed, cfg.dungeonId, level, kit));
        const summary = summarizeDungeon(cfg.dungeonId, level, kit, runs);
        summaries.push(summary);
        raw[`${cfg.dungeonId}|${level}|${kit}`] = runs;
        log?.(
          `${summary.dungeonName} ур.${level} · ${KIT_LABELS[kit]}: завершено ${summary.clearedPct}% (босс ${summary.bossWinPct}%, дошли ${summary.reachedBossPct}%)`,
        );
      }
    }
  }
  return { summaries, raw };
}

// ---------------------------------------------------------------------------
// Боссы: отдельные бои, вклад второй фазы.
// ---------------------------------------------------------------------------

export interface BossConfig {
  dungeonId: string;
  bossId: string;
  minLevel: number;
  bossLevel: number;
}

export const BOSS_CONFIGS: BossConfig[] = WORLD21_DUNGEONS.map((d) => ({
  dungeonId: d.id,
  bossId: d.bossId,
  minLevel: d.levelRange[0],
  bossLevel: d.levelRange[1],
}));

export interface BossSummary {
  bossId: string;
  bossName: string;
  heroLevel: number;
  kit: KitId;
  seeds: number;
  wins: number;
  winPct: number;
  avgTurns: number;
  avgTurnsWins: number;
  avgHpAfterWin: number;
  avgHpAfterWinPct: number;
  phase2Triggered: number;
  phase2TriggeredPct: number;
  winPctWhenPhase2: number;
  avgPhase2Turns: number;
  noPhaseWins: number;
  noPhaseWinPct: number;
  noPhaseAvgTurns: number;
  deltaWinPct: number;
  deltaTurns: number;
}

export function simulateBoss(
  cfg: BossConfig,
  heroLevel: number,
  kit: KitId,
  seeds: number,
  withCounterfactual = true,
): BossSummary {
  const boss = WORLD21_ENEMY_BY_ID[cfg.bossId];
  let wins = 0;
  let phase2Triggered = 0;
  let phase2Wins = 0;
  let noPhaseWins = 0;
  let turnsSum = 0;
  let turnsWinsSum = 0;
  let hpWinSum = 0;
  let hpWinPctSum = 0;
  let phase2TurnsWinSum = 0;
  let noPhaseTurnsSum = 0;

  for (let seed = 1; seed <= seeds; seed++) {
    const trial = (disablePhase: boolean) => {
      let state = makeHero(heroLevel, kit, WORLD21_DUNGEON_BY_ID[cfg.dungeonId].locationId);
      state = worldEnterDungeon(state, cfg.dungeonId, 900000 + seed, 0);
      state = { ...state, dungeon: { ...state.dungeon!, floor: 2, roomIndex: 3 } };
      const battle = createWorldDungeonBattle(state, seed);
      return simulateFight(battle, seed, disablePhase);
    };
    const fight = trial(false);
    turnsSum += fight.turns;
    if (fight.phase2Triggered) {
      phase2Triggered += 1;
      phase2TurnsWinSum += fight.phase2Turns;
    }
    if (fight.battle.status === 'victory') {
      wins += 1;
      turnsWinsSum += fight.turns;
      hpWinSum += fight.hpAfter;
      hpWinPctSum += pct(fight.hpAfter, fight.maxHpAfter);
      if (fight.phase2Triggered) phase2Wins += 1;
    }
    if (withCounterfactual) {
      const noPhase = trial(true);
      noPhaseTurnsSum += noPhase.turns;
      if (noPhase.battle.status === 'victory') noPhaseWins += 1;
    }
  }
  const avgTurns = turnsSum / seeds;
  const noPhaseAvgTurns = withCounterfactual ? noPhaseTurnsSum / seeds : 0;
  return {
    bossId: cfg.bossId,
    bossName: boss.name,
    heroLevel,
    kit,
    seeds,
    wins,
    winPct: round(pct(wins, seeds)),
    avgTurns: round(avgTurns),
    avgTurnsWins: round(wins > 0 ? turnsWinsSum / wins : 0),
    avgHpAfterWin: round(wins > 0 ? hpWinSum / wins : 0),
    avgHpAfterWinPct: round(wins > 0 ? hpWinPctSum / wins : 0),
    phase2Triggered,
    phase2TriggeredPct: round(pct(phase2Triggered, seeds)),
    winPctWhenPhase2: round(pct(phase2Wins, phase2Triggered)),
    avgPhase2Turns: round(phase2Triggered > 0 ? phase2TurnsWinSum / phase2Triggered : 0),
    noPhaseWins,
    noPhaseWinPct: round(pct(noPhaseWins, seeds)),
    noPhaseAvgTurns: round(noPhaseAvgTurns),
    deltaWinPct: round(pct(wins, seeds) - pct(noPhaseWins, seeds)),
    deltaTurns: round(turnsSum / seeds - noPhaseAvgTurns),
  };
}

// ---------------------------------------------------------------------------
// Оружие 4–6 и 7–9: одинаковый герой/броня, разные оружия, одинаковые бои.
// ---------------------------------------------------------------------------

export interface WeaponScenario {
  label: string;
  level: number;
  enemyId: string;
}

export const WEAPON_SCENARIOS: WeaponScenario[] = [
  { label: 'ур. 5 · Рейдер 5 (агрессия)', level: 5, enemyId: 'en_raider' },
  { label: 'ур. 5 · Дрон-страж 5 (оборона)', level: 5, enemyId: 'en_drone_guard' },
  { label: 'ур. 8 · Рейдер 8 (агрессия)', level: 8, enemyId: 'en_raider' },
  { label: 'ур. 8 · Хим. зомби 8 (тактика)', level: 8, enemyId: 'en_chem_zombie' },
];

export interface WeaponEntry {
  id: string;
  name: string;
  note: string;
  minDamage: number;
  maxDamage: number;
  avgRoll: number;
  price: number;
  sellPrice: number;
  bonuses: string;
}

const WEAPON_NOTES: Record<string, string> = {
  w_rusty_pistol: 'старт',
  w_sawed_shotgun: 'старое; оружие серии «Сборщик» 4–6',
  w_patrol_revolver: 'старое',
  w_heavy_crossbow: 'старое',
  w_shadow_sniper: 'старое',
  w_survivor_rifle: 'старое; оружие серии «Караван» 7–9',
  w_assault_rifle: 'старое (ур. 2)',
  w_sawed_shotgun_plus: 'старое улучшение',
  w_assault_rifle_plus: 'старое улучшение',
  w_psionic_mg: 'старое; трофей Владыки (условно доступно)',
};

export const WEAPON_IDS = [
  'w_rusty_pistol',
  'w_patrol_revolver',
  'w_shadow_sniper',
  'w_heavy_crossbow',
  'w_sawed_shotgun',
  'w_survivor_rifle',
  'w_assault_rifle',
  'w_sawed_shotgun_plus',
  'w_assault_rifle_plus',
  'w_psionic_mg',
];

export interface WeaponScenarioResult {
  scenario: WeaponScenario;
  weapons: {
    id: string;
    name: string;
    trials: number;
    wins: number;
    winPct: number;
    avgTurns: number;
    avgHpAfterWin: number;
    avgHpAfterWinPct: number;
  }[];
}

/** Бой нейтрала с заданным оружием против масштабированного обычного врага. Броня — фиксированный старый комплект. */
export function weaponFight(weaponId: string, heroLevel: number, enemyId: string, enemyLevel: number, seeds: number) {
  const item = WORLD21_ITEM_BY_ID[weaponId];
  if (!item) throw new Error(`Нет оружия ${weaponId}`);
  let wins = 0;
  let turnsSum = 0;
  let hpWinSum = 0;
  let hpWinPctSum = 0;
  const enemy = scaleWorldEnemy(enemyId, enemyLevel);
  for (let seed = 1; seed <= seeds; seed++) {
    let state = makeHero(heroLevel, 'old', 'loc_shelter12');
    // Заменяем оружие в старом комплекте на проверяемое; требования проверяем.
    const nextEquipment = { ...state.equipment, weapon: { ...item, uid: `w_${item.id}` } };
    const check = checkRequirements(item, { ...state, equipment: { ...state.equipment } });
    if (!check.ok) throw new Error(`${item.name} (ур. ${heroLevel}): ${check.reason}`);
    state = { ...state, equipment: nextEquipment };
    const derived = recalcDerived(state.character, state.equipment);
    state = {
      ...state,
      character: { ...state.character, hp: derived.maxHp, spirit: derived.maxSpirit },
    };
    const battle = createBattle(state, enemyId, seed, { enemy, rewards: { ...enemy.rewards }, rules: 'v4' });
    const fight = simulateFight(battle, seed);
    turnsSum += fight.turns;
    if (fight.battle.status === 'victory') {
      wins += 1;
      hpWinSum += fight.hpAfter;
      hpWinPctSum += pct(fight.hpAfter, fight.maxHpAfter);
    }
  }
  return {
    trials: seeds,
    wins,
    winPct: round(pct(wins, seeds)),
    avgTurns: round(turnsSum / seeds),
    avgHpAfterWin: round(wins > 0 ? hpWinSum / wins : 0),
    avgHpAfterWinPct: round(wins > 0 ? hpWinPctSum / wins : 0),
  };
}

export function weaponEntry(weaponId: string, heroLevel: number): WeaponEntry {
  const item = WORLD21_ITEM_BY_ID[weaponId];
  const state = makeHero(heroLevel, 'old', 'loc_shelter12');
  const s = { ...state, equipment: { ...state.equipment, weapon: { ...item, uid: `w_${item.id}` } } };
  const derived = recalcDerived(s.character, s.equipment);
  const bonuses = Object.entries(item.bonuses ?? {})
    .map(([key, value]) => `${key}+${value}`)
    .join(', ');
  return {
    id: weaponId,
    name: item.name,
    note: WEAPON_NOTES[weaponId] ?? '',
    minDamage: round(derived.minDamage, 1),
    maxDamage: round(derived.maxDamage, 1),
    avgRoll: round((derived.minDamage + derived.maxDamage) / 2, 1),
    price: item.price,
    sellPrice: item.sellPrice,
    bonuses,
  };
}

export function simulateWeapons(seeds: number) {
  const entries: Record<string, WeaponEntry[]> = {};
  const scenarios: WeaponScenarioResult[] = [];
  for (const scenario of WEAPON_SCENARIOS) {
    entries[`L${scenario.level}`] = WEAPON_IDS.map((id) => weaponEntry(id, scenario.level));
    const weapons = WEAPON_IDS.map((id) => ({
      id,
      name: WORLD21_ITEM_BY_ID[id].name,
      ...weaponFight(id, scenario.level, scenario.enemyId, scenario.level, seeds),
    }));
    scenarios.push({ scenario, weapons });
  }
  return { entries, scenarios };
}

/** Аналитическая сводка: средний урон за удар по незащищённой зоне с бронёй 5 (без крита/уклонения/парирования). */
export function rawStrikeVsArmor5(hero: HeroSnapshot): number {
  const avg = (hero.minDamage + hero.maxDamage) / 2;
  const crit = critFactor(hero.critChance);
  return round(Math.max(1, avg * crit * UNPROTECTED - 5), 1);
}

// ---------------------------------------------------------------------------
// Каталог: новые вещи против старых на уровнях 4–9; оружие серий 10–30.
// ---------------------------------------------------------------------------

export interface CatalogComparison {
  level: number;
  series: string;
  seriesKit: HeroSnapshot;
  oldKit: HeroSnapshot;
}

export function catalogComparisons(levels: number[]): CatalogComparison[] {
  return levels.map((level) => ({
    level,
    series: worldSeriesForLevel(level)?.title ?? '—',
    seriesKit: heroSnapshot(level, 'series'),
    oldKit: heroSnapshot(level, 'old'),
  }));
}

export interface SeriesWeaponSweepRow {
  level: number;
  seriesTitle: string;
  weaponId: string;
  weaponName: string;
  minDamage: number;
  maxDamage: number;
  avgRoll: number;
  strikeVsArmor5: number;
  heroParryPct: number;
  heroHp: number;
  oldWeaponId: string;
  oldWeaponName: string;
  oldMinDamage: number;
  oldMaxDamage: number;
  oldAvgRoll: number;
  oldStrikeVsArmor5: number;
  oldHeroParryPct: number;
  oldHeroHp: number;
  oldBetterAvg: boolean;
}

/** Сравнение оружия текущей серии с «Автоматом +1» и пулемётом Владыки при броне серии. */
export function seriesWeaponSweep(levels: number[]): SeriesWeaponSweepRow[] {
  const rows: SeriesWeaponSweepRow[] = [];
  for (const level of levels) {
    const series = worldSeriesForLevel(level);
    if (!series) continue;
    const seriesWeaponId = series.itemIds[0];
    const base = makeHero(level, 'series', 'loc_shelter12');
    const withWeapon = (weaponId: string) => {
      const item = WORLD21_ITEM_BY_ID[weaponId];
      const state = { ...base, equipment: { ...base.equipment, weapon: { ...item, uid: `w_${item.id}` } } };
      const derived = recalcDerived(state.character, state.equipment);
      const snap: HeroSnapshot = {
        ...heroSnapshot(level, 'series'),
        minDamage: derived.minDamage,
        maxDamage: derived.maxDamage,
        parryChance: derived.parryChance,
        maxHp: derived.maxHp,
      };
      return snap;
    };
    const seriesSnap = withWeapon(seriesWeaponId);
    for (const oldWeaponId of ['w_assault_rifle_plus', 'w_psionic_mg']) {
      const oldSnap = withWeapon(oldWeaponId);
      rows.push({
        level,
        seriesTitle: series.title,
        weaponId: seriesWeaponId,
        weaponName: WORLD21_ITEM_BY_ID[seriesWeaponId].name,
        minDamage: round(seriesSnap.minDamage, 1),
        maxDamage: round(seriesSnap.maxDamage, 1),
        avgRoll: round((seriesSnap.minDamage + seriesSnap.maxDamage) / 2, 1),
        strikeVsArmor5: rawStrikeVsArmor5(seriesSnap),
        heroParryPct: round(seriesSnap.parryChance * 100, 1),
        heroHp: seriesSnap.maxHp,
        oldWeaponId,
        oldWeaponName: WORLD21_ITEM_BY_ID[oldWeaponId].name,
        oldMinDamage: round(oldSnap.minDamage, 1),
        oldMaxDamage: round(oldSnap.maxDamage, 1),
        oldAvgRoll: round((oldSnap.minDamage + oldSnap.maxDamage) / 2, 1),
        oldStrikeVsArmor5: rawStrikeVsArmor5(oldSnap),
        oldHeroParryPct: round(oldSnap.parryChance * 100, 1),
        oldHeroHp: oldSnap.maxHp,
        oldBetterAvg: oldSnap.minDamage + oldSnap.maxDamage > seriesSnap.minDamage + seriesSnap.maxDamage,
      });
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 286/258: проверка модели опыта на фактических данных.
// ---------------------------------------------------------------------------

export type XpMode = 'none' | 'gates' | 'all';

const QUEST_FIGHTS: Record<string, number[]> = {
  qst_raiders: [1, 1, 1],
  qst_serum: [4],
  qst_false_signal: [12, 12],
  qst_night_graze: [16, 16, 16],
  qst_blind_spot: [24, 24],
};
const QUEST_GATES = new Set(['qst_water_seal', 'qst_cargo']);
const OLD_FIXED_QUESTS: Record<string, { exp: number; gold: number }> = {
  qst_raiders: { exp: 120, gold: 40 },
  qst_serum: { exp: 80, gold: 35 },
  qst_visit_medic: { exp: 60, gold: 25 },
};

export interface QuestAuditRow {
  id: string;
  code: string;
  level: number;
  expectedExp: number;
  actualExp: number;
  expectedGold: number;
  actualGold: number;
  rule: string;
  ok: boolean;
}

/** Сверяет награды заданий с правилом xp.md: старые — фиксированные, допуски — 3 награды, новые — 2 награды уровня выдачи. */
export function auditQuestRewards(): QuestAuditRow[] {
  return WORLD21_QUESTS.map((q) => {
    let expectedExp: number;
    let expectedGold: number;
    let rule: string;
    if (OLD_FIXED_QUESTS[q.id]) {
      expectedExp = OLD_FIXED_QUESTS[q.id].exp;
      expectedGold = OLD_FIXED_QUESTS[q.id].gold;
      rule = 'старое фиксированное';
    } else if (QUEST_GATES.has(q.id)) {
      expectedExp = 3 * worldEnemyRewards(q.minLevel).exp;
      expectedGold = 3 * worldEnemyRewards(q.minLevel).gold;
      rule = '3 × награда уровня выдачи';
    } else {
      expectedExp = 2 * worldEnemyRewards(q.minLevel).exp;
      expectedGold = 2 * worldEnemyRewards(q.minLevel).gold;
      rule = '2 × награда уровня выдачи';
    }
    return {
      id: q.id,
      code: q.code,
      level: q.minLevel,
      expectedExp,
      actualExp: q.rewards.exp,
      expectedGold,
      actualGold: q.rewards.gold,
      rule,
      ok: expectedExp === q.rewards.exp && expectedGold === q.rewards.gold,
    };
  });
}

export interface XpTransitionRow {
  level: number;
  threshold: number;
  xpIn: number;
  xpOut: number;
  combatXp: number;
  questXp: number;
  combatGold: number;
  questGold: number;
  targetWins: number;
  otherWins: number;
  wins: number;
  quests: string[];
  goldOut: number;
}

export interface XpModeResult {
  mode: XpMode;
  rows: XpTransitionRow[];
  wins: number;
  winsTo10: number;
  winsTo20: number;
  winsTo30: number;
  combatXp: number;
  questXp: number;
  totalXp: number;
  leftoverAt30: number;
  goldAt10: number;
  goldAt20: number;
  goldAt30: number;
  questsDone: number;
}

export function runXpModel(mode: XpMode, offset = 0): XpModeResult {
  let carry = 0;
  let purse = 40;
  const done = new Set<string>();
  const rows: XpTransitionRow[] = [];
  const thresholdOf = (level: number) => worldExpForLevel(level);
  const xpOf = (level: number) => worldEnemyRewards(level).exp;
  const goldOf = (level: number) => worldEnemyRewards(level).gold;

  for (let level = 1; level <= 29; level++) {
    const low = level < 10 ? 1 : level < 20 ? 10 : 20;
    const high = level < 10 ? 10 : level < 20 ? 20 : 30;
    const enemy = Math.min(high, Math.max(low, level + offset));
    const xpIn = carry;
    const startGold = purse;
    let combatXp = 0;
    let questXp = 0;
    let combatGold = 0;
    let questGold = 0;
    let targetWins = 0;
    let otherWins = 0;
    const quests: string[] = [];

    for (const quest of WORLD21_QUESTS) {
      if (quest.minLevel > level || done.has(quest.id) || mode === 'none') continue;
      if (mode === 'gates' && !QUEST_GATES.has(quest.id)) continue;
      if (carry >= thresholdOf(level)) break;
      for (const target of QUEST_FIGHTS[quest.id] ?? []) {
        if (target < low || target > high) {
          throw new Error(`Цель ${quest.id} уровня ${target} вне диапазона ${low}–${high} на переходе ${level}`);
        }
        carry += xpOf(target);
        combatXp += xpOf(target);
        combatGold += goldOf(target);
        targetWins += 1;
        if (carry >= thresholdOf(level)) {
          throw new Error(`Проверить уровень при сдаче ${quest.id}: перенос опыта переполнил порог`);
        }
      }
      quests.push(quest.code);
      done.add(quest.id);
      questXp += quest.rewards.exp;
      questGold += quest.rewards.gold;
      carry += quest.rewards.exp;
    }
    // Фактическое условие допусков на этом уровне (как в модели).
    for (const gate of QUEST_GATES) {
      const q = WORLD21_QUESTS.find((item) => item.id === gate)!;
      if (mode !== 'none' && q.minLevel <= level && !done.has(gate)) {
        throw new Error(`Допуск ${gate} не выполнен к уровню ${level}`);
      }
    }
    while (carry < thresholdOf(level)) {
      carry += xpOf(enemy);
      combatXp += xpOf(enemy);
      combatGold += goldOf(enemy);
      otherWins += 1;
    }
    carry -= thresholdOf(level);
    purse += questGold + combatGold;
    rows.push({
      level,
      threshold: thresholdOf(level),
      xpIn,
      xpOut: carry,
      combatXp,
      questXp,
      combatGold,
      questGold,
      targetWins,
      otherWins,
      wins: targetWins + otherWins,
      quests,
      goldOut: purse,
    });
    if (carry < 0 || carry >= (level < 29 ? thresholdOf(level + 1) : xpOf(30))) {
      throw new Error(`Остаток ${carry} вне ожидаемого диапазона после уровня ${level}`);
    }
    void startGold;
  }
  const expectedDone = mode === 'none' ? 0 : mode === 'gates' ? 2 : 17;
  if (done.size !== expectedDone) throw new Error(`Заданий выполнено ${done.size}, ожидалось ${expectedDone}`);
  const sumCombatXp = rows.reduce((sum, r) => sum + r.combatXp, 0);
  const sumQuestXp = rows.reduce((sum, r) => sum + r.questXp, 0);
  const sumCombatGold = rows.reduce((sum, r) => sum + r.combatGold, 0);
  const sumQuestGold = rows.reduce((sum, r) => sum + r.questGold, 0);
  const sumThresholds = rows.reduce((sum, r) => sum + r.threshold, 0);
  if (sumCombatXp + sumQuestXp - sumThresholds !== carry) {
    throw new Error('Баланс опыта не сходится');
  }
  if (sumCombatGold + sumQuestGold + 40 !== purse) throw new Error('Баланс крышек не сходится');
  const sumWins = rows.reduce((sum, r) => sum + r.wins, 0);
  const sumWinsTo = (n: number) => rows.slice(0, n).reduce((sum, r) => sum + r.wins, 0);
  return {
    mode,
    rows,
    wins: sumWins,
    winsTo10: sumWinsTo(9),
    winsTo20: sumWinsTo(19),
    winsTo30: sumWins,
    combatXp: sumCombatXp,
    questXp: sumQuestXp,
    totalXp: sumCombatXp + sumQuestXp,
    leftoverAt30: carry,
    goldAt10: rows[8].goldOut,
    goldAt20: rows[18].goldOut,
    goldAt30: rows[28].goldOut,
    questsDone: done.size,
  };
}

export interface XpVerification {
  thresholds: { level: number; threshold: number }[];
  thresholdSum: number;
  questAudit: QuestAuditRow[];
  questAuditOk: boolean;
  questRewardSum: { exp: number; gold: number };
  scenarios: {
    offset: number;
    none: { wins: number; winsTo10: number; winsTo20: number; goldAt30: number };
    gates: { wins: number; winsTo10: number; winsTo20: number; goldAt30: number };
    all: { wins: number; winsTo10: number; winsTo20: number; goldAt30: number; leftoverAt30: number };
  }[];
  full: {
    none: XpModeResult;
    gates: XpModeResult;
    all: XpModeResult;
  };
  bossRewardSum: { exp: number; gold: number; list: { bossId: string; level: number; exp: number; gold: number }[] };
  checks: Record<string, boolean>;
}

export function verifyXp(): XpVerification {
  const thresholds = Array.from({ length: 29 }, (_, index) => {
    const level = index + 1;
    return { level, threshold: worldExpForLevel(level) };
  });
  const thresholdSum = thresholds.reduce((sum, row) => sum + row.threshold, 0);
  const questAudit = auditQuestRewards();
  const none = runXpModel('none', 0);
  const gates = runXpModel('gates', 0);
  const all = runXpModel('all', 0);
  const offsets = [-2, 0, 2].map((offset) => {
    const n = runXpModel('none', offset);
    const g = runXpModel('gates', offset);
    const a = runXpModel('all', offset);
    return {
      offset,
      none: { wins: n.wins, winsTo10: n.winsTo10, winsTo20: n.winsTo20, goldAt30: n.goldAt30 },
      gates: { wins: g.wins, winsTo10: g.winsTo10, winsTo20: g.winsTo20, goldAt30: g.goldAt30 },
      all: { wins: a.wins, winsTo10: a.winsTo10, winsTo20: a.winsTo20, goldAt30: a.goldAt30, leftoverAt30: a.leftoverAt30 },
    };
  });
  const bossList = WORLD21_DUNGEONS.map((d) => {
    const def = WORLD21_ENEMY_BY_ID[d.bossId];
    const rewards = worldBossRewards(def.level);
    return { bossId: d.bossId, level: def.level, exp: rewards.exp, gold: rewards.gold };
  });
  const bossRewardSum = {
    exp: bossList.reduce((sum, row) => sum + row.exp, 0),
    gold: bossList.reduce((sum, row) => sum + row.gold, 0),
    list: bossList,
  };
  const checks: Record<string, boolean> = {
    thresholdsMatchXpTable:
      JSON.stringify(thresholds.map((row) => row.threshold)) ===
      JSON.stringify([
        180, 200, 275, 300, 390, 420, 525, 560, 680, 720, 760, 900, 945, 1100, 1150, 1320, 1375, 1560, 1620, 1680,
        1740, 1950, 2015, 2240, 2310, 2550, 2625, 2880, 2960,
      ]),
    thresholdSum37930: thresholdSum === 37930,
    questRewardsAllMatch: questAudit.every((row) => row.ok),
    questExp3870: all.questXp === 3870,
    questGold1364: all.rows.reduce((sum, r) => sum + r.questGold, 0) === 1364,
    control292: none.wins === 292,
    gates286: gates.wins === 286,
    all258: all.wins === 258,
    allCompleted17: all.questsDone === 17,
    gatesCompleted2: gates.questsDone === 2,
    allLeftover30: all.leftoverAt30 === 30,
    controlNoLeftover: none.leftoverAt30 === 0 && gates.leftoverAt30 === 0,
    sensitivityMatches:
      offsets[0].none.wins === 317 &&
      offsets[0].gates.wins === 311 &&
      offsets[0].all.wins === 279 &&
      offsets[1].none.wins === 292 &&
      offsets[1].gates.wins === 286 &&
      offsets[1].all.wins === 258 &&
      offsets[2].none.wins === 271 &&
      offsets[2].gates.wins === 266 &&
      offsets[2].all.wins === 241,
    goldAt30Same: none.goldAt30 === 13460 && gates.goldAt30 === 13460 && all.goldAt30 === 13492,
    winsTo10: all.winsTo10 === 44 && gates.winsTo10 === 52 && gates.winsTo20 === 149 && gates.winsTo30 === 286,
    winsTo20All131: all.winsTo20 === 131,
  };
  // Построчное совпадение с таблицей «Все переходы» из URBA-21-xp.md.
  const expectedPerLevel = {
    none: [4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 12, 12, 13, 13, 14, 14, 15, 15, 16, 16],
    gates: [4, 4, 5, 5, 6, 6, 7, 7, 8, 5, 8, 9, 9, 10, 10, 11, 11, 12, 12, 9, 12, 13, 13, 14, 14, 15, 15, 16, 16],
    all: [3, 1, 4, 5, 4, 6, 6, 7, 8, 3, 8, 7, 9, 8, 10, 9, 11, 10, 12, 7, 12, 11, 13, 12, 14, 13, 15, 14, 16],
  };
  const expectedLeftoverAll = [75, 15, 45, 45, 45, 45, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
  const expectedQuestXpAll = [120, 90, 80, 0, 130, 0, 60, 0, 0, 450, 0, 200, 0, 220, 0, 240, 0, 260, 0, 700, 0, 300, 0, 320, 0, 340, 0, 360, 0];
  const eq = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
  checks.perLevelNoneMatchesXpMd = eq(none.rows.map((r) => r.wins), expectedPerLevel.none);
  checks.perLevelGatesMatchesXpMd = eq(gates.rows.map((r) => r.wins), expectedPerLevel.gates);
  checks.perLevelAllMatchesXpMd = eq(all.rows.map((r) => r.wins), expectedPerLevel.all);
  checks.leftoverAllMatchesXpMd = eq(all.rows.map((r) => r.xpOut), expectedLeftoverAll);
  checks.questXpPerLevelMatchesXpMd = eq(all.rows.map((r) => r.questXp), expectedQuestXpAll);
  checks.targetWinsAll11 = all.rows.reduce((sum, r) => sum + r.targetWins, 0) === 11;
  return {
    thresholds,
    thresholdSum,
    questAudit,
    questAuditOk: questAudit.every((row) => row.ok),
    questRewardSum: {
      exp: all.rows.reduce((sum, r) => sum + r.questXp, 0),
      gold: all.rows.reduce((sum, r) => sum + r.questGold, 0),
    },
    scenarios: offsets,
    full: { none, gates, all },
    bossRewardSum,
    checks,
  };
}

// ---------------------------------------------------------------------------
// Служебное: проверка API и сводка по комплектам.
// ---------------------------------------------------------------------------

export function kitTable() {
  const levels = [4, 5, 6, 7, 8, 9, 10, 14, 19, 22, 26, 28, 30];
  return levels.map((level) => ({
    level,
    series: heroSnapshot(level, 'series'),
    mixed: heroSnapshot(level, 'mixed'),
    old: heroSnapshot(level, 'old'),
    prev: heroSnapshot(level, 'prev'),
  }));
}

// ---------------------------------------------------------------------------
// Проверка данных каталога/видов/заданий (без изменения данных).
// ---------------------------------------------------------------------------

export interface CatalogAudit {
  counts: { newItems: number; oldItems: number; totalItems: number; ordinarySpecies: number; bosses: number; quests: number };
  newSellPrice35: boolean;
  newNoBonuses: boolean;
  newNoUpgrades: boolean;
  newReqLevelMatchesSeries: boolean;
  seriesPriceSumOk: boolean;
  oldBaseLevelsEqualOldLevel: boolean;
  bossLevelsFixed: boolean;
  bossTrophies: { id: string; name: string; level: number; kind: string; slots: number | null; ok: boolean }[];
  legacyItemsUntouchedNote: string;
}

/** Сверяет заявленные решения: 52+26=78, 8+5, 17 заданий, 35% выкуп новых, R старых видов, фиксированные боссы, трофеи. */
export function auditCatalog(): CatalogAudit {
  const newItems = WORLD21_ITEMS.filter((item) => item.id.startsWith('gear_'));
  const oldItems = WORLD21_ITEMS.filter((item) => !item.id.startsWith('gear_'));
  const seriesOf = (id: string) => WORLD21_SERIES.find((s) => s.itemIds.includes(id));
  const newSellPrice35 = newItems.every((item) => item.sellPrice === Math.floor((item.price * 35) / 100));
  const newNoBonuses = newItems.every((item) => !item.bonuses);
  const newNoUpgrades = newItems.every((item) => !item.upgradesTo && !item.use);
  const newReqLevelMatchesSeries = newItems.every((item) => {
    const series = seriesOf(item.id);
    return Boolean(series) && item.requirements?.level === series!.minLevel;
  });
  const seriesPriceSumOk = WORLD21_SERIES.every(
    (series) => series.itemIds.reduce((sum, id) => sum + (WORLD21_ITEM_BY_ID[id]?.price ?? 0), 0) === series.priceSum,
  );
  const oldIds = ['en_raider', 'en_drone_guard', 'en_psionic', 'en_rad_rat', 'en_sec_turret'];
  const oldBaseLevelsEqualOldLevel = oldIds.every(
    (id) => WORLD21_ENEMY_BY_ID[id]?.baseLevel === LEGACY_ENEMY_BY_ID[id]?.level && WORLD21_ENEMY_BY_ID[id]?.level === LEGACY_ENEMY_BY_ID[id]?.level,
  );
  const bossLevelsFixed = WORLD21_DUNGEONS.every((dungeon) => {
    const boss = WORLD21_ENEMY_BY_ID[dungeon.bossId];
    return Boolean(boss?.boss) && boss!.level === dungeon.levelRange[1];
  });
  const bossTrophies = WORLD21_BOSS_SPECIES.map((boss) => {
    const series = worldSeriesForLevel(boss.level);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const trophy = worldBossTrophyItem(boss.id, seed);
      if (trophy) seen.add(trophy);
    }
    const fixedItem = boss.rewards.itemId;
    const ok = fixedItem
      ? seen.size === 1 && seen.has(fixedItem)
      : Boolean(series) && series!.itemIds.length === 6 && seen.size === 6 && [...seen].every((id) => series!.itemIds.includes(id));
    return {
      id: boss.id,
      name: boss.name,
      level: boss.level,
      kind: fixedItem ? `именной: ${fixedItem}` : `серия «${series?.title}»: 6 слотов`,
      slots: series?.itemIds.length ?? null,
      ok,
    };
  });
  return {
    counts: {
      newItems: newItems.length,
      oldItems: oldItems.length,
      totalItems: WORLD21_ITEMS.length,
      ordinarySpecies: WORLD21_ORDINARY_SPECIES.length,
      bosses: WORLD21_BOSS_SPECIES.length,
      quests: WORLD21_QUESTS.length,
    },
    newSellPrice35,
    newNoBonuses,
    newNoUpgrades,
    newReqLevelMatchesSeries,
    seriesPriceSumOk,
    oldBaseLevelsEqualOldLevel,
    bossLevelsFixed,
    bossTrophies,
    legacyItemsUntouchedNote: 'старые 26 предметов не редактировались: packages/shared/src/data/items.ts не входит в diff задачи',
  };
}

/** Проверка, что нужные экспорты движка на месте (упасть сразу, если API изменился). */
export function assertEngineApi() {
  const required = {
    createWorldInitialState,
    worldEnterDungeon,
    worldCurrentRoom,
    createWorldDungeonBattle,
    worldResolveChest,
    worldResolveHazard,
    worldResolveRest,
    worldAdvanceRoom,
    worldApplyVictoryRewards,
    worldOnEnemyKilled,
    worldMarkRoomResolved,
    applyDefeatWithXp,
    resolveTurn,
    createRng,
    recalcDerived,
    scaleWorldEnemy,
    worldCanDropRewardItem,
  };
  const missing = Object.entries(required).filter(([, fn]) => typeof fn !== 'function').map(([name]) => name);
  if (missing.length > 0) throw new Error(`Нет экспортов движка: ${missing.join(', ')}`);
  return true;
}
