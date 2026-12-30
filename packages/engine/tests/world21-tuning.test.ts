// #21: настройка новых вещей и поздних боссов по решению автора (после первичной симуляции).
// Старые 26 предметов и старые боссы не изменяются; меняются только новые вещи и боссы 19/26/30.
import { describe, expect, it } from 'vitest';
import { ITEMS as LEGACY_ITEMS } from '@urba/shared';
import {
  WORLD21_ENEMY_BY_ID,
  WORLD21_ITEM_BY_ID,
  WORLD21_ITEMS,
  WORLD21_SERIES,
  WORLD21_SERIES_BY_ID,
  worldExpForLevel,
} from '@urba/shared';

function legacy(id: string) {
  return LEGACY_ITEMS.find((item) => item.id === id);
}

describe('#21 · настройка новых вещей и поздних боссов', () => {
  it('новые доспехи 4–9 усилены; броня «Сборщика» и «Каравана» и бонусы соответствуют решению', () => {
    expect(WORLD21_ITEM_BY_ID['gear_scrap_shield']).toMatchObject({ armor: { 2: 3, 3: 2 }, bonuses: { parryChance: 0.04 } });
    expect(WORLD21_ITEM_BY_ID['gear_scrap_head']).toMatchObject({ armor: { 1: 4 }, bonuses: { maxHp: 5 } });
    expect(WORLD21_ITEM_BY_ID['gear_scrap_chest']).toMatchObject({ armor: { 2: 5 }, bonuses: { maxHp: 10 } });
    expect(WORLD21_ITEM_BY_ID['gear_scrap_waist']).toMatchObject({ armor: { 3: 4 }, bonuses: { maxHp: 5 } });
    expect(WORLD21_ITEM_BY_ID['gear_scrap_legs']).toMatchObject({ armor: { 4: 4 }, bonuses: { maxHp: 5 } });
    // «Караван»: оружие — старая «Винтовка выжившего» (не менялась), усилены только новые доспехи.
    expect(WORLD21_ITEM_BY_ID['gear_caravan_shield']).toMatchObject({ armor: { 2: 4, 3: 2 }, bonuses: { parryChance: 0.06 } });
    expect(WORLD21_ITEM_BY_ID['gear_caravan_head']).toMatchObject({ armor: { 1: 5 }, bonuses: { maxHp: 8 } });
    expect(WORLD21_ITEM_BY_ID['gear_caravan_chest']).toMatchObject({ armor: { 2: 6 }, bonuses: { maxHp: 15 } });
    expect(WORLD21_ITEM_BY_ID['gear_caravan_waist']).toMatchObject({ armor: { 3: 5 }, bonuses: { maxHp: 8 } });
    expect(WORLD21_ITEM_BY_ID['gear_caravan_legs']).toMatchObject({ armor: { 4: 5 }, bonuses: { maxHp: 8 } });
    expect(WORLD21_SERIES_BY_ID['karavan'].itemIds[0]).toBe('w_survivor_rifle');
    expect(legacy('w_survivor_rifle')).toMatchObject({ damageMin: 2, damageMax: 4, bonuses: { intelligence: 2, maxSpirit: 8 } });
    // Цены/выкуп/требования новых доспехов не менялись.
    expect(WORLD21_ITEM_BY_ID['gear_caravan_chest']).toMatchObject({ price: 48, sellPrice: 16, requirements: { level: 7 } });
    expect(WORLD21_ITEM_BY_ID['gear_scrap_chest']).toMatchObject({ price: 36, sellPrice: 12, requirements: { level: 4 } });
  });

  it('новые оружия 10–30 — разные профили; старый пулемёт Владыки не изменён', () => {
    expect(WORLD21_ITEM_BY_ID['gear_brine_weapon']).toMatchObject({ damageMin: 8, damageMax: 12, bonuses: { strength: 3, parryChance: 0.02 }, price: 90 });
    expect(WORLD21_ITEM_BY_ID['gear_cargo_weapon']).toMatchObject({ damageMin: 8, damageMax: 12, bonuses: { strength: 2, parryChance: 0.06 }, price: 108 });
    expect(WORLD21_ITEM_BY_ID['gear_glass_weapon']).toMatchObject({ damageMin: 8, damageMax: 12, bonuses: { strength: 4, parryChance: 0.02 }, price: 126 });
    expect(WORLD21_ITEM_BY_ID['gear_slag_weapon']).toMatchObject({ damageMin: 8, damageMax: 12, bonuses: { strength: 3, parryChance: 0.05 }, price: 144 });
    expect(WORLD21_ITEM_BY_ID['gear_roll_weapon']).toMatchObject({ damageMin: 9, damageMax: 13, bonuses: { strength: 3, parryChance: 0.05 }, price: 162 });
    expect(WORLD21_ITEM_BY_ID['gear_furnace_weapon']).toMatchObject({ damageMin: 10, damageMax: 14, bonuses: { strength: 3, parryChance: 0.05 }, price: 180 });
    expect(WORLD21_ITEM_BY_ID['gear_sun_weapon']).toMatchObject({ damageMin: 11, damageMax: 15, bonuses: { strength: 3, parryChance: 0.05 }, price: 198 });
    expect(legacy('w_psionic_mg')).toMatchObject({ damageMin: 7, damageMax: 12, price: 180, bonuses: { strength: 3, parryChance: 0.04 } });
    expect(WORLD21_SERIES.find((s) => s.id === 'karavan')?.priceSum).toBe(200);
  });

  it('поздние боссы усилены; уровни, награды, поведение, способности и старые боссы сохранены', () => {
    expect(WORLD21_ENEMY_BY_ID['en_salt_baron']).toMatchObject({
      level: 19, maxHp: 280, minDamage: 36, maxDamage: 48,
      armor: { 1: 10, 2: 11, 3: 10, 4: 9 }, critChance: 0.12, dodgeChance: 0.06, parryChance: 0.08, weaponMastery: 5,
      behavior: 'aggressive', abilities: ['ab_enemy_salvo'], rewards: { exp: 540, gold: 144 },
    });
    expect(WORLD21_ENEMY_BY_ID['en_salt_baron'].boss?.phase2).toMatchObject({ damageBonus: 5, armorBonus: 3 });
    expect(WORLD21_ENEMY_BY_ID['en_smelter']).toMatchObject({
      level: 26, maxHp: 800, minDamage: 48, maxDamage: 64,
      armor: { 1: 13, 2: 15, 3: 13, 4: 12 }, critChance: 0.1, dodgeChance: 0.05, parryChance: 0.13, weaponMastery: 6,
      behavior: 'defensive', abilities: ['ab_enemy_armor', 'ab_enemy_salvo'], rewards: { exp: 680, gold: 186 },
    });
    expect(WORLD21_ENEMY_BY_ID['en_smelter'].boss?.phase2).toMatchObject({ damageBonus: 5, armorBonus: 4 });
    expect(WORLD21_ENEMY_BY_ID['en_helios_zero']).toMatchObject({
      level: 30, maxHp: 450, minDamage: 46, maxDamage: 60,
      armor: { 1: 14, 2: 16, 3: 14, 4: 13 }, critChance: 0.12, dodgeChance: 0.08, parryChance: 0.08, weaponMastery: 7,
      behavior: 'tactical', abilities: ['ab_enemy_toxins', 'ab_enemy_salvo'], rewards: { exp: 760, gold: 210 },
    });
    expect(WORLD21_ENEMY_BY_ID['en_helios_zero'].boss?.phase2).toMatchObject({ damageBonus: 10, armorBonus: 5 });
    // Ранние боссы не менялись.
    expect(WORLD21_ENEMY_BY_ID['en_ash_keeper']).toMatchObject({ level: 6, maxHp: 110, minDamage: 5, maxDamage: 8 });
    expect(WORLD21_ENEMY_BY_ID['en_ash_keeper'].boss?.phase2).toMatchObject({ damageBonus: 2, armorBonus: 2 });
    expect(WORLD21_ENEMY_BY_ID['en_boss_psionic']).toMatchObject({ level: 10, maxHp: 160, minDamage: 7, maxDamage: 10 });
    expect(WORLD21_ENEMY_BY_ID['en_boss_psionic'].boss?.phase2).toMatchObject({ damageBonus: 2, armorBonus: 2 });
  });

  it('новые вещи по-прежнему без улучшений/эффектов, с допустимыми бонусами; XP не затронут', () => {
    const allowed = new Set(['strength', 'dexterity', 'intuition', 'intelligence', 'maxHp', 'maxSpirit', 'critChance', 'dodgeChance', 'parryChance']);
    for (const item of WORLD21_ITEMS.filter((i) => i.id.startsWith('gear_'))) {
      expect(item.upgradesTo, item.id).toBeUndefined();
      expect(item.use, item.id).toBeUndefined();
      for (const key of Object.keys(item.bonuses ?? {})) expect(allowed.has(key), `${item.id}:${key}`).toBe(true);
    }
    expect(worldExpForLevel(1)).toBe(180);
    expect(worldExpForLevel(20)).toBe(1680);
    expect(worldExpForLevel(29)).toBe(2960);
    expect(WORLD21_ITEM_BY_ID['gear_sun_weapon']?.requirements?.level).toBe(28);
  });
});
