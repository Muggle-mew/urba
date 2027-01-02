// task-30 (решение автора 02.01.2027): «умные» рекомендации зон для игрока.
// Тот же расчёт ожидаемого урона, что у тактики smart в scripts/world21-simulation.ts:
// атака — зона с максимальным ожидаемым уроном (с учётом брони, блока и вероятной защиты врага),
// защита — зона с минимальным ожидаемым входящим уроном (с учётом поведения врага и истории).
// Используется UI как выбор зон по умолчанию и симуляцией — чтобы эталон E и реальная игра
// считались по одной модели. Чистые функции без React/DOM.
import { ABILITY_BY_ID, BALANCE } from '@urba/shared';
import type { AttackZone, BattleState } from '@urba/shared';
import { armorForAggressive } from './combat';

export const ZONES: AttackZone[] = [1, 2, 3, 4];
const BLOCK_FACTOR = 1 - BALANCE.combat.blockReduction * (1 - BALANCE.combat.blockBreakChance);
export const UNPROTECTED = 1 + BALANCE.combat.unprotectedBonus;

export function guardValue(c: { effects: { id: string; value: number }[] }): number {
  return c.effects.filter((e) => e.id === 'guard').reduce((sum, e) => sum + e.value, 0);
}

export function critFactor(chance: number): number {
  return 1 + (BALANCE.combat.critMultiplier - 1) * chance;
}

/**
 * Вероятность того, что зона входит в защиту врага на текущем ходу t.
 * После task-27 защита хода t+1 выбирается в конце хода t по фактической атаке игрока
 * в ходу t и хранится в history[t].enemyDefenseZones. Поэтому для хода t последняя
 * запись истории — ход t−1, и распределение защиты строится по атаке из неё:
 *   tactical — зона последней атаки с вероятностью p, каждая из трёх остальных с (1−p)/3;
 *   aggressive/defensive — одна случайная зона 1–4 (по 0.25);
 *   ход 1 без истории — resolveTurn применяет защиту [2] без броска;
 *   tactical при пустых playerAttackZones (неатакующий приём) бросает 1–4.
 * Фактический history[last].enemyDefenseZones не используется: игрок знает только
 * распределение защиты, а не результат уже сделанного броска.
 */
export function enemyDefenseProbability(battle: BattleState, zone: AttackZone): number {
  const last = battle.history[battle.history.length - 1];
  if (!last) return zone === 2 ? 1 : 0;
  if (battle.behavior === 'tactical') {
    const attacks = last.playerAttackZones;
    if (attacks.length === 0) return 0.25;
    const preferred = attacks[attacks.length - 1];
    const p = BALANCE.combat.tacticalDefenseRepeatChance;
    return zone === preferred ? p : (1 - p) / 3;
  }
  // aggressive и defensive выбирают одну случайную зону защиты из 1–4.
  return 0.25;
}

/** Ожидаемый урон одного удара игрока по зоне (без учёта уклонения — оно одинаково для всех зон). */
export function expectedPlayerStrike(battle: BattleState, zone: AttackZone): number {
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

export function bestAttackZone(battle: BattleState): AttackZone {
  let best: AttackZone = ZONES[0];
  let bestScore = -1;
  for (const zone of ZONES) {
    const score = expectedPlayerStrike(battle, zone);
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = zone;
    }
  }
  return best;
}

export interface StrikePlan {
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
export function enemyStrikePlans(battle: BattleState): StrikePlan[] {
  const e = battle.enemy;
  const plans: StrikePlan[] = [];
  const last = battle.history[battle.history.length - 1];
  const salvo = abilityInfo(e, 'damage');
  const guard = abilityInfo(e, 'guard');
  const bleed = abilityInfo(e, 'bleed');
  const push = (zone: AttackZone, p: number, kind: 'normal' | 'salvo' | 'bleed' | 'guard') => {
    if (kind === 'guard') {
      plans.push({ hits: [], p });
    } else if (kind === 'salvo') {
      // Атакующая способность бьёт в одну выбранную зону с множителем 2.
      plans.push({ hits: [{ zone, multiplier: 2 }], p });
    } else if (kind === 'bleed') {
      plans.push({ hits: [{ zone, multiplier: 1 }], p });
    } else {
      plans.push({ hits: [{ zone, multiplier: 1 }], p });
    }
  };

  if (battle.behavior === 'aggressive') {
    // После task-27 цель вероятностна: слабая зона с p, иначе равновероятно одна из
    // трёх остальных. Способность выбирается независимо (шанс 0.45), зона одна.
    const weak = armorForAggressive(battle.player.armor);
    const pWeak = BALANCE.combat.aggressiveWeakZoneChance;
    const pSalvo = salvo && salvo.affordable ? 0.45 : 0;
    for (const zone of ZONES) {
      const zoneP = zone === weak ? pWeak : (1 - pWeak) / 3;
      if (pSalvo > 0) push(zone, zoneP * pSalvo, 'salvo');
      push(zone, zoneP * (1 - pSalvo), 'normal');
    }
    return plans;
  }

  if (battle.behavior === 'defensive') {
    const pGuard = guard && guard.affordable ? 0.6 : 0;
    const pSalvo = salvo && salvo.affordable ? (1 - pGuard) * 0.25 : 0;
    const pNormal = 1 - pGuard - pSalvo;
    if (pGuard > 0) push(2 as AttackZone, pGuard, 'guard');
    for (let z = 1; z <= 4; z++) {
      const primary = z as AttackZone;
      if (pSalvo > 0) push(primary, 0.25 * pSalvo, 'salvo');
      if (pNormal > 0) push(primary, 0.25 * pNormal, 'normal');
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
    const baseP = 1 / pool.length;
    if (pBleed > 0) push(primary, baseP * pBleed, 'bleed');
    if (pSalvo > 0) push(primary, baseP * pSalvo, 'salvo');
    if (pNormal > 0) push(primary, baseP * pNormal, 'normal');
  }
  return plans;
}

export function expectedIncoming(battle: BattleState, defenseZones: AttackZone[]): number {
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

export function bestDefenseZone(battle: BattleState): AttackZone {
  let best: AttackZone = 2;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const zone of ZONES) {
    const score = expectedIncoming(battle, [zone]);
    if (score < bestScore - 1e-9) {
      bestScore = score;
      best = zone;
    }
  }
  return best;
}

/**
 * Рекомендуемые зоны для UI: одна атака с максимальным ожидаемым уроном и одна защита
 * с минимальным ожидаемым входящим уроном. Ровно те же зоны, что выбирает тактика smart
 * в E-эталоне.
 */
export function suggestPlayerZones(battle: BattleState): { attackZones: AttackZone[]; defenseZones: AttackZone[] } {
  return {
    attackZones: [bestAttackZone(battle)],
    defenseZones: [bestDefenseZone(battle)],
  };
}
