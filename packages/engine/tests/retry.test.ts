import { describe, expect, it } from 'vitest';
import { applyDefeatWithXp, recalcDerivedFromState } from '@urba/engine';
import { entry, retry, returnAfterLoss } from '../../../scripts/retry.ts';

describe('Повторные походы нейтрала', () => {
  it('переносит остаток XP, крышки и два стима после рейдеров', () => {
    for (const [level, gold, xp] of [[4,188,26], [5,260,33], [6,332,6]]) {
      for (const bought of [false, true]) {
        const g = entry(level, bought);
        expect(g.gold).toBe(gold - (bought ? 90 : 0));
        expect(g.character.exp).toBe(xp);
        expect(g.character.freePoints).toBe(0);
        expect(g.inventory.filter(i => i.id === 'p_small_stim')).toHaveLength(2);
      }
    }
  });

  it('после поражения восстанавливает HP без сброса XP, денег и заряда', () => {
    const g = entry(4, true);
    g.character.spirit = 7;
    const fallen = applyDefeatWithXp(g, 200, 0).state;
    const r = returnAfterLoss(fallen);
    expect(r.game.locationId).toBe(g.locationId);
    expect(r.game.dungeon).toBeNull();
    expect(r.game.travel).toBeNull();
    expect(r.game.character.spirit).toBe(7);
    expect(r.game.character.exp).toBe(46);
    expect(r.game.gold).toBe(89);
    expect(r.game.character.hp).toBe(recalcDerivedFromState(g).maxHp);
    expect(r.seconds).toBe((g.character.hp - fallen.character.hp) * 5);
  });

  it('не выдаёт бесплатный стим при нехватке денег', () => {
    const g = applyDefeatWithXp(entry(4, false), 45, 0).state;
    g.inventory = [];
    expect(returnAfterLoss({ ...g, gold: 11 }).noStim).toBe(1);
    const paid = returnAfterLoss({ ...g, gold: 12 });
    expect([paid.spent, paid.game.gold, paid.noStim]).toEqual([12, 0, 0]);
  });

  it('повторяет только поражения и сводит все балансы до крышки', () => {
    const rows = retry(5, true, false, 12);
    expect(rows).toEqual(retry(5, true, false, 12));
    let starts = 12, gold = 12 * 170;
    for (const row of rows) {
      expect(row.starts).toBe(starts);
      expect(row.won + row.lost + row.draws).toBe(starts);
      starts = row.lost;
      gold += row.earned - row.penalty - row.purchaseCost - row.finalGold;
      expect(Object.values(row).every(x => typeof x !== 'number' || Number.isFinite(x))).toBe(true);
    }
    expect(gold).toBe(0);
  });
});
