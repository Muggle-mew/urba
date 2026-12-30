import { describe, expect, it } from 'vitest';
import { applyXp } from '@urba/engine';
import { budget, loadout, policies } from '../../../scripts/budget';
import { prepareC0 } from '../../../scripts/neutral-c0';

describe('Бюджет нейтрала перед Бункером', () => {
  it('проверяет уровень, наличие денег и оба предмета, не меняя исходный профиль', () => {
    const start = { ...prepareC0('neutral'), gold: 90 };
    expect(loadout(start)).toBeNull();
    const game = applyXp(start, 100).state;
    expect(loadout({ ...game, gold: 89 })).toBeNull();
    const equipped = loadout(game)!;
    expect(equipped.gold).toBe(0);
    expect(equipped.equipment.head?.id).toBe('h_army_helmet');
    expect(equipped.equipment.weapon?.id).toBe('w_assault_rifle');
    expect(game.gold).toBe(90);
    expect(game.equipment.weapon?.id).toBe('w_rusty_pistol');
  });

  it.each([false, true])('переносит опыт и деньги после единственной сдачи квеста, mixed=%s', mixed => {
    const rows = budget(1, 'T2', 'save', mixed);
    expect(rows.map(r => [r.level,r.exp,r.wins,r.gold,r.remaining])).toEqual([
      [4,26,6,188,98], [5,33,10,260,170], [6,6,14,332,242],
    ]);
    for (const r of rows) {
      expect(r.stim).toBe(2);
      expect(r.firstKit).toBe(3);
      expect(r.freePoints).toBe(mixed ? 0 : 3);
      expect(r.kitWait).toBe(r.wait + 45);
    }
  });

  it('сверяет штраф, продажи и лечение на связанных последовательностях', () => {
    let loss = false;
    for (let seed = 1; seed <= 12; seed++) {
      const baseline = budget(seed, 'T1', 'save');
      for (const policy of policies) {
        const results = budget(seed, 'T1', policy);
        results.forEach((r,i) => {
          expect(r.gold).toBe(40 + 12*r.wins + 40 + r.sales - r.spent - r.lost);
          expect(r.sales).toBe(policy === 'keep' ? 0 : 6*r.wins);
          expect(r.turns).toBe(baseline[i]!.turns);
          expect(r.wait).toBeLessThanOrEqual(baseline[i]!.wait);
          expect(r.stim).toBeGreaterThanOrEqual(1);
          expect(r.spent).toBe((r.used + r.stim - 2)*12);
          expect(r.ready).toBe(Number(r.gold >= 90));
          expect(r.spare).toBe(Number(r.gold >= 102));
          if (r.lost > 0) loss = true;
        });
      }
    }
    expect(loss).toBe(true);
  });
});
