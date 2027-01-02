// #21: движок подземелий v4 — генерация по seed, вход/выход, комнаты, переходы и бой из комнаты.
import { describe, expect, it } from 'vitest';
import {
  BALANCE,
  DUNGEON_BY_ID as LEGACY_DUNGEON_BY_ID,
  WORLD21_DUNGEONS,
  WORLD21_DUNGEON_BY_ID,
  WORLD21_ENEMY_BY_ID,
  WORLD21_ITEM_BY_ID,
  WORLD21_ITEMS,
  WORLD21_LOCATIONS,
  worldBossRewards,
  worldSeriesForLevel,
  type DungeonRoomKind,
  type GameState,
  type Rng,
} from '@urba/shared';
import {
  createRng,
  createWorldInitialState,
  currentRoom as legacyCurrentRoom,
  effectiveStats,
  enterDungeon as legacyEnterDungeon,
  exitDungeon as legacyExitDungeon,
  generateDungeon as generateLegacyDungeon,
  recalcDerived,
  scaleWorldEnemy,
} from '@urba/engine';
import {
  createWorldDungeonBattle,
  worldAdvanceRoom,
  worldCurrentDungeon,
  worldCurrentRoom,
  worldEnterDungeon,
  worldExitDungeon,
  worldGenerateDungeon,
  worldIsRoomResolved,
  worldMarkRoomResolved,
  worldResolveChest,
  worldResolveHazard,
  worldResolveRest,
  worldRoomKey,
} from '../src/world21/dungeons';
import { worldBossTrophyItem, worldFlushPendingRewards } from '../src/world21/rewards';

function baseState(locationId?: string): GameState {
  const initial = createWorldInitialState('Искатель', 0, 1, 42);
  return locationId ? { ...initial, locationId, travel: null } : initial;
}

function atEntry(dungeonId: string): GameState {
  return baseState(WORLD21_DUNGEON_BY_ID[dungeonId].locationId);
}

function enter(dungeonId: string, seed: number): GameState {
  return worldEnterDungeon(atEntry(dungeonId), dungeonId, seed);
}

/** Подменённый ГСЧ: по умолчанию «максимально удачный» (min золота, предмет есть, уклонение есть). */
function fakeRng(overrides: Partial<Rng> = {}): Rng {
  return {
    next: () => 0.5,
    int: (min: number) => min,
    chance: () => true,
    ...overrides,
  };
}

function seedWithFirstRoom(kind: DungeonRoomKind, dungeonId = 'dungeon_bunker'): number {
  for (let seed = 1; seed < 5000; seed++) {
    if (worldGenerateDungeon(dungeonId, seed).floors[0][0].kind === kind) return seed;
  }
  throw new Error(`Не найден seed с первой комнатой типа ${kind}`);
}

function atBoss(dungeonId: string, seed: number): GameState {
  const entered = enter(dungeonId, seed);
  return { ...entered, dungeon: { ...entered.dungeon!, floor: 2, roomIndex: 3 } };
}

