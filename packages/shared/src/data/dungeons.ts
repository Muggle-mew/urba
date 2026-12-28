// Подземелья (4): Бункер (Острог), Соляные шахты (Соль), Завод (Кузня), Глубинный разлом (Котлован).
// Механика комнат не менялась; все подземелья используют 3 этажа × 4 комнаты и одного босса
// (новые противники не добавлялись — ограничение этапа A).
import type { DungeonDef } from '../types';

export const DUNGEONS: DungeonDef[] = [
  {
    id: 'dungeon_bunker',
    backgrounds: { landscape: 'assets/bg/dungeon_bunker_landscape.webp', portrait: 'assets/bg/dungeon_bunker_portrait.webp' },
    name: 'Бункер',
    description: 'Старый военный бункер под руинами Старого города. Три этажа, ловушки, сундуки и Псионик-Владыка в глубине.',
    cityId: 'city_ostrog',
    locationId: 'loc_old_city_ruins',
    levelRange: [1, 8],
    floors: 3,
    roomsPerFloor: 4,
    bossId: 'en_boss_psionic',
    enemyPool: ['en_rad_rat', 'en_drone_guard', 'en_sec_turret'],
    mapX: 68,
    mapY: 76,
  },
  {
    id: 'dungeon_salt_mines',
    backgrounds: { landscape: 'assets/bg/dungeon_salt_mines_landscape.webp', portrait: 'assets/bg/dungeon_salt_mines_portrait.webp' },
    name: 'Соляные шахты',
    description: 'Выработки под высохшим морем. Сюда спускаются за солью и древними механизмами.',
    cityId: 'city_salt',
    locationId: 'loc_salt',
    levelRange: [8, 15],
    floors: 3,
    roomsPerFloor: 4,
    bossId: 'en_boss_psionic',
    enemyPool: ['en_rad_rat', 'en_sec_turret', 'en_psionic'],
    mapX: 68,
    mapY: 58,
  },
  {
    id: 'dungeon_factory',
    backgrounds: { landscape: 'assets/bg/dungeon_factory_landscape.webp', portrait: 'assets/bg/dungeon_factory_portrait.webp' },
    name: 'Завод',
    description: 'Автоматизированные цеха под городом. Конвейеры всё ещё работают, а турели охраняют древние механизмы.',
    cityId: 'city_kuznya',
    locationId: 'loc_kuznya',
    levelRange: [8, 15],
    floors: 3,
    roomsPerFloor: 4,
    bossId: 'en_boss_psionic',
    enemyPool: ['en_drone_guard', 'en_sec_turret', 'en_psionic'],
    mapX: 68,
    mapY: 58,
  },
  {
    id: 'dungeon_abyss',
    backgrounds: { landscape: 'assets/bg/dungeon_abyss_landscape.webp', portrait: 'assets/bg/dungeon_abyss_portrait.webp' },
    name: 'Глубинный разлом',
    description: 'Разлом на дне Котлована. Самое опасное подземелье пустоши: 16–20 уровень.',
    cityId: 'city_kuznya',
    locationId: 'loc_pit',
    levelRange: [16, 20],
    floors: 3,
    roomsPerFloor: 4,
    bossId: 'en_boss_psionic',
    enemyPool: ['en_sec_turret', 'en_psionic', 'en_rad_rat'],
    mapX: 50,
    mapY: 82,
  },
];

export const DUNGEON_BY_ID: Record<string, DungeonDef> = Object.fromEntries(DUNGEONS.map((d) => [d.id, d]));
