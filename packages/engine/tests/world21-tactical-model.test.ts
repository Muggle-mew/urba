// task-27: вероятностный тактический ИИ и синхронизация модели scripts/world21-simulation.ts
// с фактическим движком. Здесь проверяются и формулы модели, и их совпадение с эмпирикой
// resolveTurn на seed'ах для тактических (Владыка, Гелиос), агрессивного (Барон) и
// оборонительного (Мастер) боссов.
import { describe, expect, it } from 'vitest';
import { BALANCE, WORLD21_ENEMY_BY_ID } from '@urba/shared';
import type { AttackZone, BattleState, TurnHistory } from '@urba/shared';
import {
  armorForAggressive,
  createBattle,
  createInitialState,
  createRng,
  resolveTurn,
} from '@urba/engine';
import {
  enemyDefenseProbability,
  enemyStrikePlans,
  expectedIncoming,
  expectedPlayerStrike,
} from '../../../scripts/world21-simulation';

const ZONES: AttackZone[] = [1, 2, 3, 4];
const P_TACTICAL = BALANCE.combat.tacticalDefenseRepeatChance;
const P_AGGRESSIVE = BALANCE.combat.aggressiveWeakZoneChance;
const OTHER_SHARE = (1 - P_TACTICAL) / 3;

function historyEntry(
  playerAttackZones: AttackZone[],
  playerDefenseZones: AttackZone[] = [4],
): TurnHistory {
  return { playerAttackZones, playerDefenseZones, enemyAttackZones: [], enemyDefenseZones: [] };
}

/**
 * Бой с боссом v4, в котором за один ход никто не умирает и не меняет поведение:
 * огромные HP, минимальный детерминированный урон, без способностей и эффектов.
 * Это позволяет измерять распределение выборов ИИ на 1000 seed без шума побед/фаз.
 */
function makeBossBattle(enemyId: string): BattleState {
  const state = createInitialState('ark', 'Тестер', 0);
  const def = WORLD21_ENEMY_BY_ID[enemyId]!;
  const battle = createBattle(state, enemyId, 1, { enemy: def });
  battle.player.hp = 100_000;
  battle.player.maxHp = 100_000;
  battle.player.minDamage = 1;
  battle.player.maxDamage = 1;
  battle.player.damageMultiplier = 1;
  battle.player.critChance = 0;
  battle.player.effects = [];
  battle.enemy.hp = 100_000;
  battle.enemy.maxHp = 100_000;
  battle.enemy.minDamage = 1;
  battle.enemy.maxDamage = 1;
  battle.enemy.critChance = 0;
  battle.enemy.dodgeChance = 0;
  battle.enemy.parryChance = 0;
  battle.enemy.effects = [];
  battle.enemy.abilities = [];
  return battle;
}

/**
 * Эмпирическое распределение защиты на следующий ход: после хода 1 история хранит
 * enemyDefenseZones, выбранные тактическим ИИ по атаке игрока в ходу 1 и применяемые
 * в ходу 2. Модель на состоянии после хода 1 предсказывает именно это распределение.
 * Возвращает [модель, эмпирика] по зонам 1–4.
 */
function empiricalDefense(enemyId: string, seeds: number): { model: number[]; empirical: number[] } {
  const counts: Record<AttackZone, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let sampleAfterTurn: BattleState | undefined;
  for (let seed = 1; seed <= seeds; seed++) {
    const next = resolveTurn(
      makeBossBattle(enemyId),
      { attackZones: [1], defenseZones: [4] },
      createRng(seed),
    );
    expect(next.history).toHaveLength(1);
    expect(next.history[0].enemyDefenseZones).toHaveLength(1);
    counts[next.history[0].enemyDefenseZones[0]] += 1;
    sampleAfterTurn = next;
  }
  return {
    model: ZONES.map((zone) => enemyDefenseProbability(sampleAfterTurn!, zone)),
    empirical: ZONES.map((zone) => counts[zone] / seeds),
  };
}

/**
 * Эмпирическое распределение зоны атаки врага в ходу 1 (по history[0].enemyAttackZones)
 * против модели enemyStrikePlans, посчитанной до хода 1. Способности в тестовых боях
 * отключены, поэтому залп/страж не добавляют вторую зону.
 */
function empiricalAttack(enemyId: string, seeds: number): { model: number[]; empirical: number[] } {
  const counts: Record<AttackZone, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let sampleBeforeTurn: BattleState | undefined;
  for (let seed = 1; seed <= seeds; seed++) {
    const battle = makeBossBattle(enemyId);
    if (seed === 1) sampleBeforeTurn = structuredClone(battle);
    const next = resolveTurn(battle, { attackZones: [1], defenseZones: [4] }, createRng(seed));
    expect(next.history[0].enemyAttackZones).toHaveLength(1);
    counts[next.history[0].enemyAttackZones[0]] += 1;
  }
  const plans = enemyStrikePlans(sampleBeforeTurn!);
  return {
    model: ZONES.map((zone) =>
      plans
        .filter((plan) => plan.hits.some((hit) => hit.zone === zone))
        .reduce((sum, plan) => sum + plan.p, 0),
    ),
    empirical: ZONES.map((zone) => counts[zone] / seeds),
  };
}