describe('генерация подземелий v4', () => {
  it('все 5 подземелий: 3 этажа × 4 комнаты, ровно один босс — последняя комната, уровень босса фиксирован', () => {
    expect(WORLD21_DUNGEONS).toHaveLength(5);
    const expected: [string, string, number][] = [
      ['dungeon_ashfield', 'en_ash_keeper', 6],
      ['dungeon_bunker', 'en_boss_psionic', 10],
      ['dungeon_salt_mines', 'en_salt_baron', 19],
      ['dungeon_factory', 'en_smelter', 26],
      ['dungeon_abyss', 'en_helios_zero', 30],
    ];
    for (const [dungeonId, bossId, bossLevel] of expected) {
      const def = WORLD21_DUNGEON_BY_ID[dungeonId];
      expect(def, dungeonId).toBeTruthy();
      expect(def.bossId).toBe(bossId);
      expect(WORLD21_ENEMY_BY_ID[bossId]?.level).toBe(bossLevel);
      for (const seed of [1, 2, 777, 123456]) {
        const gen = worldGenerateDungeon(dungeonId, seed);
        expect(gen.floors).toHaveLength(3);
        for (const floor of gen.floors) expect(floor).toHaveLength(4);
        const rooms = gen.floors.flat();
        expect(rooms.filter((room) => room.kind === 'boss')).toHaveLength(1);
        const last = gen.floors[2][3];
        expect(last).toEqual({ kind: 'boss', enemyId: bossId, enemyLevel: bossLevel });
        expect(last.enemyLevel).toBe(WORLD21_ENEMY_BY_ID[bossId].level);
        // Босс не встречается раньше последней комнаты третьего этажа.
        for (const room of rooms.slice(0, -1)) expect(room.kind).not.toBe('boss');
      }
    }
  });

  it('обычные комнаты: противник из пула по кругу, уровень base±spread с отсечением 1..30, не-боевые без противника', () => {
    for (const def of WORLD21_DUNGEONS) {
      const base = def.floorBaseLevels!;
      const spread = def.levelSpread ?? 2;
      for (let seed = 1; seed <= 120; seed++) {
        const gen = worldGenerateDungeon(def.id, seed);
        let combatCounter = 0;
        for (let floor = 0; floor < 3; floor++) {
          for (let roomIndex = 0; roomIndex < 4; roomIndex++) {
            if (floor === 2 && roomIndex === 3) continue;
            const room = gen.floors[floor][roomIndex];
            if (room.kind === 'combat') {
              expect(room.enemyId, `${def.id}/${seed}:f${floor}r${roomIndex}`).toBe(
                def.enemyPool[(floor + combatCounter) % def.enemyPool.length],
              );
              combatCounter += 1;
              const enemy = WORLD21_ENEMY_BY_ID[room.enemyId!];
              expect(enemy, room.enemyId).toBeTruthy();
              expect(enemy.boss).toBeFalsy();
              expect(typeof room.enemyLevel).toBe('number');
              expect(room.enemyLevel!).toBeGreaterThanOrEqual(Math.max(1, base[floor] - spread));
              expect(room.enemyLevel!).toBeLessThanOrEqual(Math.min(30, base[floor] + spread));
              expect(Number.isInteger(room.enemyLevel)).toBe(true);
            } else {
              expect(room.enemyId).toBeUndefined();
              expect(room.enemyLevel).toBeUndefined();
              expect(Object.keys(room)).toEqual(['kind']);
            }
          }
        }
      }
    }
  });

  it('детерминизм: повторная генерация и worldCurrentRoom совпадают; разные seed дают разные расклады и уровни', () => {
    for (const def of WORLD21_DUNGEONS) {
      const first = worldGenerateDungeon(def.id, 123456);
      expect(worldGenerateDungeon(def.id, 123456)).toEqual(first);
      const entered = worldEnterDungeon(baseState(def.locationId), def.id, 123456);
      expect(worldCurrentRoom(entered)).toEqual(first.floors[0][0]);
      expect(worldCurrentRoom(entered)).toEqual(worldCurrentRoom(entered));
      // После отметки и перехода текущая комната — та же, что в детерминированной генерации.
      const advanced = worldAdvanceRoom(worldMarkRoomResolved(entered));
      expect(advanced.ok).toBe(true);
      expect(worldCurrentRoom(advanced.state)).toEqual(first.floors[0][1]);

      const layouts = new Set<string>();
      const combatLevels = new Set<string>();
      for (let seed = 1; seed <= 30; seed++) {
        const rooms = worldGenerateDungeon(def.id, seed).floors.flat();
        layouts.add(rooms.map((r) => `${r.kind}:${r.enemyId ?? ''}:${r.enemyLevel ?? ''}`).join('|'));
        combatLevels.add(
          rooms
            .filter((r) => r.kind === 'combat')
            .map((r) => r.enemyLevel)
            .join(','),
        );
      }
      expect(layouts.size, `${def.id}: расклад`).toBeGreaterThan(5);
      expect(combatLevels.size, `${def.id}: уровни`).toBeGreaterThan(1);
    }
  });

  it('распределение комнат 50/20/15/15 на 4000 seed по каждому подземелью (допуск ±3 п.п.), босс — ровно один', () => {
    const seeds = 4000;
    const expected = { combat: 0.5, chest: 0.2, hazard: 0.15, rest: 0.15 };
    for (const def of WORLD21_DUNGEONS) {
      const counts = { combat: 0, chest: 0, hazard: 0, rest: 0, boss: 0 };
      for (let seed = 1; seed <= seeds; seed++) {
        for (const room of worldGenerateDungeon(def.id, seed).floors.flat()) counts[room.kind] += 1;
      }
      expect(counts.boss).toBe(seeds);
      const nonBoss = counts.combat + counts.chest + counts.hazard + counts.rest;
      expect(nonBoss).toBe(seeds * 11);
      for (const kind of ['combat', 'chest', 'hazard', 'rest'] as const) {
        expect(Math.abs(counts[kind] / nonBoss - expected[kind]), `${def.id}: ${kind}`).toBeLessThanOrEqual(0.03);
      }
    }
  });

  it('виды комнат совпадают со старым generateDungeon; у Бункера совпадают и противники', () => {
    const sharedIds = WORLD21_DUNGEONS.map((d) => d.id)
      .filter((id) => LEGACY_DUNGEON_BY_ID[id])
      .sort();
    expect(sharedIds).toEqual(['dungeon_abyss', 'dungeon_bunker', 'dungeon_factory', 'dungeon_salt_mines']);
    for (const id of sharedIds) {
      for (let seed = 1; seed <= 60; seed++) {
        const oldRooms = generateLegacyDungeon(id, seed).floors.flat();
        const newRooms = worldGenerateDungeon(id, seed).floors.flat();
        expect(newRooms.map((r) => r.kind), `${id}/${seed}`).toEqual(oldRooms.map((r) => r.kind));
        if (id === 'dungeon_bunker') {
          expect(newRooms.map((r) => r.enemyId), `${id}/${seed}`).toEqual(oldRooms.map((r) => r.enemyId));
        }
      }
    }
  });
});

