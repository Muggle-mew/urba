// #21, награды мира v4: выдача предметов, отложенная очередь при полной сумке, победа и трофеи боссов.
import { describe, expect, it } from 'vitest';
import {
  BALANCE,
  WORLD21_BOSS_SPECIES,
  WORLD21_ENEMIES,
  WORLD21_ENEMY_BY_ID,
  WORLD21_ITEMS,
  WORLD21_ORDINARY_SPECIES,
  WORLD21_SERIES_BY_ID,
  getWorldItemDef,
  worldExpForLevel,
  worldSeriesForLevel,
  type BattleRewards,
  type BattleState,
  type GameState,
  type InventoryItem,
} from '@urba/shared';
import { createBattle, createWorldEncounterBattle, createWorldInitialState } from '@urba/engine';
import {
  worldApplyVictoryRewards,
  worldBossTrophyItem,
  worldFlushPendingRewards,
  worldGrantItemReward,
} from '../src/world21/rewards';

const CAPACITY = BALANCE.inventory.maxSlots;

function fresh(seed = 1): GameState {
  return createWorldInitialState('Награды', 0, 1000, seed);
}

/** Заполняет сумку до `slots` предметов из общего каталога (26 старых + 52 новых). */
function withBag(state: GameState, slots: number): GameState {
  const inventory = [...state.inventory];
  for (let i = inventory.length; i < slots; i++) {
    const def = WORLD21_ITEMS[i % WORLD21_ITEMS.length];
    inventory.push({ ...def, uid: `bag_${i}` });
  }
  return { ...state, inventory };
}

/** Убирает `count` последних предметов из сумки, освобождая слоты. */
function freeSlots(state: GameState, count: number): GameState {
  return { ...state, inventory: state.inventory.slice(0, state.inventory.length - count) };
}

function allUids(state: GameState): string[] {
  return [
    ...state.inventory.map((item) => item.uid),
    ...Object.values(state.equipment)
      .filter((item): item is InventoryItem => Boolean(item))
      .map((item) => item.uid),
    ...(state.pendingRewards ?? []).map((entry) => entry.uid),
  ];
}

function expectUniqueUids(state: GameState): void {
  const uids = allUids(state);
  expect(new Set(uids).size).toBe(uids.length);
}

function victoryBattle(state: GameState, rewards: BattleRewards, enemyId = 'en_raider'): BattleState {
  return { ...createBattle(state, enemyId, 1, { rewards }), status: 'victory' };
}

