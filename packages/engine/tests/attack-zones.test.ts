import { describe, expect, it } from 'vitest';
import { BALANCE } from '@urba/shared';
import { validatePlayerAction } from '@urba/engine';
import {
  actionFor, enemies, factions, modes, simulate, TRIALS, zoneTactics,
} from '../../../scripts/combat-research';

describe('Исследование зон атаки #3', () => {
  it('проверяет четыре одиночные зоны и три соседние пары без смены защиты', () => {
    const attacks = [[1], [2], [3], [4], [1, 2], [2, 3], [3, 4]];
    expect(zoneTactics).toEqual(attacks.map(zones => 'Z' + zones.join('')));
    zoneTactics.forEach((tactic, i) => {
      for (const turn of [1, 2, 60]) {
        const action = actionFor(tactic, turn);
        validatePlayerAction(action);
        expect(action).toEqual({ attackZones: attacks[i], defenseZones: [2, 3] });
      }
    });
    const ordinary = enemies.filter(e => !e.boss);
    expect(ordinary.length * modes.length * factions.length * TRIALS * zoneTactics.length).toBe(1_050_000);
  });

  it('сохраняет старые метрики T1 и T2 при совпадающих зонах', () => {
    for (const [old, zone] of [['T1', 'Z2'], ['T2', 'Z12']] as const) {
      const previous = simulate('A', 'ash', enemies[0], old, 20);
      const current = simulate('A', 'ash', enemies[0], zone, 20);
      expect(previous).not.toHaveProperty('xpPerMinute');
      expect(current).toMatchObject({ ...previous, tactic: zone });
    }
  });

  it('округляет опыт за каждое поражение, включая половину единицы', () => {
    const enemy = enemies.find(e => e.id === 'en_raider')!;
    const r = simulate('B', 'ark', enemy, 'Z2', 20);
    expect(r.defeat).toBeGreaterThan(0);
    expect(r.defeatXp).toBe(5);
    expect(r.xp).toBe(45 * r.victory + 5 * r.defeat);
  });

  it('учитывает время всех боёв, опыт за поражения и проверяет заряд', () => {
    const enemy = enemies.find(e => e.id === 'en_sec_turret')!;
    const r = simulate('B', 'ark', enemy, 'Z2', 60);
    expect(r.victory).toBeGreaterThan(0);
    expect(r.draw).toBeGreaterThan(0);
    expect(r.defeat).toBeGreaterThan(0);
    expect(r.victory + r.draw + r.defeat).toBe(60);
    expect(r.avgNetSpiritSpent).toBe('0.000');
    const defeatXp = Math.round(enemy.rewards.exp * BALANCE.defeat.expPercent);
    expect(r.defeatXp).toBe(defeatXp);
    expect(r.xp).toBe(r.victory * enemy.rewards.exp + r.defeat * defeatXp);
    expect(r.secondsPerTurn).toBe(5);
    expect(r.xpPerMinute).toBe((r.xp! * 12 / r.totalTurns!).toFixed(3));
    expect(r.avgTurns).toBe((r.totalTurns! / 60).toFixed(3));
    expect(r.avgHp).toBe((r.totalHp! / 60).toFixed(3));
  });
});
