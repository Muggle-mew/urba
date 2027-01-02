// #21: каталог десяти серий (52 новых предмета + 26 старых). Основа — URBA-21-items.csv.
// После первичной симуляции (решение автора) новые доспехи 4–9 и оружия 10–30 получили бонусы/усиление;
// task-28 дополнительно усилил старую «Винтовку выжившего» (4–8, +2 силы; цена/выкуп/требования прежние)
// и не менял цены, выкуп, требования, ID и остальные старые 26. Старые предметы берутся из data/items.ts.
import type { ArmorByZone, ItemBonus, ItemDef, ItemRequirements } from '../types';
import { ITEMS as LEGACY_ITEMS } from '../data/items';
import type { WorldItemSeries } from './types';

export const NEW_WORLD_ITEMS: ItemDef[] = [
  { id: 'gear_scrap_shield', name: "Щит «Сборщик»", kind: 'shield', slot: 'shield', armor: {"2":3,"3":2} as Partial<ArmorByZone>, bonuses: { parryChance: 0.04 } as ItemBonus, price: 36, sellPrice: 12, durability: 100, maxDurability: 100, quality: 1, requirements: {"level":4} as ItemRequirements, description: "Щит «Сборщик». Доступно с уровня 4." },
  { id: 'gear_scrap_head', name: "Каска «Сборщик»", kind: 'armor', slot: 'head', armor: {"1":4} as Partial<ArmorByZone>, bonuses: { maxHp: 5 } as ItemBonus, price: 18, sellPrice: 6, durability: 100, maxDurability: 100, quality: 1, requirements: {"level":4} as ItemRequirements, description: "Каска «Сборщик». Доступно с уровня 4." },
  { id: 'gear_scrap_chest', name: "Жилет «Сборщик»", kind: 'armor', slot: 'chest', armor: {"2":5} as Partial<ArmorByZone>, bonuses: { maxHp: 10 } as ItemBonus, price: 36, sellPrice: 12, durability: 100, maxDurability: 100, quality: 1, requirements: {"level":4} as ItemRequirements, description: "Жилет «Сборщик». Доступно с уровня 4." },
  { id: 'gear_scrap_waist', name: "Пояс «Сборщик»", kind: 'armor', slot: 'waist', armor: {"3":4} as Partial<ArmorByZone>, bonuses: { maxHp: 5 } as ItemBonus, price: 18, sellPrice: 6, durability: 100, maxDurability: 100, quality: 1, requirements: {"level":4} as ItemRequirements, description: "Пояс «Сборщик». Доступно с уровня 4." },
  { id: 'gear_scrap_legs', name: "Щитки для ног «Сборщик»", kind: 'armor', slot: 'legs', armor: {"4":4} as Partial<ArmorByZone>, bonuses: { maxHp: 5 } as ItemBonus, price: 18, sellPrice: 6, durability: 100, maxDurability: 100, quality: 1, requirements: {"level":4} as ItemRequirements, description: "Щитки для ног «Сборщик». Доступно с уровня 4." },
  { id: 'gear_caravan_shield', name: "Щит «Караван»", kind: 'shield', slot: 'shield', armor: {"2":4,"3":2} as Partial<ArmorByZone>, bonuses: { parryChance: 0.06 } as ItemBonus, price: 48, sellPrice: 16, durability: 100, maxDurability: 100, quality: 1, requirements: {"level":7} as ItemRequirements, description: "Щит «Караван». Доступно с уровня 7." },
  { id: 'gear_caravan_head', name: "Шлем «Караван»", kind: 'armor', slot: 'head', armor: {"1":5} as Partial<ArmorByZone>, bonuses: { maxHp: 8 } as ItemBonus, price: 24, sellPrice: 8, durability: 100, maxDurability: 100, quality: 1, requirements: {"level":7} as ItemRequirements, description: "Шлем «Караван». Доступно с уровня 7." },
  { id: 'gear_caravan_chest', name: "Жилет «Караван»", kind: 'armor', slot: 'chest', armor: {"2":6} as Partial<ArmorByZone>, bonuses: { maxHp: 15 } as ItemBonus, price: 48, sellPrice: 16, durability: 100, maxDurability: 100, quality: 1, requirements: {"level":7} as ItemRequirements, description: "Жилет «Караван». Доступно с уровня 7." },
  { id: 'gear_caravan_waist', name: "Пояс «Караван»", kind: 'armor', slot: 'waist', armor: {"3":5} as Partial<ArmorByZone>, bonuses: { maxHp: 8 } as ItemBonus, price: 24, sellPrice: 8, durability: 100, maxDurability: 100, quality: 1, requirements: {"level":7} as ItemRequirements, description: "Пояс «Караван». Доступно с уровня 7." },
  { id: 'gear_caravan_legs', name: "Наколенники «Караван»", kind: 'armor', slot: 'legs', armor: {"4":5} as Partial<ArmorByZone>, bonuses: { maxHp: 8 } as ItemBonus, price: 24, sellPrice: 8, durability: 100, maxDurability: 100, quality: 1, requirements: {"level":7} as ItemRequirements, description: "Наколенники «Караван». Доступно с уровня 7." },
  { id: 'gear_brine_weapon', name: "Карабин «Отлив»", kind: 'weapon', slot: 'weapon', weaponClass: 'rifle', damageMin: 8, damageMax: 12, bonuses: { strength: 3, parryChance: 0.02 } as ItemBonus, price: 90, sellPrice: 31, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":10} as ItemRequirements, description: "Карабин «Отлив». Доступно с уровня 10." },
  { id: 'gear_brine_shield', name: "Щит «Рассол»", kind: 'shield', slot: 'shield', armor: {"2":5,"3":1} as Partial<ArmorByZone>, price: 60, sellPrice: 21, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":10} as ItemRequirements, description: "Щит «Рассол». Доступно с уровня 10." },
  { id: 'gear_brine_head', name: "Шлем «Рассол»", kind: 'armor', slot: 'head', armor: {"1":5} as Partial<ArmorByZone>, price: 30, sellPrice: 10, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":10} as ItemRequirements, description: "Шлем «Рассол». Доступно с уровня 10." },
  { id: 'gear_brine_chest', name: "Жилет «Рассол»", kind: 'armor', slot: 'chest', armor: {"2":6} as Partial<ArmorByZone>, price: 60, sellPrice: 21, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":10} as ItemRequirements, description: "Жилет «Рассол». Доступно с уровня 10." },
  { id: 'gear_brine_waist', name: "Пояс «Рассол»", kind: 'armor', slot: 'waist', armor: {"3":5} as Partial<ArmorByZone>, price: 30, sellPrice: 10, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":10} as ItemRequirements, description: "Пояс «Рассол». Доступно с уровня 10." },
  { id: 'gear_brine_legs', name: "Щитки для ног «Рассол»", kind: 'armor', slot: 'legs', armor: {"4":5} as Partial<ArmorByZone>, price: 30, sellPrice: 10, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":10} as ItemRequirements, description: "Щитки для ног «Рассол». Доступно с уровня 10." },
  { id: 'gear_cargo_weapon', name: "Пистолет-пулемёт «Тюк»", kind: 'weapon', slot: 'weapon', weaponClass: 'assault', damageMin: 8, damageMax: 12, bonuses: { strength: 2, parryChance: 0.06 } as ItemBonus, price: 108, sellPrice: 37, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":13} as ItemRequirements, description: "Пистолет-пулемёт «Тюк». Доступно с уровня 13." },
  { id: 'gear_cargo_shield', name: "Щит «Контрабанда»", kind: 'shield', slot: 'shield', armor: {"2":6,"3":1} as Partial<ArmorByZone>, price: 72, sellPrice: 25, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":13} as ItemRequirements, description: "Щит «Контрабанда». Доступно с уровня 13." },
  { id: 'gear_cargo_head', name: "Капюшон «Контрабанда»", kind: 'armor', slot: 'head', armor: {"1":6} as Partial<ArmorByZone>, price: 36, sellPrice: 12, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":13} as ItemRequirements, description: "Капюшон «Контрабанда». Доступно с уровня 13." },
  { id: 'gear_cargo_chest', name: "Жилет «Контрабанда»", kind: 'armor', slot: 'chest', armor: {"2":7} as Partial<ArmorByZone>, price: 72, sellPrice: 25, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":13} as ItemRequirements, description: "Жилет «Контрабанда». Доступно с уровня 13." },
  { id: 'gear_cargo_waist', name: "Пояс «Контрабанда»", kind: 'armor', slot: 'waist', armor: {"3":6} as Partial<ArmorByZone>, price: 36, sellPrice: 12, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":13} as ItemRequirements, description: "Пояс «Контрабанда». Доступно с уровня 13." },
  { id: 'gear_cargo_legs', name: "Поножи «Контрабанда»", kind: 'armor', slot: 'legs', armor: {"4":6} as Partial<ArmorByZone>, price: 36, sellPrice: 12, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":13} as ItemRequirements, description: "Поножи «Контрабанда». Доступно с уровня 13." },
  { id: 'gear_glass_weapon', name: "Винтовка «Мираж»", kind: 'weapon', slot: 'weapon', weaponClass: 'rifle', damageMin: 8, damageMax: 12, bonuses: { strength: 4, parryChance: 0.02 } as ItemBonus, price: 126, sellPrice: 44, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":16} as ItemRequirements, description: "Винтовка «Мираж». Доступно с уровня 16." },
  { id: 'gear_glass_shield', name: "Щит «Стекло»", kind: 'shield', slot: 'shield', armor: {"2":7,"3":1} as Partial<ArmorByZone>, price: 84, sellPrice: 29, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":16} as ItemRequirements, description: "Щит «Стекло». Доступно с уровня 16." },
  { id: 'gear_glass_head', name: "Маска «Стекло»", kind: 'armor', slot: 'head', armor: {"1":7} as Partial<ArmorByZone>, price: 42, sellPrice: 14, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":16} as ItemRequirements, description: "Маска «Стекло». Доступно с уровня 16." },
  { id: 'gear_glass_chest', name: "Кираса «Стекло»", kind: 'armor', slot: 'chest', armor: {"2":8} as Partial<ArmorByZone>, price: 84, sellPrice: 29, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":16} as ItemRequirements, description: "Кираса «Стекло». Доступно с уровня 16." },
  { id: 'gear_glass_waist', name: "Пояс «Стекло»", kind: 'armor', slot: 'waist', armor: {"3":7} as Partial<ArmorByZone>, price: 42, sellPrice: 14, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":16} as ItemRequirements, description: "Пояс «Стекло». Доступно с уровня 16." },
  { id: 'gear_glass_legs', name: "Поножи «Стекло»", kind: 'armor', slot: 'legs', armor: {"4":7} as Partial<ArmorByZone>, price: 42, sellPrice: 14, durability: 100, maxDurability: 100, quality: 2, requirements: {"level":16} as ItemRequirements, description: "Поножи «Стекло». Доступно с уровня 16." },
  { id: 'gear_slag_weapon', name: "Дробовик «Тигель»", kind: 'weapon', slot: 'weapon', weaponClass: 'shotgun', damageMin: 8, damageMax: 12, bonuses: { strength: 3, parryChance: 0.05 } as ItemBonus, price: 144, sellPrice: 50, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":19} as ItemRequirements, description: "Дробовик «Тигель». Доступно с уровня 19." },
  { id: 'gear_slag_shield', name: "Щит «Шлак»", kind: 'shield', slot: 'shield', armor: {"2":8,"3":1} as Partial<ArmorByZone>, price: 96, sellPrice: 33, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":19} as ItemRequirements, description: "Щит «Шлак». Доступно с уровня 19." },
  { id: 'gear_slag_head', name: "Каска «Шлак»", kind: 'armor', slot: 'head', armor: {"1":8} as Partial<ArmorByZone>, price: 48, sellPrice: 16, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":19} as ItemRequirements, description: "Каска «Шлак». Доступно с уровня 19." },
  { id: 'gear_slag_chest', name: "Жилет «Шлак»", kind: 'armor', slot: 'chest', armor: {"2":9} as Partial<ArmorByZone>, price: 96, sellPrice: 33, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":19} as ItemRequirements, description: "Жилет «Шлак». Доступно с уровня 19." },
  { id: 'gear_slag_waist', name: "Пояс «Шлак»", kind: 'armor', slot: 'waist', armor: {"3":8} as Partial<ArmorByZone>, price: 48, sellPrice: 16, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":19} as ItemRequirements, description: "Пояс «Шлак». Доступно с уровня 19." },
  { id: 'gear_slag_legs', name: "Щитки для ног «Шлак»", kind: 'armor', slot: 'legs', armor: {"4":8} as Partial<ArmorByZone>, price: 48, sellPrice: 16, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":19} as ItemRequirements, description: "Щитки для ног «Шлак». Доступно с уровня 19." },
  { id: 'gear_roll_weapon', name: "Карабин «Вал»", kind: 'weapon', slot: 'weapon', weaponClass: 'rifle', damageMin: 9, damageMax: 13, bonuses: { strength: 3, parryChance: 0.05 } as ItemBonus, price: 162, sellPrice: 56, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":22} as ItemRequirements, description: "Карабин «Вал». Доступно с уровня 22." },
  { id: 'gear_roll_shield', name: "Щит «Прокат»", kind: 'shield', slot: 'shield', armor: {"2":9,"3":1} as Partial<ArmorByZone>, price: 108, sellPrice: 37, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":22} as ItemRequirements, description: "Щит «Прокат». Доступно с уровня 22." },
  { id: 'gear_roll_head', name: "Шлем «Прокат»", kind: 'armor', slot: 'head', armor: {"1":9} as Partial<ArmorByZone>, price: 54, sellPrice: 18, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":22} as ItemRequirements, description: "Шлем «Прокат». Доступно с уровня 22." },
  { id: 'gear_roll_chest', name: "Кираса «Прокат»", kind: 'armor', slot: 'chest', armor: {"2":10} as Partial<ArmorByZone>, price: 108, sellPrice: 37, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":22} as ItemRequirements, description: "Кираса «Прокат». Доступно с уровня 22." },
  { id: 'gear_roll_waist', name: "Пояс «Прокат»", kind: 'armor', slot: 'waist', armor: {"3":9} as Partial<ArmorByZone>, price: 54, sellPrice: 18, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":22} as ItemRequirements, description: "Пояс «Прокат». Доступно с уровня 22." },
  { id: 'gear_roll_legs', name: "Поножи «Прокат»", kind: 'armor', slot: 'legs', armor: {"4":9} as Partial<ArmorByZone>, price: 54, sellPrice: 18, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":22} as ItemRequirements, description: "Поножи «Прокат». Доступно с уровня 22." },
  { id: 'gear_furnace_weapon', name: "Пулемёт «Домна»", kind: 'weapon', slot: 'weapon', weaponClass: 'machinegun', damageMin: 10, damageMax: 14, bonuses: { strength: 3, parryChance: 0.05 } as ItemBonus, price: 180, sellPrice: 63, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":25} as ItemRequirements, description: "Пулемёт «Домна». Доступно с уровня 25." },
  { id: 'gear_furnace_shield', name: "Щит «Плавильщик»", kind: 'shield', slot: 'shield', armor: {"2":10,"3":1} as Partial<ArmorByZone>, price: 120, sellPrice: 42, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":25} as ItemRequirements, description: "Щит «Плавильщик». Доступно с уровня 25." },
  { id: 'gear_furnace_head', name: "Маска «Плавильщик»", kind: 'armor', slot: 'head', armor: {"1":10} as Partial<ArmorByZone>, price: 60, sellPrice: 21, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":25} as ItemRequirements, description: "Маска «Плавильщик». Доступно с уровня 25." },
  { id: 'gear_furnace_chest', name: "Кираса «Плавильщик»", kind: 'armor', slot: 'chest', armor: {"2":11} as Partial<ArmorByZone>, price: 120, sellPrice: 42, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":25} as ItemRequirements, description: "Кираса «Плавильщик». Доступно с уровня 25." },
  { id: 'gear_furnace_waist', name: "Пояс «Плавильщик»", kind: 'armor', slot: 'waist', armor: {"3":10} as Partial<ArmorByZone>, price: 60, sellPrice: 21, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":25} as ItemRequirements, description: "Пояс «Плавильщик». Доступно с уровня 25." },
  { id: 'gear_furnace_legs', name: "Поножи «Плавильщик»", kind: 'armor', slot: 'legs', armor: {"4":10} as Partial<ArmorByZone>, price: 60, sellPrice: 21, durability: 100, maxDurability: 100, quality: 3, requirements: {"level":25} as ItemRequirements, description: "Поножи «Плавильщик». Доступно с уровня 25." },
  { id: 'gear_sun_weapon', name: "Винтовка «Зенит»", kind: 'weapon', slot: 'weapon', weaponClass: 'rifle', damageMin: 11, damageMax: 15, bonuses: { strength: 3, parryChance: 0.05 } as ItemBonus, price: 198, sellPrice: 69, durability: 100, maxDurability: 100, quality: 4, requirements: {"level":28} as ItemRequirements, description: "Винтовка «Зенит». Доступно с уровня 28." },
  { id: 'gear_sun_shield', name: "Щит «Гелиос»", kind: 'shield', slot: 'shield', armor: {"2":11,"3":1} as Partial<ArmorByZone>, price: 132, sellPrice: 46, durability: 100, maxDurability: 100, quality: 4, requirements: {"level":28} as ItemRequirements, description: "Щит «Гелиос». Доступно с уровня 28." },
  { id: 'gear_sun_head', name: "Шлем «Гелиос»", kind: 'armor', slot: 'head', armor: {"1":11} as Partial<ArmorByZone>, price: 66, sellPrice: 23, durability: 100, maxDurability: 100, quality: 4, requirements: {"level":28} as ItemRequirements, description: "Шлем «Гелиос». Доступно с уровня 28." },
  { id: 'gear_sun_chest', name: "Кираса «Гелиос»", kind: 'armor', slot: 'chest', armor: {"2":12} as Partial<ArmorByZone>, price: 132, sellPrice: 46, durability: 100, maxDurability: 100, quality: 4, requirements: {"level":28} as ItemRequirements, description: "Кираса «Гелиос». Доступно с уровня 28." },
  { id: 'gear_sun_waist', name: "Пояс «Гелиос»", kind: 'armor', slot: 'waist', armor: {"3":11} as Partial<ArmorByZone>, price: 66, sellPrice: 23, durability: 100, maxDurability: 100, quality: 4, requirements: {"level":28} as ItemRequirements, description: "Пояс «Гелиос». Доступно с уровня 28." },
  { id: 'gear_sun_legs', name: "Поножи «Гелиос»", kind: 'armor', slot: 'legs', armor: {"4":11} as Partial<ArmorByZone>, price: 66, sellPrice: 23, durability: 100, maxDurability: 100, quality: 4, requirements: {"level":28} as ItemRequirements, description: "Поножи «Гелиос». Доступно с уровня 28." },
];

/** Все 78 предметов мира: 26 старых (без изменений) и 52 новых. */
export const WORLD21_ITEMS: ItemDef[] = [...LEGACY_ITEMS, ...NEW_WORLD_ITEMS];

export const WORLD21_ITEM_BY_ID: Record<string, ItemDef> = Object.fromEntries(
  WORLD21_ITEMS.map((item) => [item.id, item]),
);

export function getWorldItemDef(id: string): ItemDef | undefined {
  return WORLD21_ITEM_BY_ID[id];
}

/** Десять серий по шесть слотов. Звёздочка в проекте = старый ID (он остаётся без изменений). */
export const WORLD21_SERIES: WorldItemSeries[] = [
  { id: 'dozor', title: 'Дозор', minLevel: 1, maxLevel: 3, priceSum: 100, sellers: ['npc_scavenger'],
    itemIds: ['w_rusty_pistol', 's_scrap_shield', 'h_dust_helmet', 'c_padded_vest', 'b_scrap_belt', 'l_knee_pads'] },
  { id: 'sborshchik', title: 'Сборщик', minLevel: 4, maxLevel: 6, priceSum: 156, sellers: ['npc_scavenger'],
    itemIds: ['w_sawed_shotgun', 'gear_scrap_shield', 'gear_scrap_head', 'gear_scrap_chest', 'gear_scrap_waist', 'gear_scrap_legs'] },
  { id: 'karavan', title: 'Караван', minLevel: 7, maxLevel: 9, priceSum: 200, sellers: ['npc_scavenger', 'npc_levko'],
    itemIds: ['w_survivor_rifle', 'gear_caravan_shield', 'gear_caravan_head', 'gear_caravan_chest', 'gear_caravan_waist', 'gear_caravan_legs'] },
  { id: 'rassol', title: 'Рассол', minLevel: 10, maxLevel: 12, priceSum: 300, sellers: ['npc_scavenger', 'npc_levko'],
    itemIds: ['gear_brine_weapon', 'gear_brine_shield', 'gear_brine_head', 'gear_brine_chest', 'gear_brine_waist', 'gear_brine_legs'] },
  { id: 'kontrabanda', title: 'Контрабанда', minLevel: 13, maxLevel: 15, priceSum: 360, sellers: ['npc_levko'],
    itemIds: ['gear_cargo_weapon', 'gear_cargo_shield', 'gear_cargo_head', 'gear_cargo_chest', 'gear_cargo_waist', 'gear_cargo_legs'] },
  { id: 'steklo', title: 'Стекло', minLevel: 16, maxLevel: 18, priceSum: 420, sellers: ['npc_levko', 'npc_iva'],
    itemIds: ['gear_glass_weapon', 'gear_glass_shield', 'gear_glass_head', 'gear_glass_chest', 'gear_glass_waist', 'gear_glass_legs'] },
  { id: 'shlak', title: 'Шлак', minLevel: 19, maxLevel: 21, priceSum: 480, sellers: ['npc_levko', 'npc_iva'],
    itemIds: ['gear_slag_weapon', 'gear_slag_shield', 'gear_slag_head', 'gear_slag_chest', 'gear_slag_waist', 'gear_slag_legs'] },
  { id: 'prokat', title: 'Прокат', minLevel: 22, maxLevel: 24, priceSum: 540, sellers: ['npc_iva'],
    itemIds: ['gear_roll_weapon', 'gear_roll_shield', 'gear_roll_head', 'gear_roll_chest', 'gear_roll_waist', 'gear_roll_legs'] },
  { id: 'plavilshchik', title: 'Плавильщик', minLevel: 25, maxLevel: 27, priceSum: 600, sellers: ['npc_iva'],
    itemIds: ['gear_furnace_weapon', 'gear_furnace_shield', 'gear_furnace_head', 'gear_furnace_chest', 'gear_furnace_waist', 'gear_furnace_legs'] },
  { id: 'gelios', title: 'Гелиос', minLevel: 28, maxLevel: 30, priceSum: 660, sellers: ['npc_iva'],
    itemIds: ['gear_sun_weapon', 'gear_sun_shield', 'gear_sun_head', 'gear_sun_chest', 'gear_sun_waist', 'gear_sun_legs'] },
];

export const WORLD21_SERIES_BY_ID: Record<string, WorldItemSeries> = Object.fromEntries(
  WORLD21_SERIES.map((series) => [series.id, series]),
);

/** Серия, в диапазон которой входит уровень (для трофея босса). */
export function worldSeriesForLevel(level: number): WorldItemSeries | undefined {
  return WORLD21_SERIES.find((series) => level >= series.minLevel && level <= series.maxLevel);
}

/** Базовые старые товары лавок; серии добавляются по уровню героя. */
export const WORLD21_SHOP_BASE: Record<string, string[]> = {
  npc_scavenger: [
    'w_sawed_shotgun', 'w_patrol_revolver', 'w_assault_rifle', 'w_survivor_rifle', 'w_shadow_sniper',
    'h_army_helmet', 'h_dust_helmet', 'b_heavy_belt', 'l_combat_greaves', 's_scrap_shield',
    'p_small_stim', 'p_field_medkit', 'p_antirad',
  ],
  npc_levko: ['w_heavy_crossbow', 'c_chain_vest', 'p_small_stim', 'p_field_medkit', 'p_antirad'],
  npc_iva: ['p_small_stim', 'p_field_medkit', 'p_antirad'],
};

/**
 * Ассортимент лавки: базовые старые товары + серии, где лавка указана продавцом
 * и уровень начала серии уже достигнут. Требования уровня предмета проверяет покупка/экипировка.
 */
export function worldShopStock(npcId: string, level: number): string[] {
  const ids = [...(WORLD21_SHOP_BASE[npcId] ?? [])];
  for (const series of WORLD21_SERIES) {
    if (!series.sellers.includes(npcId)) continue;
    if (series.minLevel > level) continue;
    for (const id of series.itemIds) ids.push(id);
  }
  return [...new Set(ids)];
}
