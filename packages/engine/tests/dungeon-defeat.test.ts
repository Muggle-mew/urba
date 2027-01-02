// Решение автора (02.01.2027): поражение в подземелье оставляет героя в том же походе и комнате.
// Крышки не списываются, опыт — 10% от возможной победы, здоровье — 25% максимума, бой снят.
import { describe, expect, it } from 'vitest';
import { BALANCE } from '@urba/shared';
import type { GameState } from '@urba/shared';
import {
  applyDungeonDefeat,
  applyDungeonDefeatWithXp,
  applyFieldDefeatWithXp,
  createStageAInitialState,
  createWorldDungeonBattle,
  createWorldInitialState,
  enterDungeon,
  recalcDerived,
  worldAdvanceRoom,
  worldCurrentRoom,
  worldEnterDungeon,
  worldGenerateDungeon,
  worldMarkRoomResolved,
} from '@urba/engine';

const NOW = 50_000;

/** Герой у Свалки: вход в Пепелище доступен только из этой локации. */
function atDump(name = 'Страж', seed = 42): GameState {
  const base = createWorldInitialState(name, 0, 1000, seed);
  return {
    ...base,
    locationId: 'loc_dump',
    world: { ...base.world!, visited: [...base.world!.visited, 'loc_dump'] },
  };
}

/** Детерминированный seed, у которого первая комната подземелья — бой. */
function combatSeed(dungeonId = 'dungeon_ashfield'): number {
  for (let seed = 1; seed < 10_000; seed += 1) {
    if (worldGenerateDungeon(dungeonId, seed).floors[0]?.[0]?.kind === 'combat') return seed;
  }
  throw new Error('Не найден seed с боевой первой комнатой');
}

