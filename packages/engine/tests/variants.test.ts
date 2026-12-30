import { describe, expect, it } from 'vitest';
import { createRng, resolveTurn } from '@urba/engine';
import { actionFor, enemies, prepare, simulate } from '../../../scripts/combat-research';
import { plans, rules, series, variantTurn } from '../../../scripts/variants.ts';

const raider = enemies.find(e => e.id === 'en_raider')!;
const start = () => prepare('ash', raider, 'A').battle;
const pair = actionFor('Z12', 1);

describe('Варианты второго удара #3', () => {
  it('отделяет четыре одиночных контроля от восьми вариантов каждой пары', () => {
    expect(plans).toHaveLength(4 + 3 * 8);
    expect(plans.filter(p => p.rule === 'base')).toHaveLength(7);
    for (const rule of Object.values(rules)) expect(rule.factor === 1 || !rule.cost).toBe(true);
  });

  it('совпадает с исходным T2 по всем исходам и медиане', () => {
    const t2 = simulate('A', 'ash', raider, 'T2', 50);
    const r = series(raider, 'ash', 'Z12', 'base', 50);
    expect([r.victory, r.defeat, r.draw, r.medianTurns, r.avgHp.toFixed(3)])
      .toEqual([t2.victory, t2.defeat, t2.draw, t2.medianTurns, t2.avgHp]);
  });

  it('масштабирует обе зоны до брони, не накапливает штраф и не мутирует исходный бой', () => {
    const battle = start();
    battle.player.damageMultiplier = 1;
    battle.player.minDamage = battle.player.maxDamage = 10;
    battle.player.critChance = 0;
    battle.enemy.dodgeChance = battle.enemy.parryChance = 0;
    battle.enemy.armor[1] = battle.enemy.armor[2] = 1;
    const unchanged = structuredClone(battle);
    for (const key of ['D50','D60','D70','D75'] as const) {
      const rng = { next: () => 0, int: (min: number) => min, chance: () => false };
      const { next, paid } = variantTurn(battle, pair, key, rng);
      const d = 10 * rules[key].factor;
      expect(battle.enemy.hp - next.enemy.hp).toBe(Math.round(d * 1.15 - 1) + Math.round(d * 0.5 - 1));
      expect(next.player.damageMultiplier).toBe(1);
      expect(paid).toBe(0);
    }
    expect(battle).toEqual(unchanged);
  });

  it('при нехватке выбирает только первую зону и возвращает пару после восстановления', () => {
    const battle = start();
    battle.player.spirit = 3;
    const first = variantTurn(battle, pair, 'C5', createRng(7));
    expect(first.paid).toBe(0);
    expect(first.fallback).toBe(true);
    expect(first.next).toEqual(resolveTurn(battle, actionFor('Z1', 1), createRng(7)));
    expect(first.next.player.spirit).toBe(5);
    const second = variantTurn(first.next, pair, 'C5', createRng(8));
    expect(second.paid).toBe(5);
    expect(second.next.player.spirit).toBe(2);
    expect(second.next.history[1].playerAttackZones).toEqual([1, 2]);
  });

  it('отличает полную оплату от потери заряда с учётом регенерации', () => {
    const r = series(raider, 'ash', 'Z12', 'C2', 50);
    expect(r.avgSpent).toBe(r.avgTurns * 2);
    expect(r.avgNetSpent).toBe(2);
    expect(r.fallbackTurns).toBe(0);
    expect(r.xp).toBe(45 * r.victory + 5 * r.defeat);
    expect(r.xpPerMinute).toBe((r.xp * 12 / r.turns).toFixed(3));
  });
});