describe('#21 · выдача предметных наград (сумка 24)', () => {
  it('23/24 — предмет сразу в сумке, UID из rewardSerial, счётчик растёт', () => {
    const start = withBag(fresh(1), CAPACITY - 1);
    const before = structuredClone(start);
    const res = worldGrantItemReward(start, 'gear_slag_weapon', 'battle');
    expect(res.ok).toBe(true);
    expect(res.delivered).toBe(true);
    expect(res.pending).toBe(false);
    expect(res.itemId).toBe('gear_slag_weapon');
    expect(res.itemName).toBe('Дробовик «Тигель»');
    expect(res.uid).toBe('item_0');
    expect(res.state.inventory).toHaveLength(CAPACITY);
    expect(res.state.inventory.at(-1)).toMatchObject({
      id: 'gear_slag_weapon',
      name: 'Дробовик «Тигель»',
      uid: 'item_0',
    });
    expect(res.state.inventory.slice(0, -1)).toEqual(start.inventory);
    expect(res.state.pendingRewards).toEqual([]);
    expect(res.state.world!.rewardSerial).toBe(1);
    expect(res.state).not.toBe(start);
    expect(start).toEqual(before);
    expectUniqueUids(res.state);
  });

  it('все 78 предметов каталога (26 старых + 52 новых) находятся и выдаются в последний слот', () => {
    expect(WORLD21_ITEMS).toHaveLength(78);
    const uids = new Set<string>();
    for (const def of WORLD21_ITEMS) {
      const start = withBag(fresh(2), CAPACITY - 1);
      const res = worldGrantItemReward(start, def.id, 'quest');
      expect(res.ok, def.id).toBe(true);
      expect(res.delivered, def.id).toBe(true);
      expect(res.pending, def.id).toBe(false);
      expect(res.itemId, def.id).toBe(def.id);
      expect(res.itemName, def.id).toBe(def.name);
      expect(res.uid, def.id).toBe('item_0');
      expect(res.state.inventory, def.id).toHaveLength(CAPACITY);
      expect(res.state.inventory.at(-1), def.id).toMatchObject({ id: def.id, name: def.name, uid: 'item_0' });
      expect(res.state.pendingRewards, def.id).toEqual([]);
      expect(res.state.world!.rewardSerial, def.id).toBe(1);
      uids.add(res.uid!);
    }
    expect(uids.size).toBe(1);
    // 26 старых ID остались на месте и тоже выдаются.
    for (const oldId of ['w_rusty_pistol', 'w_sawed_shotgun', 'h_dust_helmet', 'q_serum', 'w_psionic_mg']) {
      expect(getWorldItemDef(oldId), oldId).toBeTruthy();
      const start = withBag(fresh(2), CAPACITY - 1);
      const res = worldGrantItemReward(start, oldId, 'quest');
      expect(res.ok, oldId).toBe(true);
      expect(res.itemName, oldId).toBe(getWorldItemDef(oldId)!.name);
      expectUniqueUids(res.state);
    }
  });

  it('24/24 — предмет не теряется: pending с зарезервированным UID, сумма не изменилась', () => {
    const start = withBag(fresh(3), CAPACITY);
    const before = structuredClone(start);
    const res = worldGrantItemReward(start, 'w_psionic_mg', 'boss');
    expect(res.ok).toBe(true);
    expect(res.delivered).toBe(false);
    expect(res.pending).toBe(true);
    expect(res.itemId).toBe('w_psionic_mg');
    expect(res.itemName).toBe('Пулемёт Псионика-Владыки');
    expect(res.uid).toBe('item_0');
    expect(res.state.inventory).toEqual(start.inventory);
    expect(res.state.inventory).toHaveLength(CAPACITY);
    expect(res.state.pendingRewards).toEqual([
      { itemId: 'w_psionic_mg', source: 'boss', uid: 'item_0' },
    ]);
    expect(res.state.world!.rewardSerial).toBe(1);
    expect(res.state).not.toBe(start);
    expect(start).toEqual(before);
    expectUniqueUids(res.state);
  });

  it('два предмета при полной сумке — две записи очереди с разными UID и прежним порядком', () => {
    let state = withBag(fresh(4), CAPACITY);
    const first = worldGrantItemReward(state, 'gear_scrap_head', 'quest');
    state = first.state;
    const second = worldGrantItemReward(state, 'h_dust_helmet', 'battle');
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(first.uid).toBe('item_0');
    expect(second.uid).toBe('item_1');
    expect(first.uid).not.toBe(second.uid);
    expect(second.state.pendingRewards).toEqual([
      { itemId: 'gear_scrap_head', source: 'quest', uid: 'item_0' },
      { itemId: 'h_dust_helmet', source: 'battle', uid: 'item_1' },
    ]);
    expect(second.state.world!.rewardSerial).toBe(2);
    expect(second.state.inventory).toHaveLength(CAPACITY);
    expect(second.state.inventory).toEqual(state.inventory);
    expectUniqueUids(second.state);
  });

  it('после JSON-перезагрузки очередь и UID те же; выдача даёт ровно один экземпляр', () => {
    let state = withBag(fresh(5), CAPACITY);
    state = worldGrantItemReward(state, 'gear_scrap_head', 'quest').state;
    state = worldGrantItemReward(state, 'gear_scrap_chest', 'quest').state;
    const reloaded = JSON.parse(JSON.stringify(state)) as GameState;
    expect(reloaded.pendingRewards).toEqual(state.pendingRewards);
    expect(reloaded.world!.rewardSerial).toBe(2);
    const flushed = worldFlushPendingRewards(freeSlots(reloaded, 1));
    expect(flushed.granted).toEqual([{ itemId: 'gear_scrap_head', source: 'quest', uid: 'item_0' }]);
    expect(flushed.granted[0].uid).toBe('item_0');
    expect(flushed.state.inventory).toHaveLength(CAPACITY);
    const issued = flushed.state.inventory.filter((item) => item.uid === 'item_0');
    expect(issued).toHaveLength(1);
    expect(issued[0]).toMatchObject({ id: 'gear_scrap_head' });
    expect(flushed.state.pendingRewards).toEqual([
      { itemId: 'gear_scrap_chest', source: 'quest', uid: 'item_1' },
    ]);
    expect(flushed.state.world!.rewardSerial).toBe(2);
    // Повторный flush при полной сумке не дублирует выдачу.
    const again = worldFlushPendingRewards(flushed.state);
    expect(again.state).toBe(flushed.state);
    expect(again.granted).toEqual([]);
    expect(again.pendingCount).toBe(1);
    expect(flushed.state.inventory.filter((item) => item.uid === 'item_0')).toHaveLength(1);
  });

  it('неизвестный предмет — ошибка, state без изменений, rewardSerial не растёт', () => {
    const start = fresh(6);
    const before = structuredClone(start);
    const res = worldGrantItemReward(start, 'no_such_item', 'battle');
    expect(res.ok).toBe(false);
    expect(res.error).toBeTruthy();
    expect(res.error).toContain('no_such_item');
    expect(res.state).toBe(start);
    expect(res.delivered).toBe(false);
    expect(res.pending).toBe(false);
    expect(res.itemId).toBeUndefined();
    expect(res.uid).toBeUndefined();
    expect(start).toEqual(before);
    expect(start.world!.rewardSerial).toBe(0);
    expect(start.inventory).toHaveLength(1);
    expect(start.pendingRewards).toEqual([]);
    // При полной сумке неизвестный предмет тоже не попадает в очередь.
    const full = withBag(fresh(6), CAPACITY);
    const denied = worldGrantItemReward(full, 'nope', 'battle');
    expect(denied.ok).toBe(false);
    expect(denied.state).toBe(full);
    expect(full.pendingRewards).toEqual([]);
    expect(full.world!.rewardSerial).toBe(0);
  });

  it('без state.world (старая схема) — понятная ошибка и состояние без изменений', () => {
    const v3: GameState = { ...fresh(7), version: 3, world: undefined, pendingRewards: undefined };
    const before = structuredClone(v3);
    const res = worldGrantItemReward(v3, 'h_dust_helmet', 'battle');
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/v4/);
    expect(res.state).toBe(v3);
    expect(res.delivered).toBe(false);
    expect(res.pending).toBe(false);
    expect(res.uid).toBeUndefined();
    expect(v3).toEqual(before);
    expect(v3.world).toBeUndefined();
  });

  it('UID награды не сталкивается с занятыми item_N в сумке, экипировке и очереди', () => {
    // В сумке и экипировке уже лежат item_0 и item_1 (например, из старых данных), счётчик ещё 0.
    let state = fresh(8);
    state = {
      ...state,
      inventory: [...state.inventory, { ...getWorldItemDef('h_dust_helmet')!, uid: 'item_0' }],
      equipment: { ...state.equipment, head: { ...getWorldItemDef('h_dust_helmet')!, uid: 'item_1' } },
    };
    const res = worldGrantItemReward(state, 'gear_scrap_head', 'battle');
    expect(res.ok).toBe(true);
    expect(res.uid).toBe('item_2');
    expect(res.state.world!.rewardSerial).toBe(3);
    expect(res.state.inventory.at(-1)?.uid).toBe('item_2');
    expectUniqueUids(res.state);

    // Занятый зарезервированный UID в очереди тоже учитывается (сумка полна).
    const queued: GameState = {
      ...withBag(fresh(8), CAPACITY),
      pendingRewards: [{ itemId: 'h_dust_helmet', source: 'quest', uid: 'item_0' }],
    };
    const pendingRes = worldGrantItemReward(queued, 'h_dust_helmet', 'battle');
    expect(pendingRes.ok).toBe(true);
    expect(pendingRes.pending).toBe(true);
    expect(pendingRes.uid).toBe('item_1');
    expect(pendingRes.state.pendingRewards!.map((entry) => entry.uid)).toEqual(['item_0', 'item_1']);
    expectUniqueUids(pendingRes.state);
  });
});

