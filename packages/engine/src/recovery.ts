// Восстановление здоровья по абсолютному времени и лечение у медика.
import { BALANCE } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { recalcDerived } from './progression';

/**
 * Начисляет HP за прошедшие интервалы от временной метки hpUpdatedAt.
 * Допущение: hpPerTick раз в intervalMs (масштабируется timeScale). Не выше максимума.
 */
export function applyRecovery(state: GameState, now: number = Date.now()): GameState {
  if (!BALANCE.recovery.allowedInDungeon && state.dungeon) return state;
  const c = state.character;
  const derived = recalcDerived(c, state.equipment);

  if (c.hp >= derived.maxHp) {
    return state;
  }
  if (now <= c.hpUpdatedAt) return state;

  const interval = Math.max(100, BALANCE.recovery.intervalMs / BALANCE.timeScale);
  const elapsed = now - c.hpUpdatedAt;
  const ticks = Math.floor(elapsed / interval);
  if (ticks <= 0) return state;

  const hp = Math.min(derived.maxHp, c.hp + ticks * BALANCE.recovery.hpPerTick);
  return {
    ...state,
    character: {
      ...c,
      hp,
      hpUpdatedAt: c.hpUpdatedAt + ticks * interval,
    },
  };
}

export interface HealResult {
  state: GameState;
  ok: boolean;
  error?: string;
  cost: number;
}

/** Стоимость полного лечения у медика (допущение: costPerLevel × уровень). */
export function healerCost(state: GameState): number {
  return BALANCE.healer.costPerLevel * state.character.level;
}

/** Полное лечение за крышки у NPC-медика. */
export function healAtHealer(state: GameState, now: number = Date.now()): HealResult {
  const cost = healerCost(state);
  const derived = recalcDerived(state.character, state.equipment);
  if (state.character.hp >= derived.maxHp) {
    return { state, ok: false, error: 'Вы уже полностью здоровы', cost };
  }
  if (state.gold < cost) {
    return { state, ok: false, error: `Недостаточно крышек: нужно ${cost}`, cost };
  }
  return {
    state: {
      ...state,
      gold: state.gold - cost,
      character: { ...state.character, hp: derived.maxHp, hpUpdatedAt: now },
    },
    ok: true,
    cost,
  };
}
