// Поражение: штраф крышек, возврат в стартовую локацию, часть здоровья. Вынесено из App для тестируемости.
import { BALANCE, STARTING_RESOURCES, worldExpForLevel } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { applyXp, expForLevel, recalcDerived } from './progression';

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

/** Сначала возрождение от прежнего максимума HP. Новый уровень не лечит героя. */
export function applyDefeatWithXp(game: GameState, victoryExp: number, now: number = Date.now()) {
  const revived = applyDefeat(game, now);
  const result = applyXp(revived, Math.round(victoryExp * BALANCE.defeat.expPercent));
  // Учитываем и опыт, потраченный на уровни, и отсечение избытка на максимальном уровне.
  // #21: у мира v4 своя шкала до 30-го уровня; для неё и считаем потраченное.
  const isWorld = revived.version >= 4;
  const spent = result.leveledUp.reduce(
    (sum, level) => sum + (isWorld ? worldExpForLevel(level - 1) : expForLevel(level - 1)),
    0,
  );
  const exp = spent + result.state.character.exp - revived.character.exp;
  return { ...result, rewards: { exp, gold: 0 } };
}
