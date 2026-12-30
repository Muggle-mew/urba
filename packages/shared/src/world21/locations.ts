// #21: 12 узлов мира (3 города + 9 внешних локаций), 11 дорог.
// Координаты mapX/mapY — локальные для карты региона (проценты контейнера).
import type { CityDef, LocationDef } from '../types';
import type { WorldRegionDef, WorldRegionId } from './types';

const BG = (id: string) => ({
  landscape: `assets/bg/${id}_landscape.webp`,
  portrait: `assets/bg/${id}_portrait.webp`,
});

export const WORLD21_REGIONS: WorldRegionDef[] = [
  {
    id: 'ostrog', name: 'Острог', title: 'Острог · 1–10', levelRange: [1, 10], cityId: 'city_ostrog',
    description: 'Убежище 12, Свалка, Руины Старого города и Мёртвый лес. Отсюда начинается путь героя.',
    locationIds: ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest'],
  },
  {
    id: 'salt', name: 'Соль', title: 'Соль · 10–20', levelRange: [10, 20], cityId: 'city_salt',
    description: 'Соляной тракт, порт Соль, Химическая пойма и Стеклянная пустошь. Торговля, контрабанда и пробы воды.',
    locationIds: ['loc_salt_tract', 'loc_salt', 'loc_chem_floodplain', 'loc_glass_waste'],
  },
  {
    id: 'kuznya', name: 'Кузня', title: 'Кузня · 20–30', levelRange: [20, 30], cityId: 'city_kuznya',
    description: 'Шлаковые холмы, город-завод Кузня, Ржавое поле и Котлован. Здесь стоит Завод и вход в Глубинный разлом.',
    locationIds: ['loc_slag_hills', 'loc_kuznya', 'loc_rust_field', 'loc_pit'],
  },
];

export const WORLD21_REGION_BY_ID: Record<WorldRegionId, WorldRegionDef> = Object.fromEntries(
  WORLD21_REGIONS.map((region) => [region.id, region]),
) as Record<WorldRegionId, WorldRegionDef>;

