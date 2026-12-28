// Хелперы мира: города, локации, подземелья, уровневые диапазоны.
import {
  CITIES,
  CITY_BY_ID,
  DUNGEONS,
  DUNGEON_BY_ID,
  ENEMIES,
  LOCATION_BY_ID,
  LOCATIONS,
  NPC_BY_ID,
  QUEST_BY_ID,
  WORLD_MAP_LOCATIONS,
  levelRangeText,
} from '@urba/shared';
import type { CityDef, DungeonDef, GameState, LevelRange, LocationDef } from '@urba/shared';

export { CITIES, CITY_BY_ID, DUNGEONS, DUNGEON_BY_ID, LOCATION_BY_ID, LOCATIONS, WORLD_MAP_LOCATIONS, levelRangeText };

/** Попадает ли уровень персонажа в диапазон [min, max]. */
export function levelInRange(level: number, range: LevelRange): boolean {
  return level >= range[0] && level <= range[1];
}

/** Город, к которому относится локация (для трактов — ближайший город не определяется, вернётся undefined). */
export function locationCity(locationId: string): CityDef | undefined {
  const loc = LOCATION_BY_ID[locationId];
  if (!loc?.cityId) return undefined;
  return CITY_BY_ID[loc.cityId];
}

/** Все локации города (включая внутренние). */
export function cityLocations(cityId: string): LocationDef[] {
  const city = CITY_BY_ID[cityId];
  if (!city) return [];
  return LOCATIONS.filter((l) => city.locationIds.includes(l.id));
}

/** Подземелья, вход в которые есть в данной локации. */
export function locationDungeons(locationId: string): DungeonDef[] {
  const loc = LOCATION_BY_ID[locationId];
  if (!loc?.dungeonIds?.length) return [];
  return loc.dungeonIds.map((id) => DUNGEON_BY_ID[id]).filter((d): d is DungeonDef => Boolean(d));
}

/** Подземелья, привязанные к городу или его локациям. */
export function cityDungeons(cityId: string): DungeonDef[] {
  return DUNGEONS.filter((d) => d.cityId === cityId);
}

/** Является ли toId соседом fromId (есть прямая дорога). */
export function isNeighbor(fromId: string, toId: string): boolean {
  const loc = LOCATION_BY_ID[fromId];
  return Boolean(loc?.neighbors.some((n) => n.id === toId));
}

/** Подпись рекомендации по уровню: null, если уровень в диапазоне; иначе предупреждение. */
export function levelWarning(level: number, range: LevelRange, name: string): string | null {
  if (level < range[0]) return `«${name}» рассчитана на уровни ${range[0]}–${range[1]} — вы ещё слабы для этих мест.`;
  if (level > range[1]) return `«${name}» рассчитана на уровни ${range[0]}–${range[1]} — здесь уже нечего ловить.`;
  return null;
}

/**
 * Локации, где можно выполнить задание: для kill — где встречается цель; для fetch — откуда добывается
 * предмет (из наград противников, которые встречаются в локациях); для visit — где живёт нужный NPC.
 */
export function questTargetLocations(questId: string): LocationDef[] {
  const def = QUEST_BY_ID[questId];
  if (!def) return [];
  if (def.type === 'visit') {
    const npc = NPC_BY_ID[def.target];
    const loc = npc ? LOCATION_BY_ID[npc.locationId] : undefined;
    return loc ? [loc] : [];
  }
  const enemyIds =
    def.type === 'kill'
      ? [def.target]
      : ENEMIES.filter((e) => e.rewards.itemId === def.target).map((e) => e.id);
  const wanted = new Set(enemyIds);
  return LOCATIONS.filter((l) => l.enemies.some((e) => wanted.has(e)));
}

export interface PathInfo {
  /** Последовательность id локаций, включая стартовую и конечную. */
  path: string[];
  /** Суммарное время в пути, секунды. */
  seconds: number;
}

/** Кратчайший по числу переходов маршрут между локациями (BFS по графу дорог); null — пути нет. */
export function findPath(fromId: string, toId: string): PathInfo | null {
  if (!LOCATION_BY_ID[fromId] || !LOCATION_BY_ID[toId]) return null;
  if (fromId === toId) return { path: [fromId], seconds: 0 };
  const queue: string[] = [fromId];
  const prev = new Map<string, string>();
  const seconds = new Map<string, number>([[fromId, 0]]);
  while (queue.length > 0) {
    const cur = queue.shift() as string;
    if (cur === toId) break;
    const loc = LOCATION_BY_ID[cur];
    for (const n of loc.neighbors) {
      if (n.id === fromId || prev.has(n.id)) continue;
      prev.set(n.id, cur);
      seconds.set(n.id, (seconds.get(cur) ?? 0) + n.seconds);
      queue.push(n.id);
    }
  }
  if (!prev.has(toId)) return null;
  const path: string[] = [toId];
  let cur = toId;
  while (cur !== fromId) {
    cur = prev.get(cur) as string;
    path.unshift(cur);
  }
  return { path, seconds: seconds.get(toId) ?? 0 };
}

/** Локация-цель задания с оценкой пригодности и маршрутом от текущей позиции игрока. */
export interface RankedQuestTarget {
  loc: LocationDef;
  route: PathInfo | null;
  /** Уровень персонажа попадает в диапазон локации. */
  suitable: boolean;
  /** Персонаж уже находится в этой локации. */
  here: boolean;
}

/**
 * Локации выполнения задания, отсортированные для подсказки игроку:
 * 1) подходящие по уровню — раньше неподходящих;
 * 2) внутри группы — по времени маршрута от текущей локации (здесь — 0 секунд);
 * 3) локации без маршрута — в конце;
 * 4) при равенстве — исходный порядок (стабильная сортировка).
 */
export function rankQuestTargets(state: GameState, questId: string): RankedQuestTarget[] {
  const ranked = questTargetLocations(questId).map((loc, index) => {
    const route = findPath(state.locationId, loc.id);
    return {
      loc,
      route,
      suitable: levelInRange(state.character.level, loc.levelRange),
      here: route !== null && route.seconds === 0,
      index,
    };
  });
  ranked.sort((a, b) => {
    if (a.suitable !== b.suitable) return a.suitable ? -1 : 1;
    if (a.route === null && b.route === null) return a.index - b.index;
    if (a.route === null) return 1;
    if (b.route === null) return -1;
    if (a.route.seconds !== b.route.seconds) return a.route.seconds - b.route.seconds;
    return a.index - b.index;
  });
  return ranked.map(({ loc, route, suitable, here }) => ({ loc, route, suitable, here }));
}
