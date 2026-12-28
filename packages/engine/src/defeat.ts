// Поражение: штраф крышек, возврат в стартовую локацию, часть здоровья. Вынесено из App для тестируемости.
import { BALANCE, STARTING_RESOURCES } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { recalcDerived } from './progression';

/** Поражение: возврат в стартовый город, штраф крышек (10%), часть здоровья (25%). */
export function applyDefeat(game: GameState, now: number = Date.now()): GameState {
  const lost = Math.floor(game.gold * BALANCE.defeat.goldLossPercent);
  const derivedMaxHp = recalcDerived(game.character, game.equipment).maxHp;
  const hp = Math.max(1, Math.round(derivedMaxHp * BALANCE.defeat.reviveHpPercent));
  return {
    ...game,
    locationId: STARTING_RESOURCES.startLocationId,
    travel: null,
    dungeon: null,
    gold: Math.max(0, game.gold - lost),
    character: { ...game.character, hp, hpUpdatedAt: now },
  };
}
