// #12, PR1. Срез работающего старта на 6035f96 до введения нейтрала.
// Образцы синтетические и статические. Не создавать их через актуальный
// createInitialState в тестах миграции, иначе новый старт замаскирует потери.
import { describe, expect, it } from 'vitest';
import { COMBOS } from '@urba/shared';
import {
  createBattle, createInitialState, createRng, currentRoom, migrate,
  recalcDerivedFromState, resolveTravel, resolveTurn,
} from '@urba/engine';
import v1 from './stage-a-baseline-v1.json';
import v2 from './stage-a-baseline-v2.json';

const starts = [
  { faction: 'ark', strength: 5, dexterity: 5, intelligence: 6, hp: 86, spirit: 32, crit: 0.07, damage: 1 },
  { faction: 'ash', strength: 6, dexterity: 5, intelligence: 5, hp: 80, spirit: 30, crit: 0.07, damage: 1.1 },
  { faction: 'rusted', strength: 5, dexterity: 6, intelligence: 5, hp: 76, spirit: 30, crit: 0.22, damage: 1 },
  { faction: 'anarchy', strength: 6, dexterity: 6, intelligence: 5, hp: 80, spirit: 30, crit: 0.07, damage: 1 },
  { faction: 'circuit', strength: 5, dexterity: 5, intelligence: 6, hp: 76, spirit: 34, crit: 0.07, damage: 1 },
] as const;

describe('#12 · действующий старт по фракциям', () => {
  it.each(starts)('$faction — ресурсы, экипировка и первый бой', (row) => {
    const { faction, strength, dexterity, intelligence, hp, spirit } = row;
    const state = createInitialState(faction, ' Маяк ', 2, 1234);
    expect(state).toMatchObject({
      version: 2, savedAt: 1234, gold: 40, locationId: 'loc_shelter12',
      travel: null, dungeon: null, battle: null, battleSource: 'location', quests: [],
      character: {
        name: 'Маяк', avatarIndex: 2, faction, level: 1, exp: 0, freePoints: 3,
        stats: { strength, dexterity, intuition: 5, intelligence }, hp, spirit, hpUpdatedAt: 1234,
      },
      settings: { sound: true },
    });
    expect(state.inventory.map(item => item.id)).toEqual(['p_small_stim']);
    expect(Object.keys(state.equipment).sort()).toEqual(['chest', 'weapon']);
    expect(state.equipment.weapon?.id).toBe('w_rusty_pistol');
    expect(state.equipment.chest?.id).toBe('c_padded_vest');
    const { player } = createBattle(state, 'en_raider', 1);
    expect(player).toMatchObject({
      hp, maxHp: hp, spirit, maxSpirit: spirit, damageMultiplier: row.damage,
      armor: { 1: 0, 2: 3, 3: 0, 4: 0 },
    });
    expect(player.critChance).toBeCloseTo(row.crit);
    expect(player.abilities).toEqual([
      'ab_power_shot', 'ab_medkit', 'ab_frag_round', 'ab_armor_plates',
      'ab_suppress', 'ab_flashbang', 'ab_aim',
    ]);
    expect(COMBOS.map(combo => combo.id)).toEqual(['combo_burst', 'combo_rip', 'combo_suppress']);
  });
});

describe('#12 · совместимость с сохранениями до нового старта', () => {
  it('v1 — сохраняет прогресс, заменяет старые ID и даёт завершить переход', () => {
    const source = structuredClone(v1);
    const loaded = migrate(source);
    expect(source).toEqual(v1);
    expect(loaded).toMatchObject({
      version: 2, savedAt: v1.savedAt, gold: v1.gold, settings: v1.settings,
      character: { ...v1.character, faction: 'ash' },
      equipment: { weapon: { id: 'w_rusty_pistol', uid: 'old-1', durability: 65 } },
      inventory: [{ id: 'p_small_stim', uid: 'old-2' }],
      quests: [{ id: 'qst_raiders', status: 'rewarded', progress: 3 }],
      locationId: 'loc_shelter12', battle: null, battleSource: 'location', dungeon: null,
      travel: { ...v1.travel, fromId: 'loc_shelter12', toId: 'loc_old_city_ruins' },
    });
    expect(resolveTravel(loaded!, v1.savedAt).arrived).toBe(false);
    expect(resolveTravel(loaded!, v1.travel.endsAt)).toMatchObject({
      arrived: true, state: { locationId: 'loc_old_city_ruins', travel: null },
    });
    expect(migrate(JSON.parse(JSON.stringify(loaded)))).toEqual(loaded);
  });

  it('ранняя v2 без необязательных полей боя — не создаёт нового героя', () => {
    const legacy = {
      ...v2, dungeon: null, settings: { sound: false },
      battle: undefined, battleSource: undefined,
    };
    const serialized = JSON.stringify(legacy);
    const loaded = migrate(JSON.parse(serialized));
    expect(loaded).toEqual(JSON.parse(serialized));
    expect(recalcDerivedFromState(loaded!).maxSpirit).toBe(34);
  });

  it('v2 — продолжает бой в Бункере с текущего хода, не сбрасывает эффект и задания', () => {
    // Бункер seed 3, первый ход combo_rip с createRng(9). Состояние бойца
    // после выстрела отличается от состояния героя перед входом в бой.
    const loaded = migrate(structuredClone(v2));
    expect(loaded).toEqual(v2);
    expect(loaded?.battleSource).toBe('dungeon');
    expect(currentRoom(loaded!)?.enemyId).toBe('en_rad_rat');
    const battle = loaded!.battle!;
    expect(battle).toMatchObject({
      turn: 2, status: 'ongoing', player: { hp: 58, spirit: 31 },
      enemy: { effects: [{ id: 'bleed', turnsLeft: 2, value: 4 }] },
    });
    const next = resolveTurn(battle, { attackZones: [2], defenseZones: [2, 3] }, createRng(10));
    expect(next.turn).toBe(3);
    expect(next.enemy.effects).toMatchObject([{ id: 'bleed', turnsLeft: 1 }]);
    expect(next.history).toHaveLength(2);
    expect(loaded).toEqual(v2);
  });
});
