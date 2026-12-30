// Локации URBA. 3 города + 9 трактов между ними (треугольник) + 1 внутренняя локация Острога.
// Координаты mapX/mapY — проценты (центр спрайта на карте мира), кроме nodeKind 'inner' (только экран города).
// Стоимость перехода в секундах (допущение). Уровневые диапазоны — из ТЗ этапа A.
import type { LocationDef } from '../types';

export const LOCATIONS: LocationDef[] = [
  // ---------- Острог ----------
  {
    id: 'loc_shelter12',
    backgrounds: { landscape: 'assets/bg/loc_shelter12_landscape.webp', portrait: 'assets/bg/loc_shelter12_portrait.webp' },
    name: 'Убежище 12',
    description:
      'Убежище 12 — сердце Острога: бетонные стены, фильтры воздуха и вечный гул генераторов. Здесь торгует Скупщик Грэм и ждёт поручений Смотритель Мирон. За гермозатвором начинается пустошь.',
    background:
      'radial-gradient(circle at 20% 15%, rgba(255, 200, 120, 0.25), transparent 45%), radial-gradient(circle at 80% 80%, rgba(90, 130, 90, 0.35), transparent 55%), linear-gradient(160deg, #1a2230 0%, #0d1118 55%, #17110c 100%)',
    enemies: ['en_raider'],
    neighbors: [
      { id: 'loc_old_city_ruins', seconds: 10 },
      { id: 'loc_dump', seconds: 20 },
      { id: 'loc_rust_field', seconds: 20 },
    ],
    buildingIds: ['bld_barracks', 'bld_depot', 'bld_workshop'],
    npcs: ['npc_scavenger', 'npc_overseer', 'npc_rep_ustav'],
    levelRange: [1, 8],
    cityId: 'city_ostrog',
    mapX: 50,
    mapY: 18,
    nodeKind: 'city',
  },
  {
    id: 'loc_old_city_ruins',
    backgrounds: { landscape: 'assets/bg/loc_old_city_ruins_landscape.webp', portrait: 'assets/bg/loc_old_city_ruins_portrait.webp' },
    name: 'Руины Старого города',
    description:
      'Развалины домов двадцать первого века, поглощённые ржавчиной и плющом. Под бетонными плитами прячется бункер, а в тени бродит Псионик.',
    background:
      'radial-gradient(circle at 30% 30%, rgba(180, 120, 220, 0.22), transparent 50%), radial-gradient(circle at 85% 70%, rgba(120, 60, 160, 0.3), transparent 55%), linear-gradient(170deg, #1a1424 0%, #0c0a12 60%, #16101c 100%)',
    enemies: ['en_psionic'],
    neighbors: [{ id: 'loc_shelter12', seconds: 10 }],
    buildingIds: ['bld_bunker_entrance'],
    npcs: ['npc_rep_oskolki'],
    levelRange: [1, 5],
    cityId: 'city_ostrog',
    dungeonIds: ['dungeon_bunker'],
    mapX: 38,
    mapY: 22,
    nodeKind: 'inner',
  },

  // ---------- Острог → Соль ----------
  {
    id: 'loc_dump',
    backgrounds: { landscape: 'assets/bg/loc_dump_landscape.webp', portrait: 'assets/bg/loc_dump_portrait.webp' },
    name: 'Свалка',
    description:
      'Горы ржавого металла и токсичного пластика. Рейдеры устроили здесь засады на караваны, идущие из Острога в Соль.',
    background:
      'radial-gradient(circle at 75% 25%, rgba(200, 150, 90, 0.22), transparent 50%), radial-gradient(circle at 20% 80%, rgba(110, 80, 50, 0.4), transparent 55%), linear-gradient(155deg, #211a12 0%, #120e0a 55%, #1a1410 100%)',
    enemies: ['en_raider'],
    neighbors: [
      { id: 'loc_shelter12', seconds: 20 },
      { id: 'loc_ashfield', seconds: 25 },
    ],
    buildingIds: [],
    npcs: [],
    levelRange: [3, 5],
    mapX: 40.5,
    mapY: 34.5,
    nodeKind: 'wild',
  },
  {
    id: 'loc_ashfield',
    backgrounds: { landscape: 'assets/bg/loc_ashfield_landscape.webp', portrait: 'assets/bg/loc_ashfield_portrait.webp' },
    name: 'Пепелище',
    description:
      'Выжженная земля, покрытая серым пеплом. Среди обугленных остовов домов патрулируют Дроны-стражи.',
    background:
      'radial-gradient(circle at 65% 20%, rgba(220, 110, 60, 0.25), transparent 50%), radial-gradient(circle at 15% 85%, rgba(90, 60, 45, 0.45), transparent 60%), linear-gradient(150deg, #1f1714 0%, #100c0a 55%, #1a1412 100%)',
    enemies: ['en_drone_guard'],
    neighbors: [
      { id: 'loc_dump', seconds: 25 },
      { id: 'loc_salt_tract', seconds: 25 },
    ],
    buildingIds: [],
    npcs: [],
    levelRange: [5, 7],
    mapX: 31,
    mapY: 51,
    nodeKind: 'wild',
  },
  {
    id: 'loc_salt_tract',
    backgrounds: { landscape: 'assets/bg/loc_salt_tract_landscape.webp', portrait: 'assets/bg/loc_salt_tract_portrait.webp' },
    name: 'Соляной тракт',
    description:
      'Древняя дорога, белеющая солью. По ней в Соль везут контрабанду — и охраняют её дроны и наёмные мутанты.',
    background:
      'radial-gradient(circle at 25% 20%, rgba(220, 225, 235, 0.2), transparent 50%), radial-gradient(circle at 80% 80%, rgba(130, 130, 140, 0.3), transparent 55%), linear-gradient(160deg, #1b1e24 0%, #0d0f13 60%, #17191e 100%)',
    enemies: ['en_drone_guard', 'en_psionic'],
    neighbors: [
      { id: 'loc_ashfield', seconds: 25 },
      { id: 'loc_salt', seconds: 20 },
    ],
    buildingIds: [],
    npcs: ['npc_rep_anarhiya'],
    levelRange: [7, 9],
    mapX: 21.5,
    mapY: 67.5,
    nodeKind: 'wild',
  },

  // ---------- Острог → Кузня ----------
  {
    id: 'loc_rust_field',
    backgrounds: { landscape: 'assets/bg/loc_rust_field_landscape.webp', portrait: 'assets/bg/loc_rust_field_portrait.webp' },
    name: 'Ржавое поле',
    description:
      'Поле брошенной техники, утонувшей в ржавчине. По ночам здесь воют дроны и шакалят рейдеры.',
    background:
      'radial-gradient(circle at 70% 25%, rgba(190, 120, 60, 0.25), transparent 50%), radial-gradient(circle at 15% 85%, rgba(100, 70, 40, 0.4), transparent 60%), linear-gradient(150deg, #1e1710 0%, #0f0c08 55%, #1a130d 100%)',
    enemies: ['en_raider', 'en_drone_guard'],
    neighbors: [
      { id: 'loc_shelter12', seconds: 20 },
      { id: 'loc_dead_forest', seconds: 25 },
    ],
    buildingIds: [],
    npcs: [],
    levelRange: [3, 5],
    mapX: 59.5,
    mapY: 34.5,
    nodeKind: 'wild',
  },
  {
    id: 'loc_dead_forest',
    backgrounds: { landscape: 'assets/bg/loc_dead_forest_landscape.webp', portrait: 'assets/bg/loc_dead_forest_portrait.webp' },
    name: 'Мёртвый лес',
    description:
      'Мёртвые стволы без коры, пропитанные химикатами. В старой лесоповалке держит пост медик Веда, а между деревьями кружат Дроны-стражи.',
    background:
      'radial-gradient(circle at 70% 20%, rgba(140, 190, 120, 0.2), transparent 50%), radial-gradient(circle at 15% 85%, rgba(40, 90, 60, 0.45), transparent 60%), linear-gradient(150deg, #0f1c17 0%, #09120e 55%, #131a10 100%)',
    enemies: ['en_drone_guard'],
    neighbors: [
      { id: 'loc_slag_hills', seconds: 25 },
      { id: 'loc_rust_field', seconds: 25 },
    ],
    buildingIds: ['bld_medpost'],
    npcs: ['npc_medic'],
    levelRange: [5, 7],
    mapX: 69,
    mapY:  51,
    nodeKind: 'wild',
  },
  {
    id: 'loc_slag_hills',
    backgrounds: { landscape: 'assets/bg/loc_slag_hills_landscape.webp', portrait: 'assets/bg/loc_slag_hills_portrait.webp' },
    name: 'Шлаковые холмы',
    description:
      'Холмы из застывшего шлака. В трещинах мерцают угли, а из тумана выходят стальные сторожа.',
    background:
      'radial-gradient(circle at 60% 20%, rgba(240, 130, 60, 0.28), transparent 50%), radial-gradient(circle at 20% 85%, rgba(90, 50, 35, 0.5), transparent 60%), linear-gradient(150deg, #1c1411 0%, #0f0b09 55%, #181210 100%)',
    enemies: ['en_sec_turret', 'en_drone_guard'],
    neighbors: [
      { id: 'loc_dead_forest', seconds: 25 },
      { id: 'loc_kuznya', seconds: 20 },
    ],
    buildingIds: [],
    npcs: [],
    levelRange: [7, 9],
    mapX: 78.5,
    mapY: 67.5,
    nodeKind: 'wild',
  },

  // ---------- Соль → Кузня ----------
  {
    id: 'loc_chem_floodplain',
    backgrounds: { landscape: 'assets/bg/loc_chem_floodplain_landscape.webp', portrait: 'assets/bg/loc_chem_floodplain_portrait.webp' },
    name: 'Химическая пойма',
    description:
      'Ядовитые разливы и ржавые трубы. Воздух здесь густой и сладковатый — дышать без фильтра нельзя.',
    background:
      'radial-gradient(circle at 30% 25%, rgba(160, 220, 90, 0.22), transparent 50%), radial-gradient(circle at 80% 75%, rgba(60, 100, 70, 0.45), transparent 55%), linear-gradient(160deg, #14201a 0%, #0a110d 60%, #161c10 100%)',
    enemies: ['en_psionic', 'en_sec_turret'],
    neighbors: [
      { id: 'loc_salt', seconds: 25 },
      { id: 'loc_glass_waste', seconds: 25 },
    ],
    buildingIds: [],
    npcs: [],
    levelRange: [12, 14],
    mapX: 31,
    mapY: 84,
    nodeKind: 'wild',
  },
  {
    id: 'loc_glass_waste',
    backgrounds: { landscape: 'assets/bg/loc_glass_waste_landscape.webp', portrait: 'assets/bg/loc_glass_waste_portrait.webp' },
    name: 'Стеклянная пустошь',
    description:
      'Песок, спёкшийся в стекло после древнего удара. Отражения в нём порой движутся сами.',
    background:
      'radial-gradient(circle at 30% 20%, rgba(190, 220, 240, 0.25), transparent 50%), radial-gradient(circle at 80% 80%, rgba(110, 140, 160, 0.35), transparent 55%), linear-gradient(165deg, #182026 0%, #0c1116 60%, #161c20 100%)',
    enemies: ['en_psionic', 'en_sec_turret'],
    neighbors: [
      { id: 'loc_chem_floodplain', seconds: 25 },
      { id: 'loc_pit', seconds: 25 },
    ],
    buildingIds: [],
    npcs: [],
    levelRange: [14, 16],
    mapX: 50,
    mapY: 84,
    nodeKind: 'wild',
  },
  {
    id: 'loc_pit',
    backgrounds: { landscape: 'assets/bg/loc_pit_landscape.webp', portrait: 'assets/bg/loc_pit_portrait.webp' },
    name: 'Котлован',
    description:
      'Гигантская воронка, уходящая вглубь земли. На дне зияет Глубинный разлом — самое опасное подземелье пустоши.',
    background:
      'radial-gradient(circle at 50% 20%, rgba(180, 120, 220, 0.24), transparent 50%), radial-gradient(circle at 50% 90%, rgba(40, 20, 60, 0.6), transparent 65%), linear-gradient(170deg, #16111c 0%, #0a0810 60%, #120d18 100%)',
    enemies: ['en_sec_turret', 'en_psionic'],
    neighbors: [
      { id: 'loc_glass_waste', seconds: 25 },
      { id: 'loc_kuznya', seconds: 20 },
    ],
    buildingIds: ['bld_abyss_gate'],
    npcs: [],
    levelRange: [16, 18],
    dungeonIds: ['dungeon_abyss'],
    mapX: 69,
    mapY: 84,
    nodeKind: 'wild',
  },

  // ---------- Соль и Кузня (городские локации) ----------
  {
    id: 'loc_salt',
    backgrounds: { landscape: 'assets/bg/loc_salt_landscape.webp', portrait: 'assets/bg/loc_salt_portrait.webp' },
    name: 'Соль',
    description:
      'Порт на высохшем море: ржавые краны, наёмники и контрабанда. В Соляных шахтах под городом всё ещё работает старый бункер.',
    background:
      'radial-gradient(circle at 25% 25%, rgba(150, 190, 220, 0.22), transparent 50%), radial-gradient(circle at 85% 75%, rgba(60, 80, 110, 0.35), transparent 55%), linear-gradient(165deg, #121a26 0%, #0a0e16 60%, #171420 100%)',
    enemies: ['en_psionic', 'en_sec_turret'],
    neighbors: [
      { id: 'loc_salt_tract', seconds: 20 },
      { id: 'loc_chem_floodplain', seconds: 25 },
    ],
    buildingIds: ['bld_salt_mines'],
    npcs: ['npc_rep_pepel'],
    levelRange: [8, 15],
    cityId: 'city_salt',
    dungeonIds: ['dungeon_salt_mines'],
    mapX: 12,
    mapY: 84,
    nodeKind: 'city',
  },
  {
    id: 'loc_kuznya',
    backgrounds: { landscape: 'assets/bg/loc_kuznya_landscape.webp', portrait: 'assets/bg/loc_kuznya_portrait.webp' },
    name: 'Кузня',
    description:
      'Город-завод: домны, конвейеры и цеха имплантов. Дым закрывает небо, а под цехами работает старый Завод.',
    background:
      'radial-gradient(circle at 70% 20%, rgba(240, 130, 60, 0.28), transparent 50%), radial-gradient(circle at 15% 85%, rgba(120, 60, 30, 0.4), transparent 60%), linear-gradient(150deg, #201410 0%, #120b09 55%, #1c1210 100%)',
    enemies: ['en_sec_turret', 'en_psionic'],
    neighbors: [
      { id: 'loc_pit', seconds: 20 },
      { id: 'loc_slag_hills', seconds: 20 },
    ],
    buildingIds: ['bld_factory'],
    npcs: ['npc_rep_kontur'],
    levelRange: [8, 15],
    cityId: 'city_kuznya',
    dungeonIds: ['dungeon_factory'],
    mapX: 88,
    mapY: 84,
    nodeKind: 'city',
  },
];

export const LOCATION_BY_ID: Record<string, LocationDef> = Object.fromEntries(
  LOCATIONS.map((l) => [l.id, l]),
);

/** Локации, отображаемые на карте мира: города + тракты (без внутренних локаций). */
export const WORLD_MAP_LOCATIONS: LocationDef[] = LOCATIONS.filter((l) => l.nodeKind !== 'inner');