export const WORLD21_LOCATIONS: LocationDef[] = [
  // ---------- Острог ----------
  {
    id: 'loc_shelter12', region: 'ostrog', cityId: 'city_ostrog', nodeKind: 'city',
    name: 'Убежище 12', levelRange: [1, 10],
    backgrounds: BG('loc_shelter12'),
    description:
      'Убежище 12 — сердце Острога: бетонные стены, фильтры воздуха и вечный гул генераторов. Здесь торгует Скупщик Грэм и ждёт поручений Смотритель Мирон. За гермозатвором начинается пустошь.',
    background:
      'radial-gradient(circle at 20% 15%, rgba(255, 200, 120, 0.25), transparent 45%), radial-gradient(circle at 80% 80%, rgba(90, 130, 90, 0.35), transparent 55%), linear-gradient(160deg, #1a2230 0%, #0d1118 55%, #17110c 100%)',
    enemies: ['en_raider'],
    neighbors: [{ id: 'loc_dump', seconds: 10 }],
    buildingIds: ['bld_barracks', 'bld_depot', 'bld_workshop'],
    npcs: ['npc_scavenger', 'npc_overseer', 'npc_rep_ustav'],
    mapX: 50, mapY: 15,
  },
  {
    id: 'loc_dump', region: 'ostrog', nodeKind: 'wild',
    name: 'Свалка', levelRange: [1, 8],
    backgrounds: BG('loc_dump'),
    description:
      'Горы ржавого металла и токсичного пластика. Здесь начинается Пепелище, а для новичка всегда найдётся крыса 1-го уровня.',
    background:
      'radial-gradient(circle at 75% 25%, rgba(200, 150, 90, 0.22), transparent 50%), radial-gradient(circle at 20% 80%, rgba(110, 80, 50, 0.4), transparent 55%), linear-gradient(155deg, #211a12 0%, #120e0a 55%, #1a1410 100%)',
    enemies: ['en_rad_rat', 'en_raider', 'en_drone_guard'],
    neighbors: [{ id: 'loc_shelter12', seconds: 10 }, { id: 'loc_old_city_ruins', seconds: 20 }],
    buildingIds: [],
    npcs: [],
    dungeonIds: ['dungeon_ashfield'],
    mapX: 25, mapY: 42,
  },
  {
    id: 'loc_old_city_ruins', region: 'ostrog', nodeKind: 'wild',
    name: 'Руины Старого города', levelRange: [1, 10],
    backgrounds: BG('loc_old_city_ruins'),
    description:
      'Развалины домов двадцать первого века, поглощённые ржавчиной. Под бетонными плитами прячется Бункер, а в тени бродит Псионик. Здесь же ждёт Собиратель Кремень из Осколков.',
    background:
      'radial-gradient(circle at 30% 30%, rgba(180, 120, 220, 0.22), transparent 50%), radial-gradient(circle at 85% 70%, rgba(120, 60, 160, 0.3), transparent 55%), linear-gradient(170deg, #1a1424 0%, #0c0a12 60%, #16101c 100%)',
    enemies: ['en_rad_rat', 'en_raider', 'en_drone_guard', 'en_chem_zombie'],
    neighbors: [{ id: 'loc_dump', seconds: 20 }, { id: 'loc_dead_forest', seconds: 20 }],
    buildingIds: ['bld_bunker_entrance'],
    npcs: ['npc_rep_oskolki'],
    dungeonIds: ['dungeon_bunker'],
    mapX: 50, mapY: 68,
  },
  {
    id: 'loc_dead_forest', region: 'ostrog', nodeKind: 'wild',
    name: 'Мёртвый лес', levelRange: [1, 10],
    backgrounds: BG('loc_dead_forest'),
    description:
      'Чёрные стволы без листвы и пост медика Веды. Отсюда начинается Соляной тракт — но только для тех, у кого есть водяная печать и 10-й уровень.',
    background:
      'radial-gradient(circle at 30% 25%, rgba(80, 120, 80, 0.25), transparent 50%), radial-gradient(circle at 80% 80%, rgba(40, 60, 40, 0.35), transparent 55%), linear-gradient(160deg, #121a14 0%, #0a0f0b 60%, #141410 100%)',
    enemies: ['en_raider', 'en_drone_guard', 'en_chem_zombie'],
    neighbors: [
      { id: 'loc_old_city_ruins', seconds: 20 },
      { id: 'loc_salt_tract', seconds: 20, requires: { permits: ['salt'], minLevel: 10 } },
    ],
    buildingIds: ['bld_medpost'],
    npcs: ['npc_medic'],
    mapX: 78, mapY: 42,
  },

  // ---------- Соль ----------
  {
    id: 'loc_salt_tract', region: 'salt', nodeKind: 'wild',
    name: 'Соляной тракт', levelRange: [10, 18],
    backgrounds: BG('loc_salt_tract'),
    description:
      'Древняя дорога, белеющая солью. По ней в Соль везут контрабанду; здесь ждёт Вольная Искра из Анархии.',
    background:
      'radial-gradient(circle at 25% 20%, rgba(220, 225, 235, 0.2), transparent 50%), radial-gradient(circle at 80% 80%, rgba(130, 130, 140, 0.3), transparent 55%), linear-gradient(160deg, #1b1e24 0%, #0d0f13 60%, #17191e 100%)',
    enemies: ['en_drone_guard', 'en_scavenger', 'en_chem_zombie'],
    neighbors: [{ id: 'loc_dead_forest', seconds: 20 }, { id: 'loc_salt', seconds: 20 }],
    buildingIds: [],
    npcs: ['npc_rep_anarhiya'],
    mapX: 16, mapY: 55,
  },
  {
    id: 'loc_salt', region: 'salt', cityId: 'city_salt', nodeKind: 'city',
    name: 'Соль', levelRange: [10, 20],
    backgrounds: BG('loc_salt'),
    description:
      'Порт на дне высохшего моря. Торговля, контрабанда, наёмники и солевые бароны. В городе ждут Рада, Левко и Нира, а под пристанью шумят Соляные шахты.',
    background:
      'radial-gradient(circle at 25% 25%, rgba(150, 190, 220, 0.22), transparent 50%), radial-gradient(circle at 85% 75%, rgba(60, 80, 110, 0.35), transparent 55%), linear-gradient(165deg, #121a26 0%, #0a0e16 60%, #171420 100%)',
    enemies: ['en_drone_guard', 'en_psionic'],
    neighbors: [{ id: 'loc_salt_tract', seconds: 20 }, { id: 'loc_chem_floodplain', seconds: 20 }],
    buildingIds: ['bld_salt_port', 'bld_salt_market', 'bld_salt_water'],
    npcs: ['npc_rada', 'npc_levko', 'npc_nira', 'npc_rep_pepel'],
    dungeonIds: ['dungeon_salt_mines'],
    mapX: 50, mapY: 20,
  },
  {
    id: 'loc_chem_floodplain', region: 'salt', nodeKind: 'wild',
    name: 'Химическая пойма', levelRange: [10, 20],
    backgrounds: BG('loc_chem_floodplain'),
    description:
      'Отравленные ручьи и заводи с химическими зомби. Здесь берут пробы воды для Ниры и охотятся на падальщиков.',
    background:
      'radial-gradient(circle at 70% 25%, rgba(120, 200, 100, 0.22), transparent 50%), radial-gradient(circle at 20% 80%, rgba(80, 100, 40, 0.35), transparent 55%), linear-gradient(150deg, #141d10 0%, #0a1008 55%, #141910 100%)',
    enemies: ['en_drone_guard', 'en_scavenger', 'en_chem_zombie', 'en_psionic'],
    neighbors: [{ id: 'loc_salt', seconds: 20 }, { id: 'loc_glass_waste', seconds: 20 }],
    buildingIds: [],
    npcs: [],
    mapX: 52, mapY: 76,
  },
  {
    id: 'loc_glass_waste', region: 'salt', nodeKind: 'wild',
    name: 'Стеклянная пустошь', levelRange: [12, 20],
    backgrounds: BG('loc_glass_waste'),
    description:
      'Оплавленная земля после «Стеклянной ночи». Здесь стоит маяк и пост, где сверяют груз для литейной. Дальше — Шлаковые холмы, но нужны оба допуска и 20-й уровень.',
    background:
      'radial-gradient(circle at 50% 20%, rgba(180, 220, 255, 0.2), transparent 50%), radial-gradient(circle at 80% 80%, rgba(80, 90, 110, 0.35), transparent 55%), linear-gradient(160deg, #161c26 0%, #0b0f16 60%, #171a20 100%)',
    enemies: ['en_scavenger', 'en_chem_zombie', 'en_psionic'],
    neighbors: [
      { id: 'loc_chem_floodplain', seconds: 20 },
      { id: 'loc_slag_hills', seconds: 20, requires: { permits: ['salt', 'kuznya'], minLevel: 20 } },
    ],
    buildingIds: ['bld_glass_lighthouse', 'bld_glass_post'],
    npcs: [],
    mapX: 86, mapY: 52,
  },

  // ---------- Кузня ----------
  {
    id: 'loc_slag_hills', region: 'kuznya', nodeKind: 'wild',
    name: 'Шлаковые холмы', levelRange: [20, 28],
    backgrounds: BG('loc_slag_hills'),
    description:
      'Серые терриконы и брошенная техника. Здесь ищут остывший караван и осматривают старые остовы.',
    background:
      'radial-gradient(circle at 30% 20%, rgba(200, 160, 110, 0.22), transparent 50%), radial-gradient(circle at 80% 80%, rgba(100, 80, 60, 0.35), transparent 55%), linear-gradient(160deg, #1f1b16 0%, #100e0b 60%, #191510 100%)',
    enemies: ['en_raider', 'en_sec_turret', 'en_welder'],
    neighbors: [{ id: 'loc_glass_waste', seconds: 20 }, { id: 'loc_kuznya', seconds: 20 }],
    buildingIds: [],
    npcs: [],
    mapX: 16, mapY: 55,
  },
  {
    id: 'loc_kuznya', region: 'kuznya', cityId: 'city_kuznya', nodeKind: 'city',
    name: 'Кузня', levelRange: [20, 30],
    backgrounds: BG('loc_kuznya'),
    description:
      'Город-завод: дым, жар, тяжёлый труд, импланты и кибернетика. Здесь ждут Мастер Клим и торговка Ива, а под цехами работает старый Завод.',
    background:
      'radial-gradient(circle at 70% 20%, rgba(240, 130, 60, 0.28), transparent 50%), radial-gradient(circle at 15% 85%, rgba(120, 60, 30, 0.4), transparent 60%), linear-gradient(150deg, #201410 0%, #120b09 55%, #1c1210 100%)',
    enemies: ['en_sec_turret', 'en_psionic'],
    neighbors: [{ id: 'loc_slag_hills', seconds: 20 }, { id: 'loc_rust_field', seconds: 20 }],
    buildingIds: ['bld_kuznya_gate', 'bld_kuznya_shop'],
    npcs: ['npc_rep_kontur', 'npc_klim', 'npc_iva'],
    dungeonIds: ['dungeon_factory'],
    mapX: 42, mapY: 18,
  },
  {
    id: 'loc_rust_field', region: 'kuznya', nodeKind: 'wild',
    name: 'Ржавое поле', levelRange: [20, 30],
    backgrounds: BG('loc_rust_field'),
    description:
      'Поле брошенной техники. Турели охраняют диспетчерскую и старые машины; здесь же лежит путь к Котловану.',
    background:
      'radial-gradient(circle at 70% 25%, rgba(190, 120, 60, 0.25), transparent 50%), radial-gradient(circle at 15% 85%, rgba(100, 70, 40, 0.4), transparent 60%), linear-gradient(150deg, #1e1710 0%, #0f0c08 55%, #1a130d 100%)',
    enemies: ['en_raider', 'en_sec_turret', 'en_welder', 'en_psionic'],
    neighbors: [{ id: 'loc_kuznya', seconds: 20 }, { id: 'loc_pit', seconds: 20 }],
    buildingIds: ['bld_rust_dispatch'],
    npcs: [],
    mapX: 52, mapY: 72,
  },
  {
    id: 'loc_pit', region: 'kuznya', nodeKind: 'wild',
    name: 'Котлован', levelRange: [22, 30],
    backgrounds: BG('loc_pit'),
    description:
      'Дно старого карьера и вход в Глубинный разлом. Здесь можно поставить приёмник и услышать частоту «Гелиоса».',
    background:
      'radial-gradient(circle at 50% 25%, rgba(160, 90, 200, 0.25), transparent 50%), radial-gradient(circle at 80% 80%, rgba(60, 40, 80, 0.4), transparent 55%), linear-gradient(160deg, #18121f 0%, #0c0911 60%, #17121c 100%)',
    enemies: ['en_sec_turret', 'en_welder', 'en_psionic'],
    neighbors: [{ id: 'loc_rust_field', seconds: 20 }],
    buildingIds: ['bld_pit_entrance'],
    npcs: [],
    dungeonIds: ['dungeon_abyss'],
    mapX: 82, mapY: 55,
  },
];