describe('#21 · выдача отложенных наград', () => {
  it('flush на пустой очереди — тот же state и пустой granted', () => {
    const state = fresh(10);
    expect(state.pendingRewards).toEqual([]);
    const res = worldFlushPendingRewards(state);
    expect(res.state).toBe(state);
    expect(res.granted).toEqual([]);
    expect(res.pendingCount).toBe(0);
    // Поля очереди может не быть вовсе — это тоже «пусто».
    const noQueue: GameState = { ...fresh(10), pendingRewards: undefined };
    const res2 = worldFlushPendingRewards(noQueue);
    expect(res2.state).toBe(noQueue);
    expect(res2.granted).toEqual([]);
    expect(res2.pendingCount).toBe(0);
  });

  it('flush при полной сумке ничего не меняет и не дублирует очередь', () => {
    const full = worldGrantItemReward(withBag(fresh(11), CAPACITY), 'gear_scrap_head', 'boss').state;
    const before = structuredClone(full);
    const res = worldFlushPendingRewards(full);
    expect(res.state).toBe(full);
    expect(res.granted).toEqual([]);
    expect(res.pendingCount).toBe(1);
    expect(full).toEqual(before);
    const second = worldFlushPendingRewards(res.state);
    expect(second.state).toBe(full);
    expect(second.granted).toEqual([]);
    expect(second.pendingCount).toBe(1);
    expect(full.pendingRewards).toHaveLength(1);
    expect(full.inventory).toHaveLength(CAPACITY);
    expectUniqueUids(full);
  });

  it('освободили один слот — выдаётся ровно первая запись с зарезервированным UID', () => {
    let state = withBag(fresh(12), CAPACITY);
    state = worldGrantItemReward(state, 'gear_scrap_head', 'quest').state;
    state = worldGrantItemReward(state, 'gear_scrap_chest', 'quest').state;
    expect(state.pendingRewards!.map((entry) => entry.uid)).toEqual(['item_0', 'item_1']);
    const freed = freeSlots(state, 1);
    const before = structuredClone(freed);
    const res = worldFlushPendingRewards(freed);
    expect(res.granted).toHaveLength(1);
    expect(res.granted[0]).toEqual({ itemId: 'gear_scrap_head', source: 'quest', uid: 'item_0' });
    expect(res.pendingCount).toBe(1);
    expect(res.state.inventory).toHaveLength(CAPACITY);
    expect(res.state.inventory.at(-1)).toMatchObject({ id: 'gear_scrap_head', uid: 'item_0' });
    expect(res.state.inventory.filter((item) => item.uid === 'item_0')).toHaveLength(1);
    expect(res.state.inventory.slice(0, -1)).toEqual(freed.inventory);
    expect(res.state.pendingRewards).toEqual([
      { itemId: 'gear_scrap_chest', source: 'quest', uid: 'item_1' },
    ]);
    expect(res.state.world!.rewardSerial).toBe(2);
    expect(res.state).not.toBe(freed);
    expect(freed).toEqual(before);
    expectUniqueUids(res.state);
  });

  it('освободили ещё слот — выдаётся вторая запись, очередь пустеет; лишний flush безопасен', () => {
    let state = withBag(fresh(13), CAPACITY);
    state = worldGrantItemReward(state, 'gear_scrap_head', 'quest').state;
    state = worldGrantItemReward(state, 'gear_scrap_chest', 'quest').state;
    state = worldFlushPendingRewards(freeSlots(state, 1)).state;
    expect(state.pendingRewards).toHaveLength(1);
    // После первого flush сумка снова полна: без освобождения места второй не проходит.
    const blocked = worldFlushPendingRewards(state);
    expect(blocked.state).toBe(state);
    expect(blocked.granted).toEqual([]);
    expect(blocked.pendingCount).toBe(1);
    // Освобождаем не последний слот (там лежит item_0), а первый — item_0 должен остаться.
    const freedAgain: GameState = { ...state, inventory: state.inventory.slice(1) };
    const res = worldFlushPendingRewards(freedAgain);
    expect(res.granted).toEqual([{ itemId: 'gear_scrap_chest', source: 'quest', uid: 'item_1' }]);
    expect(res.pendingCount).toBe(0);
    expect(res.state.inventory).toHaveLength(CAPACITY);
    expect(res.state.inventory.at(-1)).toMatchObject({ id: 'gear_scrap_chest', uid: 'item_1' });
    expect(res.state.pendingRewards).toEqual([]);
    expect(res.state.world!.rewardSerial).toBe(2);
    // Третий flush: очередь пуста — тот же state, дублей нет.
    const empty = worldFlushPendingRewards(res.state);
    expect(empty.state).toBe(res.state);
    expect(empty.granted).toEqual([]);
    expect(empty.pendingCount).toBe(0);
    expect(res.state.inventory.filter((item) => item.uid === 'item_0')).toHaveLength(1);
    expect(res.state.inventory.filter((item) => item.uid === 'item_1')).toHaveLength(1);
    expectUniqueUids(res.state);
  });

  it('flush соблюдает порядок очереди и количество свободных мест', () => {
    let state = withBag(fresh(14), CAPACITY);
    for (const id of ['gear_scrap_head', 'gear_scrap_chest', 'gear_scrap_waist']) {
      state = worldGrantItemReward(state, id, 'quest').state;
    }
    expect(state.pendingRewards!.map((entry) => entry.itemId)).toEqual([
      'gear_scrap_head',
      'gear_scrap_chest',
      'gear_scrap_waist',
    ]);
    const res = worldFlushPendingRewards(freeSlots(state, 2));
    expect(res.granted.map((entry) => entry.itemId)).toEqual(['gear_scrap_head', 'gear_scrap_chest']);
    expect(res.granted.map((entry) => entry.uid)).toEqual(['item_0', 'item_1']);
    expect(res.pendingCount).toBe(1);
    expect(res.state.inventory).toHaveLength(CAPACITY);
    expect(res.state.inventory.slice(-2).map((item) => item.uid)).toEqual(['item_0', 'item_1']);
    expect(res.state.pendingRewards).toEqual([
      { itemId: 'gear_scrap_waist', source: 'quest', uid: 'item_2' },
    ]);
    // Освобождаем ещё места — уходит остаток очереди.
    const rest = worldFlushPendingRewards(freeSlots(res.state, 3));
    expect(rest.granted).toEqual([{ itemId: 'gear_scrap_waist', source: 'quest', uid: 'item_2' }]);
    expect(rest.pendingCount).toBe(0);
    expect(rest.state.pendingRewards).toEqual([]);
    expectUniqueUids(rest.state);
  });

  it('неизвестный предмет в голове очереди не теряется: flush останавливается', () => {
    let state = withBag(fresh(15), CAPACITY);
    state = worldGrantItemReward(state, 'gear_scrap_head', 'quest').state;
    state = worldGrantItemReward(state, 'gear_scrap_chest', 'quest').state;
    // Голова очереди — неизвестный ID с зарезервированным UID (как после сбоя данных).
    const broken: GameState = {
      ...state,
      pendingRewards: [
        { itemId: 'missing_item', source: 'quest', uid: 'item_0' },
        state.pendingRewards![1],
      ],
    };
    const before = structuredClone(broken);
    const freed = freeSlots(broken, 1);
    const res = worldFlushPendingRewards(freed);
    expect(res.state).toBe(freed);
    expect(res.granted).toEqual([]);
    expect(res.pendingCount).toBe(2);
    expect(res.state.inventory).toHaveLength(CAPACITY - 1);
    expect(res.state.pendingRewards).toEqual(broken.pendingRewards);
    expect(broken).toEqual(before);
    // Убрали неизвестную запись — следующая известная выдаётся со своим UID.
    const repaired: GameState = { ...freed, pendingRewards: freed.pendingRewards!.slice(1) };
    const after = worldFlushPendingRewards(repaired);
    expect(after.granted).toEqual([{ itemId: 'gear_scrap_chest', source: 'quest', uid: 'item_1' }]);
    expect(after.state.pendingRewards).toEqual([]);
    expectUniqueUids(after.state);
  });

  it('неизвестный предмет в середине очереди: выданное до него не теряется, хвост остаётся', () => {
    let state = withBag(fresh(16), CAPACITY);
    for (const id of ['gear_scrap_head', 'gear_scrap_chest']) {
      state = worldGrantItemReward(state, id, 'quest').state;
    }
    const queued = state.pendingRewards!;
    const broken: GameState = {
      ...state,
      pendingRewards: [
        queued[0],
        { itemId: 'missing_item', source: 'quest', uid: 'item_99' },
        queued[1],
      ],
    };
    const res = worldFlushPendingRewards(freeSlots(broken, 2));
    expect(res.granted.map((entry) => entry.itemId)).toEqual(['gear_scrap_head']);
    expect(res.pendingCount).toBe(2);
    expect(res.state.inventory).toHaveLength(CAPACITY - 1);
    expect(res.state.inventory.some((item) => item.uid === 'item_0')).toBe(true);
    expect(res.state.inventory.some((item) => item.uid === 'item_1')).toBe(false);
    expect(res.state.pendingRewards).toEqual([
      { itemId: 'missing_item', source: 'quest', uid: 'item_99' },
      queued[1],
    ]);
    expectUniqueUids(res.state);
  });

  it('flush без state.world очередь не трогает', () => {
    const base = worldGrantItemReward(withBag(fresh(17), CAPACITY), 'gear_scrap_head', 'quest').state;
    const v3: GameState = {
      ...base,
      version: 3,
      world: undefined,
      pendingRewards: [{ itemId: 'gear_scrap_head', source: 'quest', uid: 'item_0' }],
    };
    const res = worldFlushPendingRewards(v3);
    expect(res.state).toBe(v3);
    expect(res.granted).toEqual([]);
    expect(res.pendingCount).toBe(1);
    expect(v3.inventory).toHaveLength(CAPACITY);
  });
});