describe('вход, выход и активный поход', () => {
  it('вход только из локации входа: для всех 5 подземелий любая чужая локация — ошибка', () => {
    for (const def of WORLD21_DUNGEONS) {
      for (const loc of WORLD21_LOCATIONS) {
        if (loc.id === def.locationId) continue;
        expect(
          () => worldEnterDungeon(baseState(loc.id), def.id, 1),
          `${def.id} из ${loc.id}`,
        ).toThrow(/только из локации/);
      }
      const ok = worldEnterDungeon(baseState(def.locationId), def.id, 1);
      expect(ok.dungeon?.dungeonId).toBe(def.id);
      expect(ok.locationId).toBe(def.locationId);
    }
    // Пепелище открывается со Свалки, а не из Убежища.
    expect(() => worldEnterDungeon(baseState('loc_shelter12'), 'dungeon_ashfield', 1)).toThrow(/Свалк/);
  });

  it('вход создаёт DungeonState v4 на floor 0 room 0, сохраняет seed (включая 0) и не мутирует state', () => {
    const state = baseState('loc_dump');
    const entered = worldEnterDungeon(state, 'dungeon_ashfield', 4242);
    expect(entered.dungeon).toEqual({
      dungeonId: 'dungeon_ashfield',
      seed: 4242,
      floor: 0,
      roomIndex: 0,
      resolved: [],
      rules: 'v4',
    });
    expect(state.dungeon).toBeNull();
    expect(entered.locationId).toBe('loc_dump');
    expect(entered.world).toBe(state.world);
    expect(entered.character).toBe(state.character);
    expect(worldCurrentRoom(entered)).toEqual(worldGenerateDungeon('dungeon_ashfield', 4242).floors[0][0]);

    expect(worldEnterDungeon(state, 'dungeon_ashfield', 0).dungeon?.seed).toBe(0);
    // seed по умолчанию — неотрицательное целое число (из now/случайности, как в старом enterDungeon).
    const auto = worldEnterDungeon(state, 'dungeon_ashfield');
    expect(Number.isInteger(auto.dungeon?.seed)).toBe(true);
    expect(auto.dungeon!.seed).toBeGreaterThanOrEqual(0);
    expect(auto.dungeon?.rules).toBe('v4');
  });

  it('активный поход не перезаписывается; выход снимает поход и идемпотентен', () => {
    const def = WORLD21_DUNGEON_BY_ID['dungeon_bunker'];
    const entered = worldEnterDungeon(baseState(def.locationId), def.id, 4242);
    const again = worldEnterDungeon(entered, def.id, 1);
    expect(again).toBe(entered);
    expect(again.dungeon?.seed).toBe(4242);
    const marked = worldMarkRoomResolved(entered);
    expect(worldEnterDungeon(marked, def.id, 2)).toBe(marked);

    const exited = worldExitDungeon(entered);
    expect(exited.dungeon).toBeNull();
    expect(exited.locationId).toBe(entered.locationId);
    expect(exited.world).toBe(entered.world);
    expect(entered.dungeon?.dungeonId).toBe(def.id);
    expect(worldCurrentDungeon(exited)).toBeUndefined();
    expect(worldCurrentRoom(exited)).toBeNull();
    expect(worldIsRoomResolved(exited, 0, 0)).toBe(false);
    expect(worldExitDungeon(exited)).toBe(exited);
    const plain = baseState('loc_dump');
    expect(worldExitDungeon(plain)).toBe(plain);
  });

  it('неизвестное подземелье, старая версия сохранения и состояние без мира отклоняются', () => {
    const base = baseState('loc_dump');
    expect(() => worldEnterDungeon(base, 'dungeon_nope', 1)).toThrow(/Неизвестное подземелье/);
    expect(() => worldGenerateDungeon('dungeon_nope', 1)).toThrow(/Неизвестное подземелье/);
    const v3 = { ...base, version: 3 };
    expect(() => worldEnterDungeon(v3, 'dungeon_ashfield', 1)).toThrow(/только в новом мире/);
    expect(() => worldEnterDungeon(v3, 'dungeon_ashfield', 1)).toThrow(/4/);
    expect(v3.dungeon).toBeNull();
    const noWorld = { ...base, world: undefined };
    expect(() => worldEnterDungeon(noWorld, 'dungeon_ashfield', 1)).toThrow(/нет данных мира/);
    // Старый dungeon.ts для неизвестного id тоже бросает «Неизвестное подземелье» — тексты согласованы.
    expect(LEGACY_DUNGEON_BY_ID['dungeon_nope']).toBeUndefined();
  });

  it('worldCurrentDungeon/CurrentRoom: данные похода, null/undefined вне похода, для неизвестного id и вне сетки', () => {
    const base = baseState('loc_dump');
    expect(worldCurrentDungeon(base)).toBeUndefined();
    expect(worldCurrentRoom(base)).toBeNull();
    const entered = worldEnterDungeon(base, 'dungeon_ashfield', 99);
    expect(worldCurrentDungeon(entered)).toBe(WORLD21_DUNGEON_BY_ID['dungeon_ashfield']);
    expect(worldCurrentRoom(entered)).toEqual(worldGenerateDungeon('dungeon_ashfield', 99).floors[0][0]);

    const unknown = { ...entered, dungeon: { ...entered.dungeon!, dungeonId: 'dungeon_nope' } };
    expect(worldCurrentDungeon(unknown)).toBeUndefined();
    expect(worldCurrentRoom(unknown)).toBeNull();
    expect(worldIsRoomResolved(unknown, 0, 0)).toBe(false);
    expect(worldAdvanceRoom(unknown)).toMatchObject({ ok: false, completed: false, error: 'Неизвестное подземелье' });

    expect(worldCurrentRoom({ ...entered, dungeon: { ...entered.dungeon!, floor: 3 } })).toBeNull();
    expect(worldCurrentRoom({ ...entered, dungeon: { ...entered.dungeon!, roomIndex: 4 } })).toBeNull();
  });
});

describe('старый поход (legacy) не обслуживается v4-функциями', () => {
  it('поход без поля rules (как после старого enterDungeon): чтение пустое, действия отклоняются без изменений', () => {
    const legacy = legacyEnterDungeon(baseState('loc_old_city_ruins'), 'dungeon_bunker', 4242);
    expect(legacy.dungeon).toBeTruthy();
    expect(legacy.dungeon?.rules).toBeUndefined();
    const snapshot = JSON.stringify(legacy);

    expect(worldCurrentDungeon(legacy)).toBeUndefined();
    expect(worldCurrentRoom(legacy)).toBeNull();
    expect(worldIsRoomResolved(legacy, 0, 0)).toBe(false);
    expect(worldMarkRoomResolved(legacy)).toBe(legacy);
    for (const fail of [
      worldResolveChest(legacy, fakeRng()),
      worldResolveHazard(legacy, fakeRng()),
      worldResolveRest(legacy),
    ]) {
      expect(fail.ok).toBe(false);
      expect(fail.state).toBe(legacy);
      expect(fail.error).toMatch(/старым правилам/);
    }
    const adv = worldAdvanceRoom(legacy);
    expect(adv).toMatchObject({ ok: false, completed: false });
    expect(adv.state).toBe(legacy);
    expect(adv.error).toMatch(/старым правилам/);
    expect(() => createWorldDungeonBattle(legacy, 1)).toThrow(/старым правилам/);
    // Выход и повторный вход v4 старый поход не трогают.
    expect(worldExitDungeon(legacy)).toBe(legacy);
    expect(worldEnterDungeon(legacy, 'dungeon_ashfield', 1)).toBe(legacy);
    expect(JSON.stringify(legacy)).toBe(snapshot);

    // Старые функции по-прежнему видят и обслуживают этот поход.
    expect(legacyCurrentRoom(legacy)).toBeTruthy();
    expect(legacyExitDungeon(legacy).dungeon).toBeNull();
    expect(legacy.dungeon).toBeTruthy();
  });

  it('поход с rules: "v3" после переноса: v4-функции его не читают, не меняют и не перезаписывают', () => {
    const entered = enter('dungeon_bunker', 4242);
    const legacy = { ...entered, dungeon: { ...entered.dungeon!, rules: 'v3' as const } };
    const snapshot = JSON.stringify(legacy);

    expect(worldCurrentDungeon(legacy)).toBeUndefined();
    expect(worldCurrentRoom(legacy)).toBeNull();
    expect(worldIsRoomResolved(legacy, 0, 0)).toBe(false);
    expect(worldMarkRoomResolved(legacy)).toBe(legacy);
    for (const fail of [
      worldResolveChest(legacy, fakeRng()),
      worldResolveHazard(legacy, fakeRng()),
      worldResolveRest(legacy),
    ]) {
      expect(fail.ok).toBe(false);
      expect(fail.state).toBe(legacy);
      expect(fail.error).toMatch(/старым правилам/);
    }
    const adv = worldAdvanceRoom(legacy);
    expect(adv).toMatchObject({ ok: false, completed: false });
    expect(adv.state).toBe(legacy);
    expect(adv.error).toMatch(/старым правилам/);
    expect(() => createWorldDungeonBattle(legacy, 1)).toThrow(/старым правилам/);
    // Активный старый поход не даёт начать новый v4-поход поверх него.
    expect(worldExitDungeon(legacy)).toBe(legacy);
    expect(worldEnterDungeon(legacy, 'dungeon_ashfield', 1)).toBe(legacy);
    expect(JSON.stringify(legacy)).toBe(snapshot);
  });
});