describe('поражение в подземелье (решение 02.01.2027)', () => {
  it('полевое поражение v4: герой остаётся в той же локации; без штрафа крышек, 10% опыта, 25% HP, поход снят', () => {
    const seed = combatSeed();
    const entered = worldEnterDungeon({ ...atDump(), gold: 123 }, 'dungeon_ashfield', seed, 2000);
    const state: GameState = {
      ...entered,
      gold: 123,
      travel: { fromId: 'loc_shelter12', toId: 'loc_dump', startedAt: 1000, endsAt: 2000 },
      character: { ...entered.character, hp: 0, exp: 0 },
    };
    const maxHp = recalcDerived(state.character, state.equipment).maxHp;
    const res = applyFieldDefeatWithXp(state, 45, NOW);
    expect(res.state.locationId).toBe('loc_dump');
    expect(res.state.dungeon).toBeNull();
    expect(res.state.travel).toBeNull();
    expect(res.state.gold).toBe(123);
    expect(res.state.character.hp).toBe(Math.max(1, Math.round(maxHp * BALANCE.defeat.reviveHpPercent)));
    expect(res.state.character.hpUpdatedAt).toBe(NOW);
    expect(res.state.character.exp).toBe(5);
    expect(res.rewards).toEqual({ exp: 5, gold: 0 });
    expect(res.state.world).toBe(entered.world);
  });

  it('сохраняет поход, комнату и того же врага; снимает бой и переход; HP 25%, крышки те же, опыт 10%', () => {
    const seed = combatSeed();
    const entered = worldEnterDungeon({ ...atDump(), gold: 77 }, 'dungeon_ashfield', seed, 2000);
    const room = worldCurrentRoom(entered);
    expect(room?.kind).toBe('combat');
    const first = createWorldDungeonBattle(entered, 111);
    const state: GameState = {
      ...entered,
      gold: 77,
      battle: first,
      battleSource: 'dungeon',
      travel: { fromId: 'loc_shelter12', toId: 'loc_dump', startedAt: 1000, endsAt: 2000 },
      character: { ...entered.character, hp: 0, exp: 0 },
    };
    const maxHp = recalcDerived(state.character, state.equipment).maxHp;

    const res = applyDungeonDefeatWithXp(state, 45, NOW);
    const after = res.state;
    expect(after.dungeon).toEqual(entered.dungeon);
    expect(after.dungeon).toEqual(state.dungeon);
    expect(after.locationId).toBe('loc_dump');
    expect(after.world).toBe(entered.world);
    expect(after.battle).toBeNull();
    expect(after.battleSource).toBe('location');
    expect(after.travel).toBeNull();
    expect(after.gold).toBe(77);
    expect(after.character.hp).toBe(Math.max(1, Math.round(maxHp * BALANCE.defeat.reviveHpPercent)));
    expect(after.character.hpUpdatedAt).toBe(NOW);
    expect(after.character.exp).toBe(5);
    expect(res.rewards).toEqual({ exp: 5, gold: 0 });
    expect(res.leveledUp).toEqual([]);

    // Комната не отмечена пройденной, враг и его уровень те же — бой можно повторить.
    expect(worldCurrentRoom(after)).toEqual(room);
    expect(after.dungeon!.resolved).not.toContain(`f${after.dungeon!.floor}r${after.dungeon!.roomIndex}`);
    const again = createWorldDungeonBattle(after, 222);
    expect(again.enemyId).toBe(first.enemyId);
    expect(again.enemy.name).toBe(first.enemy.name);
    expect(again.enemy.level).toBe(first.enemy.level);
    expect(again.enemy.maxHp).toBe(first.enemy.maxHp);
  });

  it('сохраняет уже пройденные комнаты и позицию на этаже', () => {
    const seed = combatSeed();
    let state = worldEnterDungeon(atDump(), 'dungeon_ashfield', seed, 2000);
    state = worldMarkRoomResolved(state);
    state = worldAdvanceRoom(state).state;
    expect(state.dungeon).toMatchObject({ floor: 0, roomIndex: 1, resolved: ['f0r0'] });
    const res = applyDungeonDefeatWithXp({ ...state, battleSource: 'dungeon', character: { ...state.character, hp: 0 } }, 40, NOW);
    expect(res.state.dungeon).toEqual(state.dungeon);
    expect(res.state.dungeon).toEqual({ ...state.dungeon, resolved: ['f0r0'] });
  });

  it('applyDungeonDefeat без опыта не меняет крышки и опыт и снимает бой', () => {
    const seed = combatSeed();
    const entered = worldEnterDungeon({ ...atDump(), gold: 91 }, 'dungeon_ashfield', seed, 2000);
    const state: GameState = {
      ...entered,
      battle: createWorldDungeonBattle(entered, 5),
      battleSource: 'dungeon',
      character: { ...entered.character, hp: 0, exp: 17 },
    };
    const res = applyDungeonDefeat(state, NOW);
    expect(res.dungeon).toEqual(entered.dungeon);
    expect(res.battle).toBeNull();
    expect(res.battleSource).toBe('location');
    expect(res.gold).toBe(91);
    expect(res.character.exp).toBe(17);
    expect(res.character.hpUpdatedAt).toBe(NOW);
  });

  it('новый уровень от опыта поражения не лечит и не меняет поход', () => {
    const seed = combatSeed();
    const entered = worldEnterDungeon(atDump(), 'dungeon_ashfield', seed, 2000);
    // v4: 178 + 10 = 188 → 2-й уровень с остатком 8 (порог 180).
    const state: GameState = {
      ...entered,
      battleSource: 'dungeon',
      character: { ...entered.character, level: 1, exp: 178, hp: 0 },
    };
    const oldMaxHp = recalcDerived(state.character, state.equipment).maxHp;
    const res = applyDungeonDefeatWithXp(state, 100, NOW);
    expect(res.leveledUp).toEqual([2]);
    expect(res.rewards.exp).toBe(10);
    expect(res.state.character.level).toBe(2);
    expect(res.state.character.exp).toBe(8);
    // Здоровье посчитано от прежнего максимума: новый уровень не лечит.
    expect(res.state.character.hp).toBe(Math.round(oldMaxHp * BALANCE.defeat.reviveHpPercent));
    expect(recalcDerived(res.state.character, res.state.equipment).maxHp).toBeGreaterThan(oldMaxHp);
    expect(res.state.dungeon).toEqual(entered.dungeon);
  });

  it('старый поход v3 тоже остаётся на месте, но опыт считается по старой шкале', () => {
    const legacy = enterDungeon(createStageAInitialState('Старый', 0, 1000), 'dungeon_bunker', 42, 2000);
    const state: GameState = {
      ...legacy,
      gold: 63,
      travel: { fromId: 'loc_shelter12', toId: 'loc_dump', startedAt: 1000, endsAt: 2000 },
      battleSource: 'dungeon',
      character: { ...legacy.character, hp: 0, exp: 0 },
    };
    const maxHp = recalcDerived(state.character, state.equipment).maxHp;
    const res = applyDungeonDefeatWithXp(state, 100, NOW);
    expect(res.state.dungeon).toEqual(legacy.dungeon);
    expect(res.state.locationId).toBe('loc_shelter12');
    expect(res.state.travel).toBeNull();
    expect(res.state.gold).toBe(63);
    expect(res.state.character.exp).toBe(10);
    expect(res.state.character.hp).toBe(Math.max(1, Math.round(maxHp * BALANCE.defeat.reviveHpPercent)));
  });
});
