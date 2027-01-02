// task-30 / решение автора 02.01.2027: новый герой v4 начинает в полном «Дозоре»,
// а UI по умолчанию подставляет «умные» зоны (та же модель, что тактика smart в E-эталоне).
import { describe, expect, it } from 'vitest';
import type { BattleState } from '@urba/shared';
import {
  createBattle,
  createStageAInitialState,
  createWorldInitialState,
  isValidSavedBattle,
  normalizeWorldSave,
  recalcDerived,
  scaleWorldEnemy,
  suggestPlayerZones,
} from '@urba/engine';
import { choosePlayerAction, setTactic } from '../../../scripts/world21-simulation';

describe('task-30 · стартовый «Дозор» и умные зоны по умолчанию', () => {
  it('новый герой v4 начинает в полном «Дозоре», HP и дух заполнены, UID уникальны', () => {
    const state = createWorldInitialState('Новичок', 0, 1000, 42);
    const ids = (['weapon', 'shield', 'head', 'chest', 'waist', 'legs'] as const).map(
      (slot) => state.equipment[slot]?.id,
    );
    expect(ids).toEqual([
      'w_rusty_pistol',
      's_scrap_shield',
      'h_dust_helmet',
      'c_padded_vest',
      'b_scrap_belt',
      'l_knee_pads',
    ]);
    const derived = recalcDerived(state.character, state.equipment);
    expect(state.character.hp).toBe(derived.maxHp);
    expect(state.character.spirit).toBe(derived.maxSpirit);
    const uids = [...Object.values(state.equipment).map((item) => item?.uid), ...state.inventory.map((item) => item.uid)];
    expect(new Set(uids).size).toBe(uids.length);
    // Legacy-старт v3 не меняется: «Дозор» — только для нового мира v4.
    const legacy = createStageAInitialState('Старый', 0, 1000);
    expect(Object.keys(legacy.equipment).sort()).toEqual(['chest', 'weapon']);
  });

  it('зоны по умолчанию совпадают с тактикой smart для разных поведений врага', () => {
    setTactic('smart');
    const state = createWorldInitialState('Тактик', 0, 1000, 42);
    const cases: [string, number][] = [
      ['en_raider', 1],
      ['en_boss_psionic', 10],
      ['en_salt_baron', 19],
    ];
    for (const [species, level] of cases) {
      const battle = createBattle(state, species, 7, { enemy: scaleWorldEnemy(species, level), rules: 'v4' });
      const expected = choosePlayerAction(battle);
      const suggested = suggestPlayerZones(battle);
      expect(suggested.attackZones).toEqual(expected.attackZones);
      expect(suggested.defenseZones).toEqual(expected.defenseZones);
      expect(suggested.attackZones).toHaveLength(1);
      expect(suggested.defenseZones).toHaveLength(1);
    }
  });

  it('признак auto в выбранных зонах переживает сохранение и проверяется', () => {
    const state = createWorldInitialState('Сейв', 0, 1000, 42);
    const battle = createBattle(state, 'en_raider', 7, { enemy: scaleWorldEnemy('en_raider', 1), rules: 'v4' });
    const autoBattle: BattleState = {
      ...battle,
      selectedZones: { attackZones: [3], defenseZones: [2], auto: true },
    };
    expect(isValidSavedBattle(autoBattle)).toBe(true);
    const loaded = normalizeWorldSave({ ...state, battle: autoBattle });
    expect(loaded?.battle?.selectedZones).toEqual({ attackZones: [3], defenseZones: [2], auto: true });
    const manual = { ...autoBattle, selectedZones: { attackZones: [3], defenseZones: [2] } };
    expect(normalizeWorldSave({ ...state, battle: manual })?.battle?.selectedZones).toEqual({
      attackZones: [3],
      defenseZones: [2],
    });
    const broken = { ...autoBattle, selectedZones: { attackZones: [3], defenseZones: [2], auto: 'yes' } };
    expect(isValidSavedBattle(broken)).toBe(false);
  });
});
