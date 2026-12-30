// #21: пять подземелий. Три этажа по четыре комнаты; последняя комната третьего этажа — босс.
// Базовые уровни обычных комнат по этажам — floorBaseLevels; разброс ±2.
import type { DungeonDef } from '../types';

const BG = (id: string) => ({
  landscape: `assets/bg/${id}_landscape.webp`,
  portrait: `assets/bg/${id}_portrait.webp`,
});

export const WORLD21_DUNGEONS: DungeonDef[] = [
  {
    id: 'dungeon_ashfield', name: 'Пепелище',
    description:
      'Выжженная земля под Свалкой. Бывшая локация стала подземельем: три этажа, крысы, рейдеры и дроны, в глубине — Смотритель золы.',
    backgrounds: BG('loc_ashfield'),
    cityId: 'city_ostrog', locationId: 'loc_dump', levelRange: [4, 6],
    floors: 3, roomsPerFloor: 4, bossId: 'en_ash_keeper',
    enemyPool: ['en_rad_rat', 'en_raider', 'en_drone_guard'],
    floorBaseLevels: [4, 5, 6], levelSpread: 2,
    mapX: 25, mapY: 72,
  },
  {
    id: 'dungeon_bunker', name: 'Бункер',
    description:
      'Старый военный бункер под руинами Старого города. Три этажа, ловушки, сундуки и Псионик-Владыка 10-го уровня в глубине.',
    backgrounds: BG('dungeon_bunker'),
    cityId: 'city_ostrog', locationId: 'loc_old_city_ruins', levelRange: [7, 10],
    floors: 3, roomsPerFloor: 4, bossId: 'en_boss_psionic',
    enemyPool: ['en_rad_rat', 'en_drone_guard', 'en_sec_turret'],
    floorBaseLevels: [7, 8, 9], levelSpread: 2,
    mapX: 75, mapY: 75,
  },
  {
    id: 'dungeon_salt_mines', name: 'Соляные шахты',
    description:
      'Выработки под высохшим морем. Падальщики, химические зомби и дроны; в глубине — Солевой барон 19-го уровня.',
    backgrounds: BG('dungeon_salt_mines'),
    cityId: 'city_salt', locationId: 'loc_salt', levelRange: [14, 19],
    floors: 3, roomsPerFloor: 4, bossId: 'en_salt_baron',
    enemyPool: ['en_scavenger', 'en_chem_zombie', 'en_drone_guard'],
    floorBaseLevels: [14, 16, 18], levelSpread: 2,
    mapX: 68, mapY: 58,
  },
  {
    id: 'dungeon_factory', name: 'Завод',
    description:
      'Автоматизированные цеха под Кузней. Сварщики, турели и рейдеры; в глубине — Мастер плавки 26-го уровня.',
    backgrounds: BG('dungeon_factory'),
    cityId: 'city_kuznya', locationId: 'loc_kuznya', levelRange: [22, 26],
    floors: 3, roomsPerFloor: 4, bossId: 'en_smelter',
    enemyPool: ['en_welder', 'en_sec_turret', 'en_raider'],
    floorBaseLevels: [22, 24, 25], levelSpread: 2,
    mapX: 68, mapY: 58,
  },
  {
    id: 'dungeon_abyss', name: 'Глубинный разлом',
    description:
      'Разлом на дне Котлована. Сварщики, турели и псионики; в глубине — «Гелиос-Ноль» 30-го уровня. Самое опасное подземелье пустоши.',
    backgrounds: BG('dungeon_abyss'),
    cityId: 'city_kuznya', locationId: 'loc_pit', levelRange: [28, 30],
    floors: 3, roomsPerFloor: 4, bossId: 'en_helios_zero',
    enemyPool: ['en_welder', 'en_sec_turret', 'en_psionic'],
    floorBaseLevels: [28, 29, 30], levelSpread: 2,
    mapX: 50, mapY: 82,
  },
];

export const WORLD21_DUNGEON_BY_ID: Record<string, DungeonDef> = Object.fromEntries(
  WORLD21_DUNGEONS.map((dungeon) => [dungeon.id, dungeon]),
);
