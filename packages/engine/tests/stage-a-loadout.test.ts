// #12, PR4. Пока AbilityUnlock пуст, у героя v3 нет 7 навыков и 3 связок:
// и интерфейс, и прямой вызов хода оставляют только обычную атаку.
import { describe, expect, it } from 'vitest';
import { COMBOS, PLAYER_ABILITY_IDS } from '@urba/shared';
import type { GameState, PlayerAction } from '@urba/shared';
import {
  createBattle,
  createInitialState,
  createRng,
  createStageAInitialState,
  getPlayerLoadout,
  makePlayerCombatant,
  resolveTurn,
} from '@urba/engine';

function v3(level = 1): GameState {
  const state = createStageAInitialState('Новичок', 0, 1000);
  return { ...state, character: { ...state.character, level } };
}

describe('#12 · набор героя v3', () => {
  it('на 1, 11 и 20 уровне нет ни одного навыка и ни одной связки', () => {
    expect(PLAYER_ABILITY_IDS).toHaveLength(7);
    expect(COMBOS).toHaveLength(3);
    for (const level of [1, 10, 11, 20]) {
      const state = v3(level);
      expect(getPlayerLoadout(level)).toEqual({ abilities: [], combos: [] });
      expect(makePlayerCombatant(state).abilities).toEqual([]);
      const battle = createBattle(state, 'en_raider', 1);
      expect(battle.player.abilities).toEqual([]);
      expect(battle.playerCombos).toEqual([]);
    }
  });

  it('противники сохраняют свои способности', () => {
    const battle = createBattle(v3(11), 'en_psionic', 1);
    expect(battle.enemy.abilities.length).toBeGreaterThan(0);
    expect(battle.enemy.abilities).toContain('ab_enemy_toxins');
  });

  it('старый v2-герой сохраняет прежний набор для контрольных образцов', () => {
    const old = createInitialState('ark', 'Ветеран', 0, 1);
    expect(makePlayerCombatant(old).abilities).toEqual([...PLAYER_ABILITY_IDS]);
    const battle = createBattle(old, 'en_raider', 1);
    expect(battle.player.abilities).toEqual([...PLAYER_ABILITY_IDS]);
    expect(battle.playerCombos).toBeUndefined();
  });
});

describe('#12 · прямой вызов хода', () => {
  it('недоступный навык не тратит заряд и не срабатывает — ход как обычная атака', () => {
    const battle = createBattle(v3(11), 'en_raider', 1);
    const basic = resolveTurn(battle, { attackZones: [2], defenseZones: [2, 3] }, createRng(7));
    for (const abilityId of PLAYER_ABILITY_IDS) {
      const withAbility: PlayerAction = { attackZones: [2], defenseZones: [2, 3], abilityId };
      const next = resolveTurn(battle, withAbility, createRng(7));
      expect(next).toEqual(basic);
      // Заряд не списан на недоступный навык: остаётся только обычная регенерация хода.
      expect(next.player.spirit).toBe(Math.min(battle.player.maxSpirit, battle.player.spirit + 2));
    }
  });

  it('недоступная связка не срабатывает — ход как обычная атака', () => {
    const battle = createBattle(v3(11), 'en_raider', 1);
    const basic = resolveTurn(battle, { attackZones: [2], defenseZones: [2, 3] }, createRng(11));
    for (const combo of COMBOS) {
      const next = resolveTurn(
        battle,
        { attackZones: [2], defenseZones: [2, 3], comboId: combo.id },
        createRng(11),
      );
      expect(next).toEqual(basic);
    }
  });

  it('недоступный неатакующий навык без зон атаки отклоняется и не меняет бой', () => {
    const battle = createBattle(v3(11), 'en_raider', 1);
    const hpBefore = battle.player.hp;
    expect(() =>
      resolveTurn(battle, { attackZones: [], defenseZones: [2, 3], abilityId: 'ab_medkit' }, createRng(1)),
    ).toThrow(/Навык недоступен/);
    expect(battle.player.hp).toBe(hpBefore);
    expect(battle.turn).toBe(1);
  });

  it('обычная атака без навыка работает и тратит только ход', () => {
    const battle = createBattle(v3(11), 'en_raider', 1);
    const next = resolveTurn(battle, { attackZones: [2], defenseZones: [2, 3] }, createRng(7));
    expect(next.turn).toBe(2);
    expect(next.player.spirit).toBe(Math.min(battle.player.maxSpirit, battle.player.spirit + 2));
  });
});

describe('#12 · задел AbilityUnlock', () => {
  it('при непустой таблице навык открывается по уровню; связки остаются закрытыми', () => {
    const unlocks = [{ level: 11, abilityId: 'ab_power_shot' }] as const;
    expect(getPlayerLoadout(10, unlocks)).toEqual({ abilities: [], combos: [] });
    expect(getPlayerLoadout(11, unlocks)).toEqual({ abilities: ['ab_power_shot'], combos: [] });
    expect(getPlayerLoadout(20, unlocks)).toEqual({ abilities: ['ab_power_shot'], combos: [] });
  });
});
