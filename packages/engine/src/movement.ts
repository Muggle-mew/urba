// Перемещение между локациями с реальным временем; офлайн-досчёт по timestamp (resolveTravel).
import { BALANCE, LOCATION_BY_ID } from '@urba/shared';
import type { GameState } from '@urba/shared';

/** Запускает переход в соседнюю локацию. Длительность берётся из данных локации (секунды, допущение). */
export function startTravel(state: GameState, toId: string, now: number = Date.now()): GameState {
  if (state.travel) throw new Error('Переход уже идёт');
  const loc = LOCATION_BY_ID[state.locationId];
  if (!loc) throw new Error('Текущая локация не найдена');
  const edge = loc.neighbors.find((n) => n.id === toId);
  if (!edge) throw new Error('Эта локация не является соседней');
  if (!LOCATION_BY_ID[toId]) throw new Error('Локация назначения не найдена');

  const seconds = Math.max(BALANCE.movement.minSeconds, edge.seconds);
  const durationMs = Math.max(1000, Math.round((seconds * 1000) / BALANCE.timeScale));
  return {
    ...state,
    travel: {
      fromId: state.locationId,
      toId,
      startedAt: now,
      endsAt: now + durationMs,
    },
  };
}

/** Оставшееся время перехода в секундах (0, если перехода нет). */
export function travelRemaining(state: GameState, now: number = Date.now()): number {
  if (!state.travel) return 0;
  return Math.max(0, Math.ceil((state.travel.endsAt - now) / 1000));
}

/** Завершает переход, если время вышло. Вызывается после загрузки сохранения и по таймеру. */
export function resolveTravel(
  state: GameState,
  now: number = Date.now(),
): { state: GameState; arrived: boolean } {
  if (!state.travel) return { state, arrived: false };
  if (now < state.travel.endsAt) return { state, arrived: false };
  const toId = state.travel.toId;
  if (!LOCATION_BY_ID[toId]) {
    // Безопасный сброс повреждённого перехода.
    return { state: { ...state, travel: null }, arrived: false };
  }
  return {
    state: { ...state, locationId: toId, travel: null },
    arrived: true,
  };
}
