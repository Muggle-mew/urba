// #12, PR2. Нейтральный старт и пять новых фракций: бонусы действуют только при членстве,
// а постоянные очки героя не меняются при входе и выходе.
import { describe, expect, it } from 'vitest';
import {
  FACTION_IDS,
  STAGE_A_FACTIONS,
  type GameState,
  type FactionId,
} from '@urba/shared';
import {
  checkRequirements,
  createBattle,
  createStageAInitialState,
  effectiveStats,
  recalcDerived,
  spendStatPoint,
} from '@urba/engine';

const NOW = 1234;

function neutral(): GameState {
  return createStageAInitialState(' Маяк ', 2, NOW);
}

function withFaction(state: GameState, faction: FactionId | null): GameState {
  return { ...state, character: { ...state.character, faction, hasSworn: true } };
}

describe('#12 · нейтральный старт v3', () => {
  it('создаёт героя без фракции, без её бонусов и без старого выбора', () => {
    const state = neutral();
    expect(state).toMatchObject({
      version: 3,
      savedAt: NOW,
      gold: 40,
      locationId: 'loc_shelter12',
      travel: null,
      dungeon: null,
      battle: null,
      battleSource: 'location',
      quests: [],
      character: {
        name: 'Маяк',
        faction: null,
        hasSworn: false,
        avatarIndex: 2,
        level: 1,
        exp: 0,
        freePoints: 3,
        stats: { strength: 5, dexterity: 5, intuition: 5, intelligence: 5 },
        hp: 76,
        spirit: 30,
        hpUpdatedAt: NOW,
      },
      settings: { sound: true },
    });
    expect(state.inventory.map((item) => item.id)).toEqual(['p_small_stim']);
    expect(state.equipment.weapon?.id).toBe('w_rusty_pistol');
    expect(state.equipment.chest?.id).toBe('c_padded_vest');
    // Экипировка (+1 сила) учитывается, фракционного бонуса нет.
    expect(effectiveStats(state.character, state.equipment)).toEqual({
      strength: 6, dexterity: 5, intuition: 5, intelligence: 5,
    });
    const derived = recalcDerived(state.character, state.equipment);
    expect(derived).toMatchObject({
      maxHp: 76, maxSpirit: 30, minDamage: 5, maxDamage: 10,
      armor: { 1: 0, 2: 3, 3: 0, 4: 0 }, weaponMastery: 1, damageMultiplier: 1,
    });
    expect(derived.critChance).toBeCloseTo(0.07);
    expect(derived.dodgeChance).toBeCloseTo(0.05);
    expect(derived.parryChance).toBeCloseTo(0.038);
  });

  it('не использует старые ID при новом старте', () => {
    expect(FACTION_IDS).toEqual(['ustav', 'pepel', 'anarhiya', 'kontur', 'oskolki']);
    expect(Object.keys(STAGE_A_FACTIONS)).toEqual([...FACTION_IDS]);
    expect(neutral().character.faction).toBeNull();
  });
});

describe('#12 · пять наборов бонусов', () => {
  const rows: {
    faction: FactionId;
    maxHp: number; maxSpirit: number; minDamage: number; maxDamage: number;
    crit: number; dodge: number; parry: number; damage: number;
  }[] = [
    { faction: 'ustav', maxHp: 90, maxSpirit: 30, minDamage: 5.5, maxDamage: 11, crit: 0.07, dodge: 0.05, parry: 0.041, damage: 1 },
    { faction: 'pepel', maxHp: 76, maxSpirit: 30, minDamage: 5, maxDamage: 10, crit: 0.22, dodge: 0.054, parry: 0.038, damage: 1 },
    { faction: 'anarhiya', maxHp: 80, maxSpirit: 30, minDamage: 5.5, maxDamage: 11, crit: 0.07, dodge: 0.054, parry: 0.041, damage: 1 },
    { faction: 'kontur', maxHp: 76, maxSpirit: 34, minDamage: 5, maxDamage: 10, crit: 0.07, dodge: 0.05, parry: 0.038, damage: 1 },
    { faction: 'oskolki', maxHp: 76, maxSpirit: 32, minDamage: 5, maxDamage: 10, crit: 0.07, dodge: 0.05, parry: 0.038, damage: 1.1 },
  ];

  it.each(rows)('$faction — производные характеристики', (row) => {
    const base = neutral();
    const state = withFaction(base, row.faction);
    const derived = recalcDerived(state.character, state.equipment);
    expect(derived.maxHp).toBe(row.maxHp);
    expect(derived.maxSpirit).toBe(row.maxSpirit);
    expect(derived.minDamage).toBe(row.minDamage);
    expect(derived.maxDamage).toBe(row.maxDamage);
    expect(derived.critChance).toBeCloseTo(row.crit);
    expect(derived.dodgeChance).toBeCloseTo(row.dodge);
    expect(derived.parryChance).toBeCloseTo(row.parry);
    expect(derived.damageMultiplier).toBe(row.damage);
    // Постоянные характеристики и свободные очки при членстве не переписываются.
    expect(state.character.stats).toEqual(base.character.stats);
    expect(state.character.freePoints).toBe(base.character.freePoints);
    // Боец получает тот же расчёт: здоровье, заряд, урон и множитель.
    const battle = createBattle(state, 'en_raider', 1);
    expect(battle.player).toMatchObject({
      maxHp: row.maxHp, maxSpirit: row.maxSpirit,
      minDamage: row.minDamage, maxDamage: row.maxDamage,
      damageMultiplier: row.damage,
    });
  });

  it('боевые множители и бонусы не применяются к нейтралу', () => {
    const state = neutral();
    const derived = recalcDerived(state.character, state.equipment);
    const battle = createBattle(state, 'en_raider', 1);
    expect(derived.maxHp).toBe(76);
    expect(derived.maxSpirit).toBe(30);
    expect(derived.damageMultiplier).toBe(1);
    expect(battle.player.damageMultiplier).toBe(1);
    expect(battle.player.maxHp).toBe(76);
    expect(battle.player.maxSpirit).toBe(30);
  });
});