describe('#21 · награды за победу', () => {
  it('победа: опыт, крышки и предмет из боя (рейдер Убежища)', () => {
    const start = fresh(18);
    const card = start.world!.encounters['loc_shelter12'][0];
    const battle: BattleState = { ...createWorldEncounterBattle(start, card.id, 42), status: 'victory' };
    expect(battle.rewards).toEqual({ exp: 45, gold: 12, itemId: 'h_dust_helmet' });
    const beforeState = structuredClone(start);
    const beforeBattle = structuredClone(battle);
    const res = worldApplyVictoryRewards(start, battle);
    expect(res.ok).toBe(true);
    expect(res.error).toBeUndefined();
    expect(res.exp).toBe(45);
    expect(res.gold).toBe(12);
    expect(res.itemId).toBe('h_dust_helmet');
    expect(res.itemName).toBe('Пылевой шлем');
    expect(res.itemDelivered).toBe(true);
    expect(res.itemPending).toBe(false);
    expect(res.leveledUp).toEqual([]);
    expect(res.state.character).toMatchObject({ level: 1, exp: 45 });
    expect(res.state.gold).toBe(52);
    expect(res.state.inventory).toHaveLength(start.inventory.length + 1);
    expect(res.state.inventory.at(-1)).toMatchObject({
      id: 'h_dust_helmet',
      name: 'Пылевой шлем',
      uid: 'item_0',
    });
    expect(res.state.pendingRewards).toEqual([]);
    expect(res.state.world!.rewardSerial).toBe(1);
    // Задания, замена встреч и подземелья — не дело наград: мир не тронут, кроме rewardSerial.
    expect({ ...res.state.world!, rewardSerial: start.world!.rewardSerial }).toEqual(start.world);
    expect(start).toEqual(beforeState);
    expect(battle).toEqual(beforeBattle);
    expectUniqueUids(res.state);
  });

  it('не-победа (ongoing/defeat/draw) — ok:false, состояние и награды не меняются', () => {
    const start = withBag(fresh(19), 10);
    for (const status of ['ongoing', 'defeat', 'draw'] as const) {
      const battle: BattleState = {
        ...createBattle(start, 'en_raider', 1, {
          rewards: { exp: 999, gold: 999, itemId: 'h_dust_helmet' },
        }),
        status,
      };
      const before = structuredClone(start);
      const res = worldApplyVictoryRewards(start, battle);
      expect(res.ok, status).toBe(false);
      expect(res.error, status).toBeTruthy();
      expect(res.state, status).toBe(start);
      expect(start).toEqual(before);
      expect(res.exp).toBeUndefined();
      expect(res.gold).toBeUndefined();
      expect(res.itemId).toBeUndefined();
      expect(res.itemName).toBeUndefined();
      expect(res.itemDelivered).toBeUndefined();
      expect(res.itemPending).toBeUndefined();
      expect(res.leveledUp).toBeUndefined();
    }
  });

  it('canDropItem:false — опыт и крышки начислены, предмет не выдан и не возвращён', () => {
    const start = fresh(20);
    const battle = victoryBattle(start, { exp: 45, gold: 12, itemId: 'q_serum' });
    const calls: { state: GameState; itemId: string }[] = [];
    const before = structuredClone(start);
    const res = worldApplyVictoryRewards(start, battle, {
      canDropItem: (state, itemId) => {
        calls.push({ state, itemId });
        return false;
      },
    });
    expect(res.ok).toBe(true);
    expect(res.exp).toBe(45);
    expect(res.gold).toBe(12);
    expect(calls).toHaveLength(1);
    expect(calls[0].itemId).toBe('q_serum');
    // Проверка получает состояние уже с начисленными опытом и крышками.
    expect(calls[0].state.character.exp).toBe(45);
    expect(calls[0].state.gold).toBe(52);
    expect(res.itemId).toBeUndefined();
    expect(res.itemName).toBeUndefined();
    expect(res.itemDelivered).toBe(false);
    expect(res.itemPending).toBe(false);
    expect(res.state.character).toMatchObject({ level: 1, exp: 45 });
    expect(res.state.gold).toBe(52);
    expect(res.state.inventory).toEqual(start.inventory);
    expect(res.state.pendingRewards).toEqual([]);
    expect(res.state.world!.rewardSerial).toBe(0);
    expect(start).toEqual(before);
  });

  it('canDropItem:true — квестовый предмет падает как обычно', () => {
    const start = fresh(20);
    const battle = victoryBattle(start, { exp: 45, gold: 12, itemId: 'q_serum' });
    let asked = 0;
    const res = worldApplyVictoryRewards(start, battle, {
      canDropItem: () => {
        asked += 1;
        return true;
      },
    });
    expect(asked).toBe(1);
    expect(res.ok).toBe(true);
    expect(res.itemId).toBe('q_serum');
    expect(res.itemName).toBe('Ампула сыворотки');
    expect(res.itemDelivered).toBe(true);
    expect(res.itemPending).toBe(false);
    expect(res.state.inventory.at(-1)).toMatchObject({ id: 'q_serum', uid: 'item_0' });
  });

  it('полная сумка: победа начисляет опыт/крышки, предмет уходит в pending и не теряется', () => {
    const start = withBag(fresh(22), CAPACITY);
    const battle = victoryBattle(start, { exp: 45, gold: 12, itemId: 'gear_slag_weapon' });
    const before = structuredClone(start);
    const res = worldApplyVictoryRewards(start, battle);
    expect(res.ok).toBe(true);
    expect(res.exp).toBe(45);
    expect(res.gold).toBe(12);
    expect(res.itemId).toBe('gear_slag_weapon');
    expect(res.itemName).toBe('Дробовик «Тигель»');
    expect(res.itemDelivered).toBe(false);
    expect(res.itemPending).toBe(true);
    expect(res.state.inventory).toEqual(start.inventory);
    expect(res.state.pendingRewards).toEqual([
      { itemId: 'gear_slag_weapon', source: 'battle', uid: 'item_0' },
    ]);
    expect(res.state.world!.rewardSerial).toBe(1);
    expect(res.state.character).toMatchObject({ level: 1, exp: 45 });
    expect(res.state.gold).toBe(52);
    expect(start).toEqual(before);
    // Освободили слот — предмет приходит с тем же зарезервированным UID.
    const flushed = worldFlushPendingRewards(freeSlots(res.state, 1));
    expect(flushed.granted).toEqual([{ itemId: 'gear_slag_weapon', source: 'battle', uid: 'item_0' }]);
    expect(flushed.state.inventory.at(-1)).toMatchObject({ id: 'gear_slag_weapon', uid: 'item_0' });
    expect(flushed.state.pendingRewards).toEqual([]);
    expectUniqueUids(flushed.state);
  });

  it('опыт v4: 180 опыта с 1-го уровня поднимает на 2-й и возвращает leveledUp', () => {
    const start = fresh(23);
    expect(worldExpForLevel(1)).toBe(180);
    const battle = victoryBattle(start, { exp: 180, gold: 5 });
    const res = worldApplyVictoryRewards(start, battle);
    expect(res.ok).toBe(true);
    expect(res.exp).toBe(180);
    expect(res.gold).toBe(5);
    expect(res.leveledUp).toEqual([2]);
    expect(res.itemId).toBeUndefined();
    expect(res.itemDelivered).toBe(false);
    expect(res.itemPending).toBe(false);
    expect(res.state.character).toMatchObject({ level: 2, exp: 0, freePoints: 5 });
    expect(res.state.gold).toBe(45);
    // Старый порог (100 опыта) не применён: со 99 опыта уровень ещё 1-й.
    const low = worldApplyVictoryRewards(start, victoryBattle(start, { exp: 99, gold: 0 }));
    expect(low.state.character).toMatchObject({ level: 1, exp: 99 });
    expect(low.leveledUp).toEqual([]);
  });

  it('30-й уровень: опыт не копится, leveledUp пуст', () => {
    const base = fresh(24);
    const start: GameState = { ...base, character: { ...base.character, level: 30, exp: 0 } };
    const res = worldApplyVictoryRewards(start, victoryBattle(start, { exp: 500, gold: 10 }));
    expect(res.ok).toBe(true);
    expect(res.exp).toBe(500);
    expect(res.gold).toBe(10);
    expect(res.leveledUp).toEqual([]);
    expect(res.state.character.level).toBe(30);
    expect(res.state.character.exp).toBe(0);
    expect(res.state.gold).toBe(50);
  });

  it('босс: трофей из серии уровня, при полной сумке source=boss', () => {
    const start = withBag(fresh(25), CAPACITY);
    const bossDef = WORLD21_ENEMY_BY_ID['en_ash_keeper'];
    expect(bossDef?.boss).toBeTruthy();
    const trophy = worldBossTrophyItem('en_ash_keeper', 7);
    expect(trophy).toBeTruthy();
    const battle: BattleState = {
      ...createBattle(start, 'en_ash_keeper', 5, {
        enemy: bossDef,
        rewards: { exp: 280, gold: 66, itemId: trophy },
        rules: 'v4',
      }),
      status: 'victory',
    };
    expect(battle.boss).toBeTruthy();
    const res = worldApplyVictoryRewards(start, battle);
    expect(res.ok).toBe(true);
    expect(res.exp).toBe(280);
    expect(res.gold).toBe(66);
    expect(res.itemId).toBe(trophy);
    expect(res.itemName).toBe(getWorldItemDef(trophy!)?.name);
    expect(res.itemDelivered).toBe(false);
    expect(res.itemPending).toBe(true);
    expect(res.state.pendingRewards).toEqual([{ itemId: trophy, source: 'boss', uid: 'item_0' }]);
    // 280 опыта: 180 до 2-го уровня, остаток 100 из 200.
    expect(res.state.character).toMatchObject({ level: 2, exp: 100 });
    expect(res.leveledUp).toEqual([2]);
    expect(res.state.gold).toBe(40 + 66);
  });

  it('отрицательные, NaN, Infinity и дробные награды не ломают опыт и крышки', () => {
    const start = fresh(26);
    const before = structuredClone(start);
    const negative = worldApplyVictoryRewards(
      start,
      victoryBattle(start, { exp: -500, gold: -10, itemId: 'h_dust_helmet' }),
    );
    expect(negative.ok).toBe(true);
    expect(negative.exp).toBe(0);
    expect(negative.gold).toBe(0);
    expect(negative.state.character).toMatchObject({ level: 1, exp: 0 });
    expect(negative.state.gold).toBe(40);
    // Предмет при этом не теряется.
    expect(negative.itemId).toBe('h_dust_helmet');
    expect(negative.itemDelivered).toBe(true);
    expect(start).toEqual(before);

    const nan = worldApplyVictoryRewards(
      start,
      victoryBattle(start, { exp: Number.NaN, gold: Number.NaN }),
    );
    expect(nan.ok).toBe(true);
    expect(nan.exp).toBe(0);
    expect(nan.gold).toBe(0);
    expect(Number.isNaN(nan.state.character.exp)).toBe(false);
    expect(Number.isNaN(nan.state.gold)).toBe(false);
    expect(nan.state.character.exp).toBe(0);
    expect(nan.state.gold).toBe(40);

    const fractional = worldApplyVictoryRewards(start, victoryBattle(start, { exp: 12.9, gold: 3.9 }));
    expect(fractional.exp).toBe(12);
    expect(fractional.gold).toBe(3);
    expect(fractional.state.character.exp).toBe(12);
    expect(fractional.state.gold).toBe(43);

    const infinity = worldApplyVictoryRewards(
      start,
      victoryBattle(start, { exp: Number.POSITIVE_INFINITY, gold: Number.POSITIVE_INFINITY }),
    );
    expect(infinity.exp).toBe(0);
    expect(infinity.gold).toBe(0);
    expect(infinity.state.character.exp).toBe(0);
    expect(infinity.state.gold).toBe(40);
  });

  it('победа без state.world — ok:false и никаких начислений', () => {
    const base = fresh(27);
    const v3: GameState = { ...base, version: 3, world: undefined, pendingRewards: undefined };
    const battle = victoryBattle(v3, { exp: 45, gold: 12, itemId: 'h_dust_helmet' });
    const before = structuredClone(v3);
    const res = worldApplyVictoryRewards(v3, battle);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/v4/);
    expect(res.state).toBe(v3);
    expect(res.exp).toBeUndefined();
    expect(res.gold).toBeUndefined();
    expect(v3).toEqual(before);
    expect(v3.character.exp).toBe(0);
    expect(v3.gold).toBe(40);
    expect(v3.pendingRewards).toBeUndefined();
  });

  it('награда без предмета: canDropItem не вызывается, предмет не появляется', () => {
    const start = fresh(28);
    const battle = victoryBattle(start, { exp: 12, gold: 3 });
    let asked = 0;
    const res = worldApplyVictoryRewards(start, battle, {
      canDropItem: () => {
        asked += 1;
        return true;
      },
    });
    expect(asked).toBe(0);
    expect(res.ok).toBe(true);
    expect(res.exp).toBe(12);
    expect(res.gold).toBe(3);
    expect(res.itemId).toBeUndefined();
    expect(res.itemName).toBeUndefined();
    expect(res.itemDelivered).toBe(false);
    expect(res.itemPending).toBe(false);
    expect(res.state.inventory).toEqual(start.inventory);
    expect(res.state.pendingRewards).toEqual([]);
    expect(res.state.world!.rewardSerial).toBe(0);
    expect(res.state.gold).toBe(43);
  });

  it('неизвестный предмет в награде боя не отменяет опыт и крышки', () => {
    const start = fresh(29);
    const battle = victoryBattle(start, { exp: 45, gold: 12, itemId: 'no_such_item' });
    const res = worldApplyVictoryRewards(start, battle);
    expect(res.ok).toBe(true);
    expect(res.exp).toBe(45);
    expect(res.gold).toBe(12);
    expect(res.itemId).toBeUndefined();
    expect(res.itemName).toBeUndefined();
    expect(res.itemDelivered).toBe(false);
    expect(res.itemPending).toBe(false);
    expect(res.state.character).toMatchObject({ level: 1, exp: 45 });
    expect(res.state.gold).toBe(52);
    expect(res.state.inventory).toEqual(start.inventory);
    expect(res.state.pendingRewards).toEqual([]);
    expect(res.state.world!.rewardSerial).toBe(0);
  });
});

