import { describe, expect, it } from 'vitest';
import { actionFor } from '../../../scripts/combat-research';
import { cases, measure } from '../../../scripts/tactics';

describe('Повторное сравнение T2/T3/T4', () => {
  it('покрывает все сочетания A/B и исключает связки нейтрала в C', () => {
    expect(new Set(cases.map(c => [c.mode, c.enemy.id, c.faction, c.level, c.tactic].join('/'))).size).toBe(241);
    const neutral = cases.filter(c => c.faction === 'neutral');
    expect(neutral).toHaveLength(16);
    expect(neutral.every(c => c.tactic !== 'T4')).toBe(true);
    expect(() => measure({ ...neutral[0], tactic: 'T4' }, 1)).toThrow('Связка');
  });

  it('меняет защиту, затем только первый ход', () => {
    expect(actionFor('T2', 1)).toEqual({ attackZones: [1, 2], defenseZones: [2, 3] });
    expect(actionFor('T3', 1)).toEqual({ attackZones: [1, 2], defenseZones: [1, 2] });
    expect(actionFor('T4', 1)).toEqual({ attackZones: [], defenseZones: [1, 2], comboId: 'combo_rip' });
    expect(actionFor('T4', 2)).toEqual(actionFor('T3', 2));
  });

  it('повторяет выборку, учитывает опыт поражения и цену связки', () => {
    const scenario = cases.find(c => c.mode === 'B' && c.enemy.boss && c.tactic === 'T4')!;
    const result = measure(scenario, 30);
    expect(result).toEqual(measure(scenario, 30));
    expect(result.firstSeed).toBe(3001);
    expect(result.spent).toBe(5);
    expect(result.victory + result.defeat + result.draw).toBe(30);
    expect(result.defeat).toBeGreaterThan(0);
    const exp = scenario.enemy.rewards.exp;
    expect(result.xp).toBe(result.victory * exp + result.defeat * Math.round(exp * 0.1));
  });
});