describe('#12 · вход, выход и повторный вход', () => {
  it('вложенное очко сохраняется, бонус снимается и не накапливается при повторном входе', () => {
    const start = neutral();
    const spent = spendStatPoint(start, 'strength');
    expect(spent.character.stats.strength).toBe(6);
    expect(spent.character.freePoints).toBe(2);

    const joined = withFaction(spent, 'ustav');
    const joinedDerived = recalcDerived(joined.character, joined.equipment);
    // 6 (база) + 1 (пистолет) + 1 (Устав) = 8 силы; 40 + 32 + 12 + 10 = 94 HP.
    expect(effectiveStats(joined.character, joined.equipment).strength).toBe(8);
    expect(joinedDerived.maxHp).toBe(94);
    expect(joinedDerived.minDamage).toBe(6);
    expect(joinedDerived.maxDamage).toBe(12);

    const left = withFaction(joined, null);
    expect(left.character.stats.strength).toBe(6);
    expect(left.character.freePoints).toBe(2);
    expect(left.character.hasSworn).toBe(true);
    expect(effectiveStats(left.character, left.equipment).strength).toBe(7);
    expect(recalcDerived(left.character, left.equipment).maxHp).toBe(80);

    const reentered = withFaction(left, 'ustav');
    expect(effectiveStats(reentered.character, reentered.equipment).strength).toBe(8);
    expect(recalcDerived(reentered.character, reentered.equipment)).toEqual(joinedDerived);
    expect(reentered.character.stats).toEqual(spent.character.stats);
    expect(reentered.character.freePoints).toBe(2);
  });

  it('то же для Пепела: ловкость и крит снимаются без изменения базы', () => {
    const start = neutral();
    const spent = spendStatPoint(start, 'dexterity');
    expect(spent.character.stats.dexterity).toBe(6);
    const joined = withFaction(spent, 'pepel');
    expect(recalcDerived(joined.character, joined.equipment).critChance).toBeCloseTo(0.07 + 0.15);
    const left = withFaction(joined, null);
    expect(recalcDerived(left.character, left.equipment).critChance).toBeCloseTo(0.07 + 0.004);
    expect(left.character.stats.dexterity).toBe(6);
    const again = withFaction(left, 'pepel');
    expect(recalcDerived(again.character, again.equipment)).toEqual(
      recalcDerived(joined.character, joined.equipment),
    );
  });

  it('требования предметов проверяются по действующим характеристикам с бонусом фракции', () => {
    const state = neutral();
    const item = {
      id: 'test_req', name: 'Тест', kind: 'weapon' as const, price: 0, sellPrice: 0,
      durability: 1, maxDurability: 1, quality: 1, description: '',
      requirements: { stats: { strength: 7 } },
    };
    expect(checkRequirements(item, state).ok).toBe(false);
    expect(checkRequirements(item, withFaction(state, 'ustav')).ok).toBe(true);
    expect(checkRequirements(item, withFaction(state, 'pepel')).ok).toBe(false);
  });
});