export const WORLD21_LOCATION_BY_ID: Record<string, LocationDef> = Object.fromEntries(
  WORLD21_LOCATIONS.map((loc) => [loc.id, loc]),
);

export const WORLD21_CITIES: CityDef[] = [
  {
    id: 'city_ostrog', region: 'ostrog', name: 'Острог', levelRange: [1, 10],
    hubLocationId: 'loc_shelter12',
    locationIds: ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest'],
    dungeonIds: ['dungeon_ashfield', 'dungeon_bunker'],
    mapX: 25, mapY: 50,
    backgrounds: BG('city_ostrog'),
    description:
      'Укреплённый форпост на краю пустоши. Здесь Убежище 12, Свалка, Руины Старого города и Мёртвый лес. Военные держат порядок, а на складах хватает простого оружия.',
    background:
      'radial-gradient(circle at 30% 20%, rgba(120, 160, 140, 0.25), transparent 50%), radial-gradient(circle at 80% 80%, rgba(90, 110, 90, 0.3), transparent 55%), linear-gradient(160deg, #16211f 0%, #0a1110 60%, #1a1510 100%)',
  },
  {
    id: 'city_salt', region: 'salt', name: 'Соль', levelRange: [10, 20],
    hubLocationId: 'loc_salt',
    locationIds: ['loc_salt_tract', 'loc_salt', 'loc_chem_floodplain', 'loc_glass_waste'],
    dungeonIds: ['dungeon_salt_mines'],
    mapX: 50, mapY: 50,
    backgrounds: BG('city_salt'),
    description:
      'Торговый порт на высохшем море. Контрабанда, наёмники и средний тир снаряжения. Отсюда начинается Соляной тракт; под городом работают Соляные шахты.',
    background:
      'radial-gradient(circle at 25% 25%, rgba(150, 190, 220, 0.22), transparent 50%), radial-gradient(circle at 85% 75%, rgba(60, 80, 110, 0.35), transparent 55%), linear-gradient(165deg, #121a26 0%, #0a0e16 60%, #171420 100%)',
  },
  {
    id: 'city_kuznya', region: 'kuznya', name: 'Кузня', levelRange: [20, 30],
    hubLocationId: 'loc_kuznya',
    locationIds: ['loc_slag_hills', 'loc_kuznya', 'loc_rust_field', 'loc_pit'],
    dungeonIds: ['dungeon_factory', 'dungeon_abyss'],
    mapX: 75, mapY: 50,
    backgrounds: BG('city_kuznya'),
    description:
      'Промышленный город-завод. Металлургия, кибернетика, импланты и тяжёлое оружие. Дым закрывает небо, а под цехами работает старый Завод.',
    background:
      'radial-gradient(circle at 70% 20%, rgba(240, 130, 60, 0.28), transparent 50%), radial-gradient(circle at 15% 85%, rgba(120, 60, 30, 0.4), transparent 60%), linear-gradient(150deg, #201410 0%, #120b09 55%, #1c1210 100%)',
  },
];

export const WORLD21_CITY_BY_ID: Record<string, CityDef> = Object.fromEntries(
  WORLD21_CITIES.map((city) => [city.id, city]),
);

/** Узлы региона в порядке маршрута (из WorldRegionDef). */
export function worldRegionLocationIds(region: WorldRegionId): string[] {
  return WORLD21_REGION_BY_ID[region]?.locationIds ?? [];
}