describe('отметка комнаты и переходы', () => {
  it('worldRoomKey, worldMarkRoomResolved идемпотентна, worldIsRoomResolved проверяет ключ', () => {
    expect(worldRoomKey(0, 0)).toBe('f0r0');
    expect(worldRoomKey(2, 3)).toBe('f2r3');
    const plain = baseState('loc_dump');
    expect(worldMarkRoomResolved(plain)).toBe(plain);
    const entered = worldEnterDungeon(plain, 'dungeon_ashfield', 5);
    expect(entered.dungeon?.resolved).toEqual([]);
    expect(worldIsRoomResolved(entered, 0, 0)).toBe(false);
    const marked = worldMarkRoomResolved(entered);
    expect(marked).not.toBe(entered);
    expect(marked.dungeon?.resolved).toEqual(['f0r0']);
    expect(entered.dungeon?.resolved).toEqual([]);
    expect(worldIsRoomResolved(marked, 0, 0)).toBe(true);
    expect(worldIsRoomResolved(marked, 0, 1)).toBe(false);
    expect(worldMarkRoomResolved(marked)).toBe(marked);
    expect(worldMarkRoomResolved(marked).dungeon?.resolved).toEqual(['f0r0']);
    expect(worldIsRoomResolved(plain, 0, 0)).toBe(false);
  });

  it('worldAdvanceRoom: без resolved — ошибка; 0→1→2, смена этажа, финал завершает поход; resolved копится', () => {
    let state = enter('dungeon_ashfield', 777);
    const visited: string[] = [];
    let completed = false;
    for (let floor = 0; floor < 3; floor++) {
      for (let roomIndex = 0; roomIndex < 4; roomIndex++) {
        expect(state.dungeon).toMatchObject({ floor, roomIndex });
        const early = worldAdvanceRoom(state);
        expect(early.ok).toBe(false);
        expect(early.completed).toBe(false);
        expect(early.error).toBe('Сначала завершите комнату');
        expect(early.state).toBe(state);

        state = worldMarkRoomResolved(state);
        expect(worldIsRoomResolved(state, floor, roomIndex)).toBe(true);
        visited.push(worldRoomKey(floor, roomIndex));

        const adv = worldAdvanceRoom(state);
        expect(adv.ok).toBe(true);
        const isFinal = floor === 2 && roomIndex === 3;
        if (isFinal) {
          expect(adv.completed).toBe(true);
          expect(adv.state.dungeon).toBeNull();
          completed = true;
        } else {
          expect(adv.completed).toBe(false);
          expect(adv.state.dungeon).not.toBeNull();
          const expectedNext =
            roomIndex === 3 ? { floor: floor + 1, roomIndex: 0 } : { floor, roomIndex: roomIndex + 1 };
          expect(adv.state.dungeon).toMatchObject(expectedNext);
          // Переход сохраняет поход, накопленные отметки и остальные данные героя.
          expect(adv.state.dungeon?.dungeonId).toBe('dungeon_ashfield');
          expect(adv.state.dungeon?.seed).toBe(777);
          expect(adv.state.dungeon?.resolved).toEqual(visited);
          expect(adv.state.character).toBe(state.character);
          expect(adv.state.locationId).toBe('loc_dump');
          expect(state.dungeon).toMatchObject({ floor, roomIndex });
        }
        state = adv.state;
      }
    }
    expect(completed).toBe(true);
    expect(visited).toHaveLength(12);
    expect(visited[3]).toBe('f0r3');
    expect(visited[4]).toBe('f1r0');
    expect(state.dungeon).toBeNull();
    // Без похода переход невозможен.
    const plain = baseState('loc_dump');
    expect(worldAdvanceRoom(plain)).toMatchObject({ ok: false, completed: false, error: 'Вы не в подземелье' });
    expect(worldAdvanceRoom(plain).state).toBe(plain);
  });
});

describe('сохранение похода', () => {
  it('состояние похода переживает сериализацию: dungeon.rules и resolved сохраняются, комнаты те же', () => {
    const seed = seedWithFirstRoom('chest');
    const entered = enter('dungeon_bunker', seed);
    const res = worldResolveChest(entered, fakeRng({ chance: () => true }));
    const roundtrip = JSON.parse(JSON.stringify(res.state)) as GameState;
    expect(roundtrip.dungeon).toEqual(res.state.dungeon);
    expect(roundtrip.dungeon?.rules).toBe('v4');
    expect(roundtrip.dungeon?.seed).toBe(seed);
    expect(roundtrip.pendingRewards).toEqual(res.state.pendingRewards);
    expect(roundtrip.inventory).toEqual(res.state.inventory);
    expect(worldCurrentRoom(roundtrip)).toEqual(worldCurrentRoom(res.state));
    expect(worldIsRoomResolved(roundtrip, 0, 0)).toBe(true);
    expect(worldCurrentDungeon(roundtrip)?.id).toBe('dungeon_bunker');
    // Продолжение похода после загрузки: комната отмечена, переход работает.
    const adv = worldAdvanceRoom(roundtrip);
    expect(adv.ok).toBe(true);
    expect(worldCurrentRoom(adv.state)).toEqual(worldGenerateDungeon('dungeon_bunker', seed).floors[0][1]);
  });
});