function expectModelMatchesEmpirical(model: number[], empirical: number[], tolerance: number): void {
  expect(model.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 10);
  expect(empirical.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 10);
  for (let index = 0; index < ZONES.length; index++) {
    expect(
      Math.abs(model[index] - empirical[index]),
      `зона ${ZONES[index]}: модель ${model[index].toFixed(4)} против эмпирики ${empirical[index].toFixed(4)}`,
    ).toBeLessThan(tolerance);
  }
}

describe('task-27 · модель защиты врага', () => {
  it('tactical: p на последнюю атаку и (1−p)/3 на остальные; ход 1 — [2]; без атаки — 1/4', () => {
    const battle = createBattle(createInitialState('ark', 'Тестер', 0), 'en_psionic', 1);
    // Ход 1: истории нет — resolveTurn применяет защиту [2] без броска.
    for (const zone of ZONES) {
      expect(enemyDefenseProbability(battle, zone)).toBe(zone === 2 ? 1 : 0);
    }

    // На ходу t последняя запись — ход t−1: защита хода t выбрана по атаке [3].
    // Фактическая enemyDefenseZones из истории ([1]) на распределение не влияет.
    battle.history = [
      { playerAttackZones: [3], playerDefenseZones: [4], enemyAttackZones: [], enemyDefenseZones: [1] },
    ];
    for (const zone of ZONES) {
      expect(enemyDefenseProbability(battle, zone)).toBeCloseTo(
        zone === 3 ? P_TACTICAL : OTHER_SHARE,
        12,
      );
    }
    expect(ZONES.reduce((sum, zone) => sum + enemyDefenseProbability(battle, zone), 0)).toBeCloseTo(1, 12);

    // Старая история с парой: предпочтительна последняя атакованная зона пары.
    battle.history = [
      { playerAttackZones: [1, 2], playerDefenseZones: [3, 4], enemyAttackZones: [2, 3], enemyDefenseZones: [1, 2] },
    ];
    expect(enemyDefenseProbability(battle, 2)).toBeCloseTo(P_TACTICAL, 12);
    expect(enemyDefenseProbability(battle, 1)).toBeCloseTo(OTHER_SHARE, 12);
    expect(enemyDefenseProbability(battle, 3)).toBeCloseTo(OTHER_SHARE, 12);
    expect(enemyDefenseProbability(battle, 4)).toBeCloseTo(OTHER_SHARE, 12);

    // Неатакующий приём (пустые playerAttackZones): защита на следующий ход случайна.
    battle.history = [historyEntry([])];
    for (const zone of ZONES) expect(enemyDefenseProbability(battle, zone)).toBe(0.25);
  });

  it('aggressive и defensive: защита равновероятна 1–4, ход 1 — [2]', () => {
    const state = createInitialState('ark', 'Тестер', 0);
    for (const enemyId of ['en_raider', 'en_drone_guard']) {
      const battle = createBattle(state, enemyId, 1);
      for (const zone of ZONES) {
        expect(enemyDefenseProbability(battle, zone)).toBe(zone === 2 ? 1 : 0);
      }
      battle.history = [historyEntry([1])];
      for (const zone of ZONES) expect(enemyDefenseProbability(battle, zone)).toBe(0.25);
    }
  });
});

