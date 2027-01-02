import { describe, expect, it } from 'vitest';
import { BALANCE, COMBO_BY_ID } from '@urba/shared';
import { createInitialState, createRng, makeEnemyCombatant, makePlayerCombatant, resolveTurn, validatePlayerAction } from '@urba/engine';
import {
  actionFor, category, enemies, factions, modes, prepare, simulate, tactics, TRIALS,
} from '../../../scripts/combat-research';

describe('Исследование #3', () => {
  it('разделяет 600 000 обычных боёв и 120 000 боёв с боссом', () => {
    const runs = modes.length * factions.length * tactics.length * TRIALS;
    expect(enemies.filter(e => !e.boss).length * runs).toBe(600_000);
    expect(enemies.filter(e => e.boss).length * runs).toBe(120_000);
  });

  it('A задаёт характеристики после фракционных прибавок, сохраняет экипировку и заполняет ресурсы', () => {
    for (const faction of factions) {
      const start = createInitialState(faction, 'Герой', 0, 0);
      for (const enemy of enemies) {
        const { game, battle } = prepare(faction, enemy, 'A');
        expect(game.character.stats).toEqual(enemy.stats);
        expect(game.character.level).toBe(enemy.level);
        expect(game.equipment).toEqual(start.equipment);
        expect(battle.player).toEqual(makePlayerCombatant(game));
        expect(battle.player.hp).toBe(battle.player.maxHp);
        expect(battle.player.spirit).toBe(battle.player.maxSpirit);
        expect(battle.enemy).toEqual(makeEnemyCombatant(enemy));
      }
    }
  });

  it('B зеркалит производные без общих ссылок, оставляет разные умения и исходный ИИ', () => {
    for (const enemy of enemies) {
      const { battle: a } = prepare('ash', enemy, 'A');
      const { battle: b } = prepare('ash', enemy, 'B');
      expect(b.player).toEqual({ ...a.enemy, name: a.player.name, abilities: a.player.abilities });
      expect(b.player.armor).not.toBe(b.enemy.armor);
      expect(b.player.effects).not.toBe(b.enemy.effects);
      expect(b.enemy).toEqual(a.enemy);
      expect(b.behavior).toBe(enemy.behavior);
    }
  });

  it('все команды допустимы, T4 использует связку только в первом раунде', () => {
    for (const tactic of tactics) {
      for (const turn of [1, 2]) validatePlayerAction(actionFor(tactic, turn));
    }
    // Одна зона атаки и одна зона защиты в каждой тактике; пары зон больше не используются.
    expect(actionFor('T1', 1)).toEqual({ attackZones: [2], defenseZones: [2] });
    expect(actionFor('T2', 1)).toEqual({ attackZones: [1], defenseZones: [2] });
    expect(actionFor('T3', 1)).toEqual({ attackZones: [1], defenseZones: [1] });
    expect(actionFor('T4', 1)).toEqual({ attackZones: [3], defenseZones: [1], comboId: 'combo_rip' });
    expect(actionFor('T4', 1).comboId).toBe('combo_rip');
    expect(actionFor('T4', 2)).toEqual(actionFor('T3', 2));
  });

  it('T4 действительно оплачивает связку в первом ходу каждого боя', () => {
    for (const mode of modes) {
      for (const enemy of enemies) {
        for (const faction of factions) {
          const { battle } = prepare(faction, enemy, mode);
          const before = battle.player.spirit;
          const cost = COMBO_BY_ID.combo_rip.spiritCost;
          expect(before).toBeGreaterThanOrEqual(cost);
          const after = resolveTurn(battle, actionFor('T4', 1), createRng(1));
          expect(after.player.spirit).toBe(before - cost + BALANCE.combat.spiritRegenPerTurn);
          expect(battle.player.spirit).toBe(before);
        }
      }
    }
  });

  it('сравнивает доли до округления, крайние случаи выводит отдельно', () => {
    expect([0, 1, 1800, 1801, 3000].map(n => category(n, 3000)))
      .toEqual(['zero', 'within', 'within', 'above', 'all']);
  });

  it('повторяет исходы на тех же seed и учитывает все бои', () => {
    const run = () => simulate('A', 'ark', enemies[0], 'T1', 30);
    const r = run();
    expect(run()).toEqual(r);
    expect(r.victory + r.defeat + r.draw).toBe(30);
    const control = (f: 'ark' | 'ash') => simulate('B', f, enemies[0], 'T4', 30);
    expect(control('ash')).toEqual({ ...control('ark'), faction: 'ash' });
  });
});