describe('комнаты: сундук, ловушка, привал', () => {
  it('сундук: золото в границах BALANCE.dungeon, предмет через награды, resolved, повтор и не та комната запрещены', () => {
    const seed = seedWithFirstRoom('chest');
    const entered = enter('dungeon_bunker', seed);
    const itemName = WORLD21_ITEM_BY_ID['p_small_stim'].name;

    const res = worldResolveChest(entered, fakeRng({ chance: () => true }));
    expect(res.ok).toBe(true);
    expect(res.gold).toBe(BALANCE.dungeon.chestGoldMin);
    expect(res.state.gold).toBe(entered.gold + res.gold!);
    expect(res.itemName).toBe(itemName);
    expect(res.itemPending).toBe(false);
    expect(res.state.inventory).toHaveLength(entered.inventory.length + 1);
    expect(res.state.inventory.at(-1)).toMatchObject({ id: 'p_small_stim', uid: 'item_0' });
    expect(res.state.pendingRewards ?? []).toHaveLength(0);
    expect(res.state.world?.rewardSerial).toBe(entered.world!.rewardSerial + 1);
    expect(res.state.dungeon?.resolved).toEqual(['f0r0']);
    expect(worldIsRoomResolved(res.state, 0, 0)).toBe(true);
    expect(entered.dungeon?.resolved).toEqual([]);
    expect(entered.inventory).toHaveLength(res.state.inventory.length - 1);

    // Настоящий ГСЧ тоже укладывается в границы конфига (10–30 крышек, шанс 0.3).
    for (let rngSeed = 1; rngSeed <= 20; rngSeed++) {
      const real = worldResolveChest(entered, createRng(rngSeed));
      expect(real.ok).toBe(true);
      expect(real.gold).toBeGreaterThanOrEqual(BALANCE.dungeon.chestGoldMin);
      expect(real.gold).toBeLessThanOrEqual(BALANCE.dungeon.chestGoldMax);
      expect(real.state.gold).toBe(entered.gold + real.gold!);
    }
    // Без выпадения предмета сумка не меняется, золото и отметка — есть.
    const noItem = worldResolveChest(entered, fakeRng({ chance: () => false }));
    expect(noItem.ok).toBe(true);
    expect(noItem.itemName).toBeUndefined();
    expect(noItem.itemPending).toBeUndefined();
    expect(noItem.state.inventory).toBe(entered.inventory);
    expect(noItem.state.dungeon?.resolved).toEqual(['f0r0']);

    // Повторное открытие запрещено и ничего не меняет.
    const again = worldResolveChest(res.state, fakeRng());
    expect(again.ok).toBe(false);
    expect(again.error).toMatch(/уже открыт/);
    expect(again.state).toBe(res.state);

    // В боевой комнате нет ни сундука, ни ловушки, ни привала.
    const combat = enter('dungeon_bunker', seedWithFirstRoom('combat'));
    for (const fail of [
      worldResolveChest(combat, fakeRng()),
      worldResolveHazard(combat, fakeRng({ chance: () => false })),
      worldResolveRest(combat),
    ]) {
      expect(fail.ok).toBe(false);
      expect(fail.state).toBe(combat);
    }
    // Без активного похода все комнатные действия отклоняются и не меняют состояние.
    const plain = baseState('loc_dump');
    for (const fail of [
      worldResolveChest(plain, fakeRng()),
      worldResolveHazard(plain, fakeRng()),
      worldResolveRest(plain),
    ]) {
      expect(fail.ok).toBe(false);
      expect(fail.error).toBe('Вы не в подземелье');
      expect(fail.state).toBe(plain);
    }
  });

  it('полная сумка: предмет сундука не теряется — pendingRewards, itemName и itemPending; золото начислено', () => {
    const seed = seedWithFirstRoom('chest');
    const entered = enter('dungeon_bunker', seed);
    const maxSlots = BALANCE.inventory.maxSlots;
    expect(maxSlots).toBe(24);
    // 24 разных предмета, среди которых нет награды сундука (иначе проверка «не выдано в сумку» бессмысленна).
    const fullInventory = WORLD21_ITEMS.filter((item) => item.id !== 'p_small_stim')
      .slice(0, maxSlots)
      .map((item, index) => ({ ...item, uid: `filler_${index}` }));
    const full = { ...entered, inventory: fullInventory };
    expect(full.inventory).toHaveLength(24);

    const res = worldResolveChest(full, fakeRng({ int: () => 50, chance: () => true }));
    expect(res.ok).toBe(true);
    expect(res.gold).toBe(50); // подменённый ГСЧ вернул 50, хотя конфиг 10–30
    expect(res.state.gold).toBe(full.gold + 50);
    expect(res.itemName).toBe(WORLD21_ITEM_BY_ID['p_small_stim'].name);
    expect(res.itemPending).toBe(true);
    expect(res.state.inventory).toHaveLength(maxSlots);
    expect(res.state.inventory.some((item) => item.id === 'p_small_stim')).toBe(false);
    expect(res.state.pendingRewards).toHaveLength(1);
    expect(res.state.pendingRewards![0]).toMatchObject({
      itemId: 'p_small_stim',
      source: 'dungeon_chest',
      uid: 'item_0',
    });
    expect(res.state.world?.rewardSerial).toBe(full.world!.rewardSerial + 1);
    expect(res.state.dungeon?.resolved).toEqual(['f0r0']);
    // Входные данные не мутированы.
    expect(full.inventory).toHaveLength(maxSlots);
    expect(full.pendingRewards ?? []).toHaveLength(0);
    expect(full.dungeon?.resolved).toEqual([]);

    // После освобождения места отложенный предмет выдаётся с тем же UID (связка с модулем наград).
    const freed = { ...res.state, inventory: res.state.inventory.slice(0, maxSlots - 1) };
    const flushed = worldFlushPendingRewards(freed);
    expect(flushed.granted).toHaveLength(1);
    expect(flushed.granted[0]).toMatchObject({ itemId: 'p_small_stim', uid: 'item_0' });
    expect(flushed.state.inventory.at(-1)).toMatchObject({ id: 'p_small_stim', uid: 'item_0' });
    expect(flushed.state.pendingRewards).toHaveLength(0);
  });

  it('ловушка: шанс уклонения от ловкости, урон от maxHp, не ниже 1 HP; уклонение без урона; повтор запрещён', () => {
    const seed = seedWithFirstRoom('hazard');
    const entered = enter('dungeon_bunker', seed);
    const derived = recalcDerived(entered.character, entered.equipment);
    const stats = effectiveStats(entered.character, entered.equipment);
    const expectedChance = Math.min(0.95, BALANCE.dungeon.hazardDodgeBase + stats.dexterity * BALANCE.dungeon.hazardDodgePerDex);

    let seenChance = -1;
    const hit = worldResolveHazard(
      entered,
      fakeRng({
        chance: (p) => {
          seenChance = p;
          return false;
        },
      }),
    );
    expect(seenChance).toBeCloseTo(expectedChance, 10);
    expect(hit.ok).toBe(true);
    expect(hit.dodged).toBe(false);
    const expectedDamage = Math.round(derived.maxHp * BALANCE.dungeon.hazardDamagePercent);
    expect(hit.damage).toBe(expectedDamage);
    expect(expectedDamage).toBeGreaterThan(0);
    expect(hit.state.character.hp).toBe(Math.max(1, entered.character.hp - expectedDamage));
    expect(hit.state.character.spirit).toBe(entered.character.spirit);
    expect(hit.state.dungeon?.resolved).toEqual(['f0r0']);
    expect(entered.character.hp).toBe(derived.maxHp);
    expect(entered.dungeon?.resolved).toEqual([]);

    const dodged = worldResolveHazard(entered, fakeRng({ chance: () => true }));
    expect(dodged.ok).toBe(true);
    expect(dodged.dodged).toBe(true);
    expect(dodged.damage).toBe(0);
    expect(dodged.state.character.hp).toBe(entered.character.hp);
    expect(dodged.state.dungeon?.resolved).toEqual(['f0r0']);

    // Урон не опускает HP ниже 1.
    const low = { ...entered, character: { ...entered.character, hp: 1 } };
    const lowHit = worldResolveHazard(low, fakeRng({ chance: () => false }));
    expect(lowHit.ok).toBe(true);
    expect(lowHit.damage).toBe(expectedDamage);
    expect(lowHit.state.character.hp).toBe(1);

    // Повторное срабатывание запрещено.
    const again = worldResolveHazard(hit.state, fakeRng({ chance: () => false }));
    expect(again.ok).toBe(false);
    expect(again.error).toMatch(/уже пройдена/);
    expect(again.state).toBe(hit.state);

    // Ловушка не срабатывает в комнате другого типа (сундук/привал проверяются ниже).
    const restSeed = seedWithFirstRoom('rest');
    const inRest = enter('dungeon_bunker', restSeed);
    expect(worldResolveHazard(inRest, fakeRng()).ok).toBe(false);
    expect(worldResolveRest(inRest).ok).toBe(true);
  });

  it('привал: лечит долю HP и духа, не выше максимумов; healedHp/healedSpirit; resolved и повтор запрещены', () => {
    const seed = seedWithFirstRoom('rest');
    const entered = enter('dungeon_bunker', seed);
    const derived = recalcDerived(entered.character, entered.equipment);
    const low = { ...entered, character: { ...entered.character, hp: 1, spirit: 0, hpUpdatedAt: 0 } };
    const res = worldResolveRest(low);
    expect(res.ok).toBe(true);
    const expectedHp = Math.min(derived.maxHp, 1 + Math.round(derived.maxHp * BALANCE.dungeon.restHpPercent));
    const expectedSpirit = Math.min(
      derived.maxSpirit,
      Math.round(derived.maxSpirit * BALANCE.dungeon.restSpiritPercent),
    );
    expect(res.state.character.hp).toBe(expectedHp);
    expect(res.state.character.spirit).toBe(expectedSpirit);
    expect(res.healedHp).toBe(expectedHp - 1);
    expect(res.healedSpirit).toBe(expectedSpirit);
    expect(res.healedHp).toBeGreaterThan(0);
    expect(res.healedSpirit).toBeGreaterThan(0);
    expect(res.state.character.hpUpdatedAt).toBeGreaterThan(0);
    expect(res.state.dungeon?.resolved).toEqual(['f0r0']);
    expect(low.character.hp).toBe(1);
    expect(low.character.spirit).toBe(0);

    // На максимуме лечения не больше максимума и healed = 0.
    const full = {
      ...entered,
      character: { ...entered.character, hp: derived.maxHp, spirit: derived.maxSpirit },
    };
    const capped = worldResolveRest(full);
    expect(capped.ok).toBe(true);
    expect(capped.state.character.hp).toBe(derived.maxHp);
    expect(capped.state.character.spirit).toBe(derived.maxSpirit);
    expect(capped.healedHp).toBe(0);
    expect(capped.healedSpirit).toBe(0);

    const again = worldResolveRest(res.state);
    expect(again.ok).toBe(false);
    expect(again.error).toMatch(/уже отдохнули/);
    expect(again.state).toBe(res.state);

    const chestSeed = seedWithFirstRoom('chest');
    const inChest = enter('dungeon_bunker', chestSeed);
    expect(worldResolveRest(inChest).ok).toBe(false);
    expect(worldResolveRest(inChest).state).toBe(inChest);
  });
});

