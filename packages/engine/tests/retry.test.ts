import { describe, expect, it } from 'vitest';
import { addItemById, applyDefeatWithXp, recalcDerivedFromState } from '@urba/engine';
import { getItemDef } from '@urba/shared';
import { entry, healFromBag, retry, returnAfterLoss } from '../../../scripts/retry.ts';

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

describe('Лечение найденными расходниками', () => {
  it('лечит армейской аптечкой и двумя стимуляторами за один экран, не расходует Антирад', () => {
    const g = entry(4, true);
    const hp = g.character.hp;
    g.character.hp -= 115;
    addItemById(g, getItemDef('p_field_medkit')!, 'kit');
    addItemById(g, getItemDef('p_antirad')!, 'anti');
    const r = healFromBag(g);
    expect([r.small, r.kits, r.game.character.hp]).toEqual([2, 1, hp]);
    expect(r.game.inventory.map(i => i.uid)).toContain('anti');
    expect(g.character.hp).toBe(hp - 115);
  });

  it('выбирает минимальную дозу при остатке меньше 30 и останавливается при полном HP', () => {
    const g = entry(5, false);
    addItemById(g, getItemDef('p_field_medkit')!, 'kit');
    expect(healFromBag(g).game).toBe(g);
    g.character.hp--;
    expect(healFromBag(g)).toMatchObject({ small: 1, kits: 0 });
  });

  it('сохраняет контроль, расходует найденные аптечки и учитывает стоимость повторных входов', () => {
    const control = retry(4, false, true, 40);
    const all = retry(4, false, true, 40, true);
    expect(all).toEqual(retry(4, false, true, 40, true));
    expect(control.every(r => !r.medkits && !r.returnKits && !r.returnSmall && r.consumed <= r.starts)).toBe(true);
    expect(all[0]!.medkits).toBeGreaterThan(0);
    expect(all[0]!.consumed).toBeGreaterThan(all[0]!.starts);
    expect(all[0]!.returnSmall + all[0]!.returnKits).toBeGreaterThan(0);
    expect(all.at(-1)!.returnSmall + all.at(-1)!.returnKits).toBe(0);
    let starts = 40, gold = 40 * 188;
    for (const r of all) {
      expect(r.starts).toBe(starts);
      expect(r.won + r.lost + r.draws).toBe(starts);
      starts = r.lost;
      gold += r.earned - r.penalty - r.purchaseCost - r.finalGold;
    }
    expect(gold).toBe(0);
  });
});
