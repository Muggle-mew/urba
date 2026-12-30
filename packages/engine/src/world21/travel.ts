// #21: дороги, допуски и таймеры мира v4. Старый startTravel/resolveTravel остаётся для v2/v3.
import {
  WORLD21_CITY_BY_ID,
  WORLD21_LOCATION_BY_ID,
  type GameState,
  type TravelRequirement,
  type WorldPermit,
} from '@urba/shared';
import type { PathInfo } from '../world';
import { worldArrive } from './world-state';

const PERMIT_NAMES: Record<WorldPermit, string> = {
  salt: 'допуск Соли',
  kuznya: 'допуск Кузни',
};

export function worldHasPermit(state: GameState, permit: WorldPermit): boolean {
  return Boolean(state.world?.permits.includes(permit));
}

/** Проверка условия на конкретном (ориентированном) ребре. */
export function travelRequirementError(
  state: GameState,
  requirement: TravelRequirement | undefined,
): string | null {
  if (!requirement) return null;
  const missing: string[] = [];
  for (const permit of requirement.permits ?? []) {
    if (!worldHasPermit(state, permit)) missing.push(PERMIT_NAMES[permit]);
  }
  if (requirement.minLevel && state.character.level < requirement.minLevel) {
    missing.push(`уровень ${requirement.minLevel}`);
  }
  if (missing.length === 0) return null;
  return `Для перехода нужно: ${missing.join(', ')}.`;
}

/** Можно ли начать переход; текст ошибки или null. */
export function worldTravelError(state: GameState, toId: string): string | null {
  if (state.travel) return 'Переход уже идёт — дождитесь прибытия.';
  if (state.version < 4 || !state.world) return 'Дороги этого мира недоступны в старом профиле.';
  const from = WORLD21_LOCATION_BY_ID[state.locationId];
  if (!from) return 'Текущая локация не найдена.';
  const edge = from.neighbors.find((n) => n.id === toId);
  if (!edge) {
    if (!WORLD21_LOCATION_BY_ID[toId]) return 'Локация назначения не найдена.';
    return 'Эта локация не является соседней.';
  }
  if (!WORLD21_LOCATION_BY_ID[toId]) return 'Локация назначения не найдена.';
  return travelRequirementError(state, edge.requires);
}

export function startWorldTravel(state: GameState, toId: string, now: number = Date.now()): GameState {
  const error = worldTravelError(state, toId);
  if (error) throw new Error(error);
  const from = WORLD21_LOCATION_BY_ID[state.locationId];
  const edge = from.neighbors.find((n) => n.id === toId)!;
  const seconds = Math.max(1, edge.seconds);
  return {
    ...state,
    travel: {
      fromId: state.locationId,
      toId,
      startedAt: now,
      endsAt: now + Math.round(seconds * 1000),
    },
  };
}

export function worldTravelRemaining(state: GameState, now: number = Date.now()): number {
  if (!state.travel) return 0;
  return Math.max(0, Math.ceil((state.travel.endsAt - now) / 1000));
}

/** Завершает переход и отмечает прибытие (посещение + встречи узла). */
export function resolveWorldTravel(
  state: GameState,
  now: number = Date.now(),
): { state: GameState; arrived: boolean } {
  if (!state.travel) return { state, arrived: false };
  if (now < state.travel.endsAt) return { state, arrived: false };
  const toId = state.travel.toId;
  if (!WORLD21_LOCATION_BY_ID[toId]) return { state: { ...state, travel: null }, arrived: false };
  const arrivedState = worldArrive({ ...state, locationId: toId, travel: null }, toId);
  return { state: arrivedState, arrived: true };
}

function edgeAllowed(state: GameState, requirement: TravelRequirement | undefined): boolean {
  return travelRequirementError(state, requirement) === null;
}

/** Кратчайший по числу переходов маршрут с учётом допусков и уровня героя. */
export function worldFindPath(state: GameState, fromId: string, toId: string): PathInfo | null {
  if (!WORLD21_LOCATION_BY_ID[fromId] || !WORLD21_LOCATION_BY_ID[toId]) return null;
  if (fromId === toId) return { path: [fromId], seconds: 0 };
  const queue: string[] = [fromId];
  const prev = new Map<string, string>();
  const seconds = new Map<string, number>([[fromId, 0]]);
  while (queue.length > 0) {
    const cur = queue.shift() as string;
    if (cur === toId) break;
    const loc = WORLD21_LOCATION_BY_ID[cur];
    for (const edge of loc.neighbors) {
      if (edge.id === fromId || prev.has(edge.id)) continue;
      if (!edgeAllowed(state, edge.requires)) continue;
      prev.set(edge.id, cur);
      seconds.set(edge.id, (seconds.get(cur) ?? 0) + edge.seconds);
      queue.push(edge.id);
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

export function worldRegionOf(locationId: string): string | undefined {
  return WORLD21_LOCATION_BY_ID[locationId]?.region;
}

export function worldHubOfRegion(region: string): string | undefined {
  return Object.values(WORLD21_CITY_BY_ID).find((city) => city.region === region)?.hubLocationId;
}