describe('бой из комнаты подземелья', () => {
  it('обычная комната Бункера: масштабированный враг 1-го этажа, HP/урон по формуле, старый дроп сохранён, rules v4', () => {
    const seed = seedWithFirstRoom('combat', 'dungeon_bunker');
    const entered = enter('dungeon_bunker', seed);
    const room = worldCurrentRoom(entered)!;
    expect(room.kind).toBe('combat');
    expect(room.enemyId).toBe('en_rad_rat'); // первый бой пула Бункера
    expect(room.enemyLevel).toBeGreaterThanOrEqual(5);
    expect(room.enemyLevel).toBeLessThanOrEqual(9);
    const level = room.enemyLevel!;
    const scaled = scaleWorldEnemy('en_rad_rat', level);
    const snapshot = JSON.stringify(entered);

    const battle = createWorldDungeonBattle(entered, 123);
    expect(battle.enemyId).toBe('en_rad_rat');
    expect(battle.enemy.level).toBe(level);
    // Крыса: task-28 — HP (38 + 5×(M−2))×2; уровень комнаты — фактический M.
    expect(battle.enemy.maxHp).toBe(scaled.maxHp);
    expect(battle.enemy.maxHp).toBe(scaled.maxHp);
    expect([battle.enemy.minDamage, battle.enemy.maxDamage]).toEqual([scaled.minDamage, scaled.maxDamage]);
    expect(battle.enemy.armor).toEqual(scaled.armor);
    expect(battle.player.hp).toBe(entered.character.hp);
    expect(battle.rewards).toEqual({
      exp: 40 + 5 * level,
      gold: 10 + 2 * level,
      itemId: 'p_small_stim',
    });
    expect(battle.rewards).toEqual(scaled.rewards);
    expect(battle.rules).toBe('v4');
    expect(battle.boss).toBeUndefined();
    expect(battle.enemyId).toBe(room.enemyId);
    expect(battle.status).toBe('ongoing');
    // Бой не меняет state и не начисляет награды.
    expect(JSON.stringify(entered)).toBe(snapshot);
    expect(entered.dungeon?.resolved).toEqual([]);
    expect(entered.battle ?? null).toBeNull();
  });

  it('новый обычный вид без дропа: en_scavenger в Соляных шахтах, награды 40+5L/10+2L без itemId', () => {
    const seed = seedWithFirstRoom('combat', 'dungeon_salt_mines');
    const entered = enter('dungeon_salt_mines', seed);
    const room = worldCurrentRoom(entered)!;
    expect(room.enemyId).toBe('en_scavenger'); // первый бой пула шахт
    const level = room.enemyLevel!;
    expect(level).toBeGreaterThanOrEqual(12);
    expect(level).toBeLessThanOrEqual(16);
    const battle = createWorldDungeonBattle(entered, 7);
    expect(battle.enemyId).toBe('en_scavenger');
    expect(battle.enemy.level).toBe(level);
    // Падальщик: task-28 — HP (100 + 5×(M−14))×2.
    expect(battle.enemy.maxHp).toBe(scaleWorldEnemy('en_scavenger', level).maxHp);
    expect(battle.enemy.maxHp).toBe(scaleWorldEnemy('en_scavenger', level).maxHp);
    expect([battle.enemy.minDamage, battle.enemy.maxDamage]).toEqual(
      [scaleWorldEnemy('en_scavenger', level).minDamage, scaleWorldEnemy('en_scavenger', level).maxDamage],
    );
    expect(battle.rewards).toEqual({ exp: 40 + 5 * level, gold: 10 + 2 * level });
    expect(battle.rewards.itemId).toBeUndefined();
    expect(WORLD21_ENEMY_BY_ID['en_scavenger'].rewards.itemId).toBeUndefined();
    expect(battle.rules).toBe('v4');
    expect(battle.boss).toBeUndefined();
  });

  it('босс: фиксированный уровень, фаза 2, награды 280/66, 360/90, 540/144, 680/186, 760/210; itemId — трофей', () => {
    const expected: [string, string, number, number, number][] = [
      ['dungeon_ashfield', 'en_ash_keeper', 6, 280, 66],
      ['dungeon_bunker', 'en_boss_psionic', 10, 360, 90],
      ['dungeon_salt_mines', 'en_salt_baron', 19, 540, 144],
      ['dungeon_factory', 'en_smelter', 26, 680, 186],
      ['dungeon_abyss', 'en_helios_zero', 30, 760, 210],
    ];
    for (const [dungeonId, bossId, bossLevel, exp, gold] of expected) {
      const bossState = atBoss(dungeonId, 555);
      const room = worldCurrentRoom(bossState)!;
      expect(room).toMatchObject({ kind: 'boss', enemyId: bossId, enemyLevel: bossLevel });
      const snapshot = JSON.stringify(bossState);
      for (const seed of [1, 2, 77]) {
        const battle = createWorldDungeonBattle(bossState, seed);
        expect(battle.enemyId).toBe(bossId);
        expect(battle.enemy.level).toBe(bossLevel);
        expect(battle.enemy.maxHp).toBe(WORLD21_ENEMY_BY_ID[bossId].maxHp);
        // Вторая фаза: ≤50% HP и параметры из данных вида (у поздних боссов они усилены настройкой #21).
        expect(battle.boss).toEqual(WORLD21_ENEMY_BY_ID[bossId].boss);
        expect(battle.boss?.phaseAt).toBe(0.5);
        expect(battle.bossPhase).toBe(1);
        // Награды: 4×(40+5L) опыта и 3×(10+2L) крышек, трофей — из модуля наград.
        expect(battle.rewards.exp).toBe(exp);
        expect(battle.rewards.gold).toBe(gold);
        expect(battle.rewards.exp).toBe(worldBossRewards(bossLevel).exp);
        expect(battle.rewards.gold).toBe(worldBossRewards(bossLevel).gold);
        expect(battle.rewards.itemId).toBe(worldBossTrophyItem(bossId, seed));
        expect(battle.rewards.itemId).toBeTruthy();
        expect(battle.rules).toBe('v4');
        expect(JSON.stringify(bossState)).toBe(snapshot);
        expect(bossState.dungeon).toMatchObject({ floor: 2, roomIndex: 3 });
      }
    }
    // Владыка всегда отдаёт именной пулемёт, а не слот серии «Рассол».
    expect(worldSeriesForLevel(10)?.itemIds).not.toContain('w_psionic_mg');
    for (const seed of [0, 1, 2, 3, 99, 424242]) {
      expect(worldBossTrophyItem('en_boss_psionic', seed)).toBe('w_psionic_mg');
      const battle = createWorldDungeonBattle(atBoss('dungeon_bunker', 555), seed);
      expect(battle.rewards.itemId).toBe('w_psionic_mg');
    }
    // У Смотрителя золы — фиксированные HP вида (task-28: 228); у остальных боссов — тоже.
    expect(WORLD21_ENEMY_BY_ID['en_ash_keeper'].maxHp).toBe(228);
    expect(createWorldDungeonBattle(atBoss('dungeon_ashfield', 555), 9).enemy.maxHp).toBe(228);
  });

  it('трофей нового босса — слот серии его уровня, seed меняет слот; старые дропы не примешиваются', () => {
    const cases: [string, string, number][] = [
      ['dungeon_ashfield', 'en_ash_keeper', 6],
      ['dungeon_salt_mines', 'en_salt_baron', 19],
      ['dungeon_factory', 'en_smelter', 26],
      ['dungeon_abyss', 'en_helios_zero', 30],
    ];
    for (const [dungeonId, bossId, bossLevel] of cases) {
      const series = worldSeriesForLevel(bossLevel)!;
      expect(series, bossId).toBeTruthy();
      expect(series.itemIds).toHaveLength(6);
      // У новых боссов нет старого предметного дропа — только трофей серии.
      expect(WORLD21_ENEMY_BY_ID[bossId].rewards.itemId).toBeUndefined();
      const seen = new Set<string>();
      for (let seed = 1; seed <= 40; seed++) {
        const trophy = worldBossTrophyItem(bossId, seed)!;
        expect(series.itemIds, `${bossId}/${seed}`).toContain(trophy);
        expect(WORLD21_ITEM_BY_ID[trophy], trophy).toBeTruthy();
        seen.add(trophy);
        const battle = createWorldDungeonBattle(atBoss(dungeonId, 555), seed);
        expect(battle.rewards.itemId).toBe(trophy);
        expect(battle.rewards.itemId).not.toBe('w_psionic_mg');
        expect(battle.rewards.exp).toBe(worldBossRewards(bossLevel).exp);
        expect(battle.rewards.gold).toBe(worldBossRewards(bossLevel).gold);
      }
      // seed действительно выбирает разные слоты, а не один и тот же.
      expect(seen.size, bossId).toBeGreaterThan(1);
    }
    expect(worldSeriesForLevel(6)?.id).toBe('sborshchik');
    expect(worldBossTrophyItem('en_rad_rat', 1)).toBeUndefined();
    expect(worldBossTrophyItem('en_unknown', 1)).toBeUndefined();
  });

  it('бой недоступен в сундуке/ловушке/привале, без похода, в неизвестном подземелье и вне сетки комнат', () => {
    for (const kind of ['chest', 'hazard', 'rest'] as const) {
      const entered = enter('dungeon_bunker', seedWithFirstRoom(kind));
      expect(worldCurrentRoom(entered)?.kind).toBe(kind);
      expect(() => createWorldDungeonBattle(entered, 1)).toThrow(/нет боя/);
    }
    const plain = baseState('loc_dump');
    expect(() => createWorldDungeonBattle(plain, 1)).toThrow(/не в подземелье/);
    const entered = enter('dungeon_bunker', 1);
    const unknown = { ...entered, dungeon: { ...entered.dungeon!, dungeonId: 'dungeon_nope' } };
    expect(() => createWorldDungeonBattle(unknown, 1)).toThrow(/Неизвестное подземелье/);
    const outOfRange = { ...entered, dungeon: { ...entered.dungeon!, floor: 9 } };
    expect(() => createWorldDungeonBattle(outOfRange, 1)).toThrow(/не найдена/);
  });

  it('полный проход всех 5 подземелий: каждая комната закрывается своим действием, финал завершает поход', () => {
    for (const def of WORLD21_DUNGEONS) {
      let state = enter(def.id, 777);
      const gen = worldGenerateDungeon(def.id, 777);
      let roomsDone = 0;
      for (let floor = 0; floor < 3; floor++) {
        for (let roomIndex = 0; roomIndex < 4; roomIndex++) {
          const room = worldCurrentRoom(state)!;
          expect(room).toEqual(gen.floors[floor][roomIndex]);
          expect(state.dungeon).toMatchObject({ floor, roomIndex });
          expect(worldAdvanceRoom(state).ok).toBe(false); // до завершения комнаты идти нельзя

          let resolved: GameState;
          if (room.kind === 'combat' || room.kind === 'boss') {
            const battle = createWorldDungeonBattle(state, 1000 + roomsDone);
            expect(battle.enemyId).toBe(room.enemyId);
            expect(battle.enemy.level).toBe(room.enemyLevel);
            expect(battle.rewards.exp).toBeGreaterThan(0);
            resolved = worldMarkRoomResolved(state);
          } else if (room.kind === 'chest') {
            const res = worldResolveChest(state, createRng(1000 + roomsDone));
            expect(res.ok).toBe(true);
            resolved = res.state;
          } else if (room.kind === 'hazard') {
            const res = worldResolveHazard(state, fakeRng({ chance: () => true }));
            expect(res.ok).toBe(true);
            expect(res.dodged).toBe(true);
            resolved = res.state;
          } else {
            const res = worldResolveRest(state);
            expect(res.ok).toBe(true);
            resolved = res.state;
          }
          expect(worldIsRoomResolved(resolved, floor, roomIndex)).toBe(true);
          const adv = worldAdvanceRoom(resolved);
          expect(adv.ok).toBe(true);
          roomsDone += 1;
          if (floor === 2 && roomIndex === 3) {
            expect(adv.completed).toBe(true);
            expect(adv.state.dungeon).toBeNull();
          } else {
            expect(adv.completed).toBe(false);
            expect(adv.state.dungeon).not.toBeNull();
          }
          state = adv.state;
        }
      }
      expect(roomsDone).toBe(12);
      expect(state.dungeon).toBeNull();
      expect(state.locationId).toBe(def.locationId);
    }
  });
});
