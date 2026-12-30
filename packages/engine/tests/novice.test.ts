import { expect, it } from 'vitest';
import { prepareNovice, runRoute, trial } from '../../../scripts/bunker.ts';

it('тратит только три свободных очка и различает комплекты', () => {
  for (const [plan, strength, dexterity, freePoints] of [
    ['unused', 8, 8, 3], ['strength', 11, 8, 0],
    ['dexterity', 8, 11, 0], ['mixed', 10, 9, 0],
  ] as const) for (const bought of [false, true]) {
    const {game, cost, derived} = prepareNovice(4, bought, plan);
    expect(game.character).toMatchObject({
      stats: {strength, dexterity, intuition: 5, intelligence: 5}, freePoints, hp: derived.maxHp,
    });
    expect(game.equipment.weapon?.id).toBe(bought ? 'w_assault_rifle' : 'w_rusty_pistol');
    expect(game.equipment.head?.id).toBe(bought ? 'h_army_helmet' : undefined);
    expect(cost).toBe(bought ? 90 : 0);
  }
});

it('воспроизводит контроль C1 и не меняет исходный профиль', () => {
  for (const level of [4, 5, 6]) {
    const {game} = prepareNovice(level, true, 'unused');
    const original = structuredClone(game);
    for (const seed of [1, 2, 3, 3000]) {
      expect(runRoute(game, seed, false).out).toEqual(trial(game, seed, true, false));
    }
    expect(game).toEqual(original);
  }
});

it('повтор без стимулятора не создаёт предмет и учитывает штраф с остатка', () => {
  const {game} = prepareNovice(4, false, 'mixed');
  game.inventory = [];
  game.gold = 177;
  const {out, game: after} = runRoute(game, 1, true);
  expect(out).toMatchObject({stim: 0, heals: 0, defeat: 1});
  expect(out.goldLost).toBe(Math.floor((after.gold + out.goldLost) / 10));
  expect(after.dungeon).toBeNull();
  expect(after.gold).toBe(game.gold + out.gold);
});
