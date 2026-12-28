// Конвейер урона (damagePipeline) — чистая функция без мутаций.
// Поведение полностью совпадает с боевым движком прототипа: порядок бросков и бросков кубика сохранён.
import { BALANCE } from '@urba/shared';
import type { ActiveEffect, ArmorByZone, AttackZone, Rng } from '@urba/shared';

export interface DamageAttacker {
  minDamage: number;
  maxDamage: number;
  critChance: number;
  damageMultiplier: number;
  effects: ActiveEffect[];
}

export interface DamageDefender {
  armor: ArmorByZone;
  dodgeChance: number;
  parryChance: number;
  effects: ActiveEffect[];
}

export interface DamageInput {
  attacker: DamageAttacker;
  defender: DamageDefender;
  /** Зона, по которой пришёл удар. */
  zone: AttackZone;
  /** Множитель приёма/шага связки (обычный удар = 1). */
  multiplier: number;
  /** Зоны, которые защитник выбрал для защиты на этот ход. */
  defenderZones: AttackZone[];
  rng: Rng;
}

export interface DamageResult {
  hit: boolean;
  damage: number;
  crit: boolean;
  blocked: boolean;
  broken: boolean;
  dodged: boolean;
  parried: boolean;
  /** Эффект «Прицеливание» (focus) был израсходован этим ударом (бросок крита состоялся). */
  focusConsumed: boolean;
  /** Итоговая броня зоны с учётом эффекта guard; 0, если удар не дошёл. */
  armor: number;
  /** Зона входила в выбранную защиту защитника. */
  defended: boolean;
}

function effectSum(effects: ActiveEffect[], id: string): number {
  return effects.filter((e) => e.id === id).reduce((s, e) => s + e.value, 0);
}

/**
 * Конвейер урона. Порядок как в прототипе:
 * 1) уклонение → промах (крит не бросается, focus не тратится);
 * 2) крит (шанс = critChance + focus, зажат в [0,1]; focus тратится, если он был);
 * 3) базовый бросок int(min,max) × множитель;
 * 4) ослабление атакующего (×max(0.1, 1 − weaken)) и множитель фракции;
 * 5) незащищённая зона: ×1.15, затем проверка парирования;
 * 6) защищённая зона: 25% пробить блок, иначе урон ×0.5;
 * 7) крит ×1.5;
 * 8) вычитание брони зоны (+ guard), минимум 1 урона, округление.
 */
export function damagePipeline(input: DamageInput): DamageResult {
  const C = BALANCE.combat;
  const { attacker, defender, zone, multiplier, defenderZones, rng } = input;
  const miss = (partial: Partial<DamageResult>): DamageResult => ({
    hit: false,
    damage: 0,
    crit: false,
    blocked: false,
    broken: false,
    dodged: false,
    parried: false,
    focusConsumed: false,
    armor: 0,
    defended: false,
    ...partial,
  });

  // 1. Уклонение
  if (rng.chance(defender.dodgeChance)) {
    return miss({ dodged: true });
  }

  // 2. Крит (эффект «Прицеливание» усиливает шанс и снимается после этого удара)
  const focusBonus = effectSum(attacker.effects, 'focus');
  const critChance = Math.min(1, Math.max(0, attacker.critChance + focusBonus));
  const crit = rng.chance(critChance);
  const focusConsumed = focusBonus > 0;

  // 3. Базовый бросок урона
  const minD = Math.max(1, Math.round(attacker.minDamage));
  const maxD = Math.max(minD, Math.round(attacker.maxDamage));
  let damage = rng.int(minD, maxD) * multiplier;

  // 4. Ослабление атакующего и фракционный множитель
  const weaken = effectSum(attacker.effects, 'weaken');
  damage *= Math.max(0.1, 1 - weaken);
  damage *= attacker.damageMultiplier;

  const defended = defenderZones.includes(zone);
  if (!defended) damage *= 1 + C.unprotectedBonus;

  // 5. Парирование (только по незащищённой зоне)
  if (!defended && rng.chance(defender.parryChance)) {
    return miss({ parried: true, focusConsumed, defended });
  }

  // 6. Блок/пробитие блока
  let blocked = false;
  let broken = false;
  if (defended) {
    broken = rng.chance(C.blockBreakChance);
    if (!broken) {
      blocked = true;
      damage *= 1 - C.blockReduction;
    }
  }

  // 7. Крит
  if (crit) damage *= C.critMultiplier;

  // 8. Броня зоны (+ бафф «Бронепластины»)
  const armor = Math.max(0, defender.armor[zone] + effectSum(defender.effects, 'guard'));
  const finalDamage = Math.max(C.minHitDamage, Math.round(damage - armor));

  return {
    hit: true,
    damage: finalDamage,
    crit,
    blocked,
    broken,
    dodged: false,
    parried: false,
    focusConsumed,
    armor,
    defended,
  };
}
