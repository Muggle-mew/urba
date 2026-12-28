import { describe, expect, it } from 'vitest';
import { getItemDef } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { buyItem, createInitialState, sellItem, upgradeItem, upgradeCostOf } from '@urba/engine';

describe('торговля', () => {
  it('нормальный: покупка списывает крышки и добавляет предмет в сумку', () => {
    const state = createInitialState('ark', 'Купец', 0);
    const goldBefore = state.gold;
    const countBefore = state.inventory.length;
    const res = buyItem(state, 'w_sawed_shotgun');
    expect(res.ok).toBe(true);
    expect(res.state.gold).toBe(goldBefore - 30);
    expect(res.state.inventory.length).toBe(countBefore + 1);
    expect(res.state.inventory.some((i) => i.id === 'w_sawed_shotgun')).toBe(true);
  });

  it('ошибка: покупка без крышек и неизвестного товара отклоняется', () => {
    const state = createInitialState('ark', 'Купец', 0);
    const poor: GameState = { ...state, gold: 0 };
    const noMoney = buyItem(poor, 'w_sawed_shotgun');
    expect(noMoney.ok).toBe(false);
    expect(noMoney.error).toBe('Недостаточно крышек');
    expect(buyItem(state, 'w_does_not_exist').ok).toBe(false);
  });

  it('нормальный: продажа начисляет цену продажи и убирает предмет', () => {
    const state = createInitialState('ark', 'Купец', 0);
    const item = state.inventory[0];
    expect(item).toBeTruthy();
    const res = sellItem(state, item.uid);
    expect(res.ok).toBe(true);
    expect(res.state.gold).toBe(state.gold + item.sellPrice);
    expect(res.state.inventory.some((i) => i.uid === item.uid)).toBe(false);
    // Повторная продажа того же uid отклоняется.
    expect(sellItem(res.state, item.uid).ok).toBe(false);
  });

  it('нормальный: улучшение предмета в сумке заменяет его и списывает стоимость', () => {
    const base = createInitialState('ark', 'Кузнец', 0);
    const def = getItemDef('w_sawed_shotgun');
    expect(def?.upgradesTo).toBe('w_sawed_shotgun_plus');
    const state: GameState = {
      ...base,
      gold: 100,
      inventory: [...base.inventory, { ...def!, uid: 'upg_shotgun' }],
    };
    const cost = upgradeCostOf(state.inventory[state.inventory.length - 1]);
    expect(cost).toBeGreaterThan(0);
    const res = upgradeItem(state, 'upg_shotgun');
    expect(res.ok).toBe(true);
    expect(res.state.gold).toBe(100 - cost);
    const upgraded = res.state.inventory.find((i) => i.uid === 'upg_shotgun');
    expect(upgraded?.id).toBe('w_sawed_shotgun_plus');
  });

  it('нормальный: улучшение экипированного предмета обновляет слот', () => {
    const base = createInitialState('rusted', 'Кузнец', 0);
    const helm = getItemDef('h_army_helmet');
    expect(helm?.upgradesTo).toBe('h_army_helmet_plus');
    const state: GameState = {
      ...base,
      gold: 1000,
      equipment: { ...base.equipment, head: { ...helm!, uid: 'eq_helm' } },
    };
    const res = upgradeItem(state, 'eq_helm');
    expect(res.ok).toBe(true);
    expect(res.state.equipment.head?.id).toBe('h_army_helmet_plus');
    expect(res.state.gold).toBe(1000 - (helm!.upgradeCost ?? 0));
  });

  it('ошибка: без крышек или для предмета без улучшения — отказ', () => {
    const base = createInitialState('ark', 'Кузнец', 0);
    const potion = base.inventory.find((i) => i.kind === 'consumable');
    expect(potion).toBeTruthy();
    expect(upgradeItem(base, potion!.uid).ok).toBe(false);

    const def = getItemDef('w_sawed_shotgun')!;
    const poor: GameState = {
      ...base,
      gold: 0,
      inventory: [...base.inventory, { ...def, uid: 'upg_shotgun_poor' }],
    };
    const res = upgradeItem(poor, 'upg_shotgun_poor');
    expect(res.ok).toBe(false);
    expect(res.state).toBe(poor);
  });
});