describe('task-27 · модель атаки врага', () => {
  it('aggressive: слабая зона p, остальные (1−p)/3; залп 0.45 не меняет выбор зоны', () => {
    const battle = makeBossBattle('en_salt_baron');
    battle.enemy.abilities = ['ab_enemy_salvo'];
    battle.enemy.spirit = 30;
    battle.player.armor = { 1: 5, 2: 1, 3: 3, 4: 2 };
    const weak = armorForAggressive(battle.player.armor);
    expect(weak).toBe(2);

    const plans = enemyStrikePlans(battle);
    expect(plans.reduce((sum, plan) => sum + plan.p, 0)).toBeCloseTo(1, 12);
    for (const zone of ZONES) {
      const zoneWeight = plans
        .filter((plan) => plan.hits.some((hit) => hit.zone === zone))
        .reduce((sum, plan) => sum + plan.p, 0);
      expect(zoneWeight).toBeCloseTo(zone === weak ? P_AGGRESSIVE : (1 - P_AGGRESSIVE) / 3, 12);
    }
    const salvoWeight = plans
      .filter((plan) => plan.hits.some((hit) => hit.multiplier === 2))
      .reduce((sum, plan) => sum + plan.p, 0);
    expect(salvoWeight).toBeCloseTo(0.45, 12);

    // Не хватает духа на залп: способность не выбирается, распределение зон прежнее.
    battle.enemy.spirit = 0;
    const noSpirit = enemyStrikePlans(battle);
    expect(noSpirit.reduce((sum, plan) => sum + plan.p, 0)).toBeCloseTo(1, 12);
    expect(
      noSpirit.filter((plan) => plan.hits.some((hit) => hit.multiplier === 2)),
    ).toHaveLength(0);
    for (const zone of ZONES) {
      const zoneWeight = noSpirit
        .filter((plan) => plan.hits.some((hit) => hit.zone === zone))
        .reduce((sum, plan) => sum + plan.p, 0);
      expect(zoneWeight).toBeCloseTo(zone === weak ? P_AGGRESSIVE : (1 - P_AGGRESSIVE) / 3, 12);
    }
  });

  it('defensive: страж 0.6, залп (1−0.6)·0.25, остальные удары равномерны по зонам', () => {
    const battle = makeBossBattle('en_smelter');
    battle.enemy.abilities = ['ab_enemy_armor', 'ab_enemy_salvo'];
    battle.enemy.spirit = 32;
    const plans = enemyStrikePlans(battle);
    expect(plans.reduce((sum, plan) => sum + plan.p, 0)).toBeCloseTo(1, 12);
    const guardWeight = plans
      .filter((plan) => plan.hits.length === 0)
      .reduce((sum, plan) => sum + plan.p, 0);
    expect(guardWeight).toBeCloseTo(0.6, 12);
    const salvoWeight = plans
      .filter((plan) => plan.hits.some((hit) => hit.multiplier === 2))
      .reduce((sum, plan) => sum + plan.p, 0);
    expect(salvoWeight).toBeCloseTo(0.4 * 0.25, 12);
    // 0.6 — страж без удара; на зоны приходится 0.4: по 0.1 на зону (0.025 залп + 0.075 удар).
    for (const zone of ZONES) {
      const zoneWeight = plans
        .filter((plan) => plan.hits.some((hit) => hit.zone === zone))
        .reduce((sum, plan) => sum + plan.p, 0);
      expect(zoneWeight).toBeCloseTo(0.1, 12);
    }
  });

  it('tactical: атака по-прежнему выбирается по прошлой истории и избегает прошлой защиты игрока', () => {
    const battle = makeBossBattle('en_boss_psionic');
    battle.enemy.spirit = 0;
    battle.history = [historyEntry([1], [3])];
    const plans = enemyStrikePlans(battle);
    expect(plans.reduce((sum, plan) => sum + plan.p, 0)).toBeCloseTo(1, 12);
    for (const zone of ZONES) {
      const zoneWeight = plans
        .filter((plan) => plan.hits.some((hit) => hit.zone === zone))
        .reduce((sum, plan) => sum + plan.p, 0);
      // Одна зона защиты игрока ([3]) исключена, три открытые равновероятны.
      expect(zoneWeight).toBeCloseTo(zone === 3 ? 0 : 1 / 3, 12);
    }
  });
});

describe('task-27 · модель совпадает с движком на 1000 seed', () => {
  it('Владыка и Гелиос (tactical): распределение защиты history[0].enemyDefenseZones', () => {
    for (const enemyId of ['en_boss_psionic', 'en_helios_zero']) {
      const { model, empirical } = empiricalDefense(enemyId, 1000);
      // p = 0.65 → 0.65 / 0.1167 на зону; допуск 0.06 — около 4σ для 1000 seed.
      expectModelMatchesEmpirical(model, empirical, 0.06);
    }
  });

  it('Барон (aggressive) и Мастер (defensive): распределение зоны атаки врага', () => {
    for (const enemyId of ['en_salt_baron', 'en_smelter']) {
      const { model, empirical } = empiricalAttack(enemyId, 1000);
      expectModelMatchesEmpirical(model, empirical, 0.06);
    }
  });

  it('expectedPlayerStrike и expectedIncoming учитывают вероятностные предпочтения ИИ', () => {
    const tactical = makeBossBattle('en_boss_psionic');
    tactical.player.minDamage = 10;
    tactical.player.maxDamage = 10;
    tactical.enemy.armor = { 1: 1, 2: 2, 3: 2, 4: 1 };
    tactical.history = [historyEntry([1])];
    const expectedPreferred = expectedPlayerStrike(tactical, 1);
    const expectedOther = expectedPlayerStrike(tactical, 4);
    expect(Number.isFinite(expectedPreferred)).toBe(true);
    expect(Number.isFinite(expectedOther)).toBe(true);
    // Зоны 1 и 4 имеют одинаковую броню и разную вероятность защиты (0.65 против 0.1167):
    // ожидаемый урон по чаще защищаемой зоне ниже.
    expect(expectedPreferred).toBeLessThan(expectedOther);

    const aggressive = makeBossBattle('en_salt_baron');
    aggressive.enemy.minDamage = 10;
    aggressive.enemy.maxDamage = 10;
    aggressive.player.armor = { 1: 2, 2: 2, 3: 2, 4: 2 };
    aggressive.player.effects = [];
    // Слабая зона при равной броне — [1]; защита от неё выгоднее, чем от случайной [2].
    expect(expectedIncoming(aggressive, [1])).toBeLessThan(expectedIncoming(aggressive, [2]));
  });
});
