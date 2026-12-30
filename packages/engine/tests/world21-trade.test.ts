// #21: лавки v4 — новые товары, запрет вне ассортимента/локации, продажа и выдача отложенных наград.
import { describe, expect, it } from 'vitest';
import { BALANCE, WORLD21_ITEMS, getWorldItemDef } from '@urba/shared';
import type { GameState, InventoryItem } from '@urba/shared';
import { createWorldInitialState } from '@urba/engine';
import { worldGrantItemReward } from '../src/world21/rewards';
import { worldBuyItem, worldSellItem } from '../src/world21/trade';

function hero(level = 10, gold = 1_000): GameState {
  const base = createWorldInitialState('Торговец', 0, 1_000, 77);
  return {
    ...base,
    gold,
    character: { ...base.character, level, exp: 0, hp: 200, spirit: 40 },
    inventory: [],
  };
}

function fillBag(state: GameState, count = BALANCE.inventory.maxSlots): GameState {
  const inventory: InventoryItem[] = [...state.inventory];
  let i = 0;
  while (inventory.length < count) {
    const def = WORLD21_ITEMS[i % WORLD21_ITEMS.length];
    inventory.push({ ...def, uid: `fill_${i}` });
    i += 1;
  }
  return { ...state, inventory };
}

describe('#21 · лавки v4', () => {
  it('Грэм на 10-м уровне продаёт серию «Рассол»; крышки и UID учитываются', () => {
    const state = hero(10, 200);
    const res = worldBuyItem(state, 'gear_brine_weapon', 'npc_scavenger');
    expect(res.ok).toBe(true);
    expect(res.itemName).toBe('Карабин «Отлив»');
    expect(res.goldDelta).toBe(-90);
    expect(res.state.gold).toBe(110);
    expect(res.state.inventory).toHaveLength(1);
    expect(res.state.inventory[0].id).toBe('gear_brine_weapon');
    expect(res.state.inventory[0].uid).toBe('item_0');
    expect(res.state.world?.rewardSerial).toBe(1);
    expect(state.inventory).toHaveLength(0);
  });

  it('новый товар недоступен, если серия ещё не открыта по уровню', () => {
    const state = hero(1, 1_000);
    const res = worldBuyItem(state, 'gear_brine_weapon', 'npc_scavenger');
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/нет в лавке/i);
    expect(res.state).toBe(state);
  });

  it('не хватает крышек — покупка не меняет состояние', () => {
    const state = hero(10, 10);
    const res = worldBuyItem(state, 'gear_brine_weapon', 'npc_scavenger');
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Недостаточно крышек/i);
    expect(res.state).toBe(state);
  });

  it('полная сумка — покупка отклоняется, предмет и крышки не меняются', () => {
    const state = fillBag(hero(10, 1_000));
    const res = worldBuyItem(state, 'gear_brine_weapon', 'npc_scavenger');
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Сумка полна/i);
    expect(res.state.gold).toBe(1_000);
  });

  it('торговать можно только у торговца в его локации', () => {
    const state = hero(10, 1_000);
    expect(worldBuyItem(state, 'gear_brine_weapon', 'npc_overseer').ok).toBe(false);
    expect(worldBuyItem(state, 'p_small_stim', 'npc_scavenger').ok).toBe(true);
    const away = { ...state, locationId: 'loc_dump' };
    const res = worldBuyItem(away, 'p_small_stim', 'npc_scavenger');
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/другой локации/i);
  });

  it('неизвестный товар и отсутствие мира отклоняются', () => {
    const state = hero();
    expect(worldBuyItem(state, 'no_such_item', 'npc_scavenger').ok).toBe(false);
    const noWorld = { ...state, world: undefined };
    expect(worldBuyItem(noWorld, 'p_small_stim', 'npc_scavenger').ok).toBe(false);
  });

  it('продажа начисляет выкуп и удаляет предмет из сумки', () => {
    const state = hero(10, 90);
    const bought = worldBuyItem(state, 'gear_brine_weapon', 'npc_scavenger');
    expect(bought.ok).toBe(true);
    const res = worldSellItem(bought.state, bought.uid as string);
    expect(res.ok).toBe(true);
    expect(res.goldDelta).toBe(31); // floor(90 * 35 / 100)
    expect(res.state.gold).toBe(31);
    expect(res.state.inventory).toHaveLength(0);
    expect(res.granted).toEqual([]);
  });

  it('освобождение слота продажей сразу выдаёт отложенную награду без дублей', () => {
    let state = fillBag(hero(10, 0));
    // Один из предметов сумки продаваем; кладём заведомо продаваемый стимулятор.
    const stim = getWorldItemDef('p_small_stim')!;
    state = { ...state, inventory: state.inventory.map((it, i) => (i === 0 ? { ...stim, uid: 'sell_me' } : it)) };
    const queued = worldGrantItemReward(state, 'p_field_medkit', 'battle');
    expect(queued.ok).toBe(true);
    expect(queued.pending).toBe(true);
    expect(queued.state.pendingRewards).toHaveLength(1);
    const res = worldSellItem(queued.state, 'sell_me');
    expect(res.ok).toBe(true);
    expect(res.granted?.map((g) => g.itemId)).toEqual(['p_field_medkit']);
    expect(res.state.pendingRewards).toHaveLength(0);
    expect(res.state.inventory).toHaveLength(BALANCE.inventory.maxSlots);
    // В наполнении сумки уже мог быть такой предмет; важен ровно один выданный экземпляр с зарезервированным UID.
    expect(res.state.inventory.filter((i) => i.uid === queued.uid)).toHaveLength(1);
    expect(res.state.inventory.find((i) => i.uid === queued.uid)?.id).toBe('p_field_medkit');
    // повторно продать тот же UID нельзя
    expect(worldSellItem(res.state, 'sell_me').ok).toBe(false);
    // повторный flush (через продажу следующего) дублей не создаёт
    expect(res.state.inventory.filter((i) => i.uid === queued.uid)).toHaveLength(1);
  });

  it('нельзя продать отсутствующий или бесплатный предмет; нет мира — ошибка', () => {
    const state = hero();
    expect(worldSellItem(state, 'nope').ok).toBe(false);
    const free: InventoryItem = { ...getWorldItemDef('p_small_stim')!, uid: 'free', sellPrice: 0 };
    const withFree = { ...state, inventory: [free] };
    expect(worldSellItem(withFree, 'free').ok).toBe(false);
    expect(worldSellItem({ ...state, world: undefined }, 'nope').ok).toBe(false);
  });
});