describe('#21 · трофей босса', () => {
  it('все пять боссов: предмет существует в каталоге; Владыка всегда отдаёт именной пулемёт', () => {
    expect(WORLD21_BOSS_SPECIES).toHaveLength(5);
    expect(WORLD21_ENEMIES.filter((enemy) => enemy.boss)).toHaveLength(5);
    for (const boss of WORLD21_BOSS_SPECIES) {
      for (const seed of [0, 1, 2, 7, 42, 123456789]) {
        const itemId = worldBossTrophyItem(boss.id, seed);
        expect(itemId, `${boss.id}:${seed}`).toBeTruthy();
        expect(getWorldItemDef(itemId!), `${boss.id}:${itemId}`).toBeTruthy();
      }
      if (boss.id === 'en_boss_psionic') {
        for (const seed of [0, 1, 5, 99, 123456, -7]) {
          expect(worldBossTrophyItem(boss.id, seed), `Владыка:${seed}`).toBe('w_psionic_mg');
        }
      }
    }
  });

  it('серии трофеев: 6 → «Сборщик», 19 → «Шлак», 26 → «Плавильщик», 30 → «Гелиос»; 10 — именной пулемёт', () => {
    const expected: Record<string, string> = {
      en_ash_keeper: 'sborshchik',
      en_salt_baron: 'shlak',
      en_smelter: 'plavilshchik',
      en_helios_zero: 'gelios',
    };
    for (const [bossId, seriesId] of Object.entries(expected)) {
      const boss = WORLD21_ENEMY_BY_ID[bossId];
      const series = worldSeriesForLevel(boss.level);
      expect(series?.id, bossId).toBe(seriesId);
      for (let seed = 0; seed < 60; seed++) {
        const itemId = worldBossTrophyItem(bossId, seed);
        expect(itemId, `${bossId}:${seed}`).toBeTruthy();
        expect(series!.itemIds, `${bossId}:${seed}`).toContain(itemId);
      }
    }
    // Уровень Владыки (10) попадает в «Рассол», но трофей именной и в серию не входит.
    expect(WORLD21_ENEMY_BY_ID['en_boss_psionic'].level).toBe(10);
    expect(worldSeriesForLevel(10)?.id).toBe('rassol');
    for (let seed = 0; seed < 60; seed++) {
      expect(worldBossTrophyItem('en_boss_psionic', seed)).toBe('w_psionic_mg');
    }
    expect(WORLD21_SERIES_BY_ID['rassol'].itemIds).not.toContain('w_psionic_mg');
  });

  it('детерминизм: один и тот же seed даёт тот же предмет, вызовы не влияют друг на друга', () => {
    for (const boss of WORLD21_BOSS_SPECIES) {
      for (const seed of [0, 1, 3, 17, 2024, 0xffffffff]) {
        const first = worldBossTrophyItem(boss.id, seed);
        worldBossTrophyItem('en_ash_keeper', seed + 1);
        worldBossTrophyItem('en_smelter', seed * 7 + 3);
        const second = worldBossTrophyItem(boss.id, seed);
        expect(second, `${boss.id}:${seed}`).toBe(first);
      }
    }
    const series = WORLD21_SERIES_BY_ID['sborshchik'];
    for (let seed = 0; seed < 50; seed++) {
      const first = worldBossTrophyItem('en_ash_keeper', seed);
      const second = worldBossTrophyItem('en_ash_keeper', seed);
      expect(first).toBe(second);
      expect(series.itemIds).toContain(first);
    }
  });

  it('Смотритель золы за 200 seed выдаёт все шесть слотов серии, включая старый «Обрез»', () => {
    const series = WORLD21_SERIES_BY_ID['sborshchik'];
    expect(series.itemIds).toHaveLength(6);
    expect(series.itemIds).toContain('w_sawed_shotgun'); // старый ID «Обрез»
    const counts = new Map<string, number>();
    for (let seed = 0; seed < 200; seed++) {
      const itemId = worldBossTrophyItem('en_ash_keeper', seed)!;
      expect(series.itemIds).toContain(itemId);
      counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([...series.itemIds].sort());
    expect(counts.get('w_sawed_shotgun')).toBeGreaterThan(0);
    for (const [itemId, count] of counts) expect(count, itemId).toBeGreaterThan(0);
  });

  it('не-босс и неизвестный вид — undefined', () => {
    for (const enemy of WORLD21_ORDINARY_SPECIES) {
      for (const seed of [0, 1, 42]) {
        expect(worldBossTrophyItem(enemy.id, seed), enemy.id).toBeUndefined();
      }
    }
    for (const id of ['', 'en_unknown', 'en_boss', 'en_boss_psionic ']) {
      expect(worldBossTrophyItem(id, 1), JSON.stringify(id)).toBeUndefined();
    }
  });
});
