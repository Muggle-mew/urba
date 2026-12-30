import { describe, expect, it } from 'vitest';
import { recalcDerived } from '@urba/engine';
import { actionFor } from '../../../scripts/combat-research';
import { fightC0, measureC0, plans, prepareC0 } from '../../../scripts/neutral-c0';

describe('Модель C0 без фракции для #12', () => {
  it('сохраняет стартовые предметы и снимает бонусы без изменения исходной фракции', () => {
    const hero = prepareC0('neutral');
    const ordinary = prepareC0('anarchy');
    expect(hero.character).toMatchObject({
      level: 1, hp: 76, spirit: 30,
      stats: { strength: 5, dexterity: 5, intuition: 5, intelligence: 5 },
    });
    expect(ordinary.character.stats).toMatchObject({ strength: 6, dexterity: 6 });
    expect(hero.equipment).toEqual(ordinary.equipment);
    expect(hero.inventory).toEqual(ordinary.inventory);
    expect(recalcDerived(hero.character, hero.equipment)).toMatchObject({
      maxHp: 76, maxSpirit: 30, damageMultiplier: 1, critChance: 0.07,
    });
  });

  it('сохраняет защиту и действия врага, исключает приёмы, связки и расход заряда героя', () => {
    const zones = [[2], [1], [1, 2]];
    plans.forEach((plan, i) => {
      const battle = fightC0('neutral', plan, 42);
      for (let turn = 1; turn <= battle.history.length; turn++) {
        expect(actionFor(plan, turn)).toEqual({ attackZones: zones[i], defenseZones: [2, 3] });
      }
      expect(battle.player.abilities).toEqual([]);
      expect(battle.player.spirit).toBe(30);
      expect(battle.enemy.abilities).toEqual(fightC0('circuit', plan, 42).enemy.abilities);
    });
  });

  it.each(plans)('%s воспроизводит исходы Контура, чей бонус к заряду здесь не используется', plan => {
    const result = measureC0(['neutral'], plan, 100);
    expect(result.victory + result.defeat + result.draw).toBe(100);
    expect(result).toEqual(measureC0(['circuit'], plan, 100));
  });
});
