import { describe, expect, it } from 'vitest';
import { factions, prepare, roomSeed, trial, trials } from '../../../scripts/bunker';

describe('C1 · поход в Бункер', () => {
  it('готовит все десять стартов через покупку и экипировку, оставляет три свободных очка', () => {
    expect(factions.length).toBe(5);
    for (const level of [4, 7]) for (const faction of factions) {
      const { game, cost, derived } = prepare(faction, level);
      expect(cost).toBe(90);
      expect(game.gold).toBe(0);
      expect(game.character).toMatchObject({
        exp: 0, level, freePoints: 3, hp: derived.maxHp, spirit: derived.maxSpirit,
      });
      expect(game.equipment.weapon?.id).toBe('w_assault_rifle');
      expect(game.equipment.head?.id).toBe('h_army_helmet');
      expect(game.equipment.chest?.id).toBe('c_padded_vest');
      expect(game.inventory.map(item => item.id).sort()).toEqual(['p_small_stim', 'w_rusty_pistol']);
    }
    expect(prepare('ark', 4).game.character.stats).toMatchObject({ strength: 8, dexterity: 8 });
    expect(prepare('ark', 7).game.character.stats).toMatchObject({ strength: 11, dexterity: 11 });
  });

  it('разделяет броски боёв и событий по комнате и попытке', () => {
    const streams = new Set<number>();
    for (let seed = 1; seed <= trials; seed++) for (let room = 1; room <= 12; room++) {
      streams.add(roomSeed(seed, room, false));
      streams.add(roomSeed(seed, room, true));
    }
    expect(streams.size).toBe(2 * 12 * trials);
  });

  it('встреча на полных ресурсах даёт награду только за фактический исход', () => {
    const { game } = prepare('ash', 7);
    for (const heal of [false, true]) {
      const r = trial(game, 137, false, heal);
      expect(r.reached).toBe(1);
      expect(r.turns).toBe(r.bossTurns);
      expect(r.fights).toBe(1);
      expect(r.hpAtBoss).toBe(game.character.hp);
      expect(r.chargeAtBoss).toBe(game.character.spirit);
      expect(r.stim).toBe(0);
      expect(r.gold).toBe(60 * r.victory);
      expect(r.xp).toBe(200 * r.victory + 20 * r.defeat);
    }
  });

  it('маршрут воспроизводим, начальные ресурсы независимы, нет продолжения после поражения', () => {
    const { game } = prepare('rusted', 4);
    const before = structuredClone(game);
    const outcomes = [];
    for (const heal of [false, true]) for (let seed = 1; seed <= 20; seed++) {
      const r = trial(game, seed, true, heal);
      outcomes.push(r);
      expect(trial(game, seed, true, heal)).toEqual(r);
      expect(r.victory + r.defeat + r.draw).toBe(1);
      expect(r.phase2).toBeLessThanOrEqual(r.reached);
      expect(r.cleared === 12).toBe(Boolean(r.victory));
      expect(r.stim).toBeLessThanOrEqual(1);
      if (!heal) expect(r.heals).toBe(0);
      if (r.defeat) expect(r.goldLost).toBe(Math.floor((r.gold + r.goldLost) * 0.1));
    }
    expect(outcomes.some(r => r.heals > 0)).toBe(true);
    expect(outcomes.some(r => r.stim > 0)).toBe(true);
    expect(outcomes.some(r => r.reached && r.hpAtBoss !== game.character.hp)).toBe(true);
    expect(game).toEqual(before);
  });
});

describe('C1 · нейтрал #12', () => {
  for (const level of [4, 5, 6, 7]) it(`уровень ${level} без бонусов и активных навыков`, () => {
    const { game, derived } = prepare('neutral', level);
    expect(game.character.stats).toEqual({
      strength: level + 4, dexterity: level + 4, intuition: 5, intelligence: 5,
    });
    expect(derived.damageMultiplier).toBe(1);
    expect(game.character.freePoints).toBe(3);
    const start = structuredClone(game);
    for (let seed = 1; seed <= 12; seed++) {
      for (const allowStim of [false, true]) {
        const r = trial(game, seed, true, false, false, allowStim);
        expect(r.heals).toBe(0);
        expect(r.stim).toBeLessThanOrEqual(Number(allowStim));
        expect(r.reached).toBe(1);
        expect(r.chargeAtBoss).toBe(derived.maxSpirit);
        expect(r.victory + r.defeat + r.draw).toBe(1);
      }
    }
    expect(game).toEqual(start);
  });
});
