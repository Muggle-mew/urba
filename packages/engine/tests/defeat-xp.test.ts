import { describe, expect, it } from 'vitest';
import { BALANCE, ENEMY_BY_ID } from '@urba/shared';
import {
  acceptQuest,
  applyDefeatWithXp,
  createInitialState,
  enterDungeon,
  expForLevel,
  recalcDerived,
} from '@urba/engine';

describe('Опыт за поражение', () => {
  it.each([
    ['en_raider', 5],
    ['en_rad_rat', 4],
    ['en_drone_guard', 6],
    ['en_sec_turret', 7],
    ['en_psionic', 8],
    ['en_boss_psionic', 20],
  ] as const)('%s — округляет десятую часть награды до %i', (id, expected) => {
    const game = createInitialState('ark', 'Дозор', 0, 0);
    const result = applyDefeatWithXp(game, ENEMY_BY_ID[id]!.rewards.exp, 1000);
    expect(result.rewards).toEqual({ exp: expected, gold: 0 });
    expect(result.state.character.exp).toBe(expected);
    expect(result.state.inventory).toEqual(game.inventory);
    expect(result.leveledUp).toEqual([]);
  });

  it('сначала возрождает с четвертью прежнего максимума HP, затем даёт уровень без лечения и без штрафа крышек', () => {
    const game = acceptQuest(createInitialState('circuit', 'Дозор', 0, 0), 'qst_raiders').state;
    const fallen = { ...game, gold: 52, character: { ...game.character, hp: 0, spirit: 3, exp: 99 } };
    const { state, leveledUp } = applyDefeatWithXp(fallen, 45, 1234);
    expect(leveledUp).toEqual([2]);
    expect(recalcDerived(state.character, state.equipment).maxHp).toBe(88);
    expect(state.character).toMatchObject({
      hp: 19, hpUpdatedAt: 1234, spirit: 3, level: 2, exp: 4, freePoints: game.character.freePoints + 2,
    });
    // Решение автора (02.01.2027): штрафа крышек нет.
    expect(state.gold).toBe(52);
    expect(state.quests).toEqual(game.quests);
  });

  it('полевое поражение (applyDefeatWithXp) снимает поход и возвращает в Убежище без трофеев', () => {
    const game = enterDungeon(createInitialState('ark', 'Дозор', 0, 0), 'dungeon_bunker', 42);
    const { state } = applyDefeatWithXp(game, ENEMY_BY_ID.en_boss_psionic!.rewards.exp, 1234);
    expect(state.dungeon).toBeNull();
    expect(state.locationId).toBe('loc_shelter12');
    expect(state.character.exp).toBe(20);
    expect(state.gold).toBe(game.gold);
    expect(state.inventory).toEqual(game.inventory);
  });

  it.each([0, 1])('до предела опыта осталось %i — показывает только начисленный опыт', (remaining) => {
    const game = createInitialState('ark', 'Дозор', 0, 0);
    const level = BALANCE.progression.maxLevel;
    const cap = expForLevel(level) - 1;
    const hero = { ...game, character: { ...game.character, level, exp: cap - remaining } };
    const { state, leveledUp, rewards } = applyDefeatWithXp(hero, 45, 1234);
    expect(rewards.exp).toBe(remaining);
    expect(state.character.exp).toBe(cap);
    expect(leveledUp).toEqual([]);
  });
});
