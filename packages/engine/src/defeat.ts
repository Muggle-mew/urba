// Поражение: часть здоровья и 10% опыта победы; штрафа крышек нет (решение автора 02.01.2027).
// В мире v4 герой после любого поражения остаётся в той же локации (в подземелье — в том же походе/комнате).
// applyDefeat/applyDefeatWithXp сохраняют прежнее поведение для legacy v2/v3 (возврат в Убежище 12).
import { BALANCE, STARTING_RESOURCES, worldExpForLevel } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { applyXp, expForLevel, recalcDerived } from './progression';

/** Здоровье после поражения: reviveHpPercent от максимума, но не меньше 1. */
function defeatHp(game: GameState): number {
  const derivedMaxHp = recalcDerived(game.character, game.equipment).maxHp;
  return Math.max(1, Math.round(derivedMaxHp * BALANCE.defeat.reviveHpPercent));
}

/** Legacy-поражение (v2/v3): возврат в Убежище 12, часть здоровья (25%), без штрафа крышек. */
export function applyDefeat(game: GameState, now: number = Date.now()): GameState {
  return {
    ...game,
    locationId: STARTING_RESOURCES.startLocationId,
    travel: null,
    dungeon: null,
    character: { ...game.character, hp: defeatHp(game), hpUpdatedAt: now },
  };
}

/**
 * Полевое поражение в мире v4 (уточнение автора 02.01.2027): герой остаётся в той же
 * локации, где шёл бой; снимаются бой/переход/поход, здоровье — 25% максимума,
 * крышки не меняются. Карточка встречи не заменяется — с тем же врагом можно
 * повторить бой после восстановления.
 */
export function applyFieldDefeat(game: GameState, now: number = Date.now()): GameState {
  return {
    ...game,
    battle: null,
    battleSource: 'location',
    travel: null,
    dungeon: null,
    character: { ...game.character, hp: defeatHp(game), hpUpdatedAt: now },
  };
}

/**
 * Поражение в подземелье: герой остаётся в том же походе (dungeonId/seed/floor/roomIndex/resolved),
 * локации и мире; бой и переход снимаются, здоровье — 25% максимума, крышки не меняются.
 * Комната не отмечается пройденной, поэтому с тем же противником можно снова вступить в бой.
 */
export function applyDungeonDefeat(game: GameState, now: number = Date.now()): GameState {
  return {
    ...game,
    battle: null,
    battleSource: 'location',
    travel: null,
    character: { ...game.character, hp: defeatHp(game), hpUpdatedAt: now },
  };
}

/** Общий расчёт опыта за поражение: 10% от опыта победы и отчёт о фактически начисленном. */
function applyDefeatXp(state: GameState, victoryExp: number) {
  const result = applyXp(state, Math.round(victoryExp * BALANCE.defeat.expPercent));
  // Учитываем и опыт, потраченный на уровни, и отсечение избытка на максимальном уровне.
  // #21: у мира v4 своя шкала до 30-го уровня; для неё и считаем потраченное.
  const isWorld = state.version >= 4;
  const spent = result.leveledUp.reduce(
    (sum, level) => sum + (isWorld ? worldExpForLevel(level - 1) : expForLevel(level - 1)),
    0,
  );
  const exp = spent + result.state.character.exp - state.character.exp;
  return { ...result, rewards: { exp, gold: 0 } };
}

/** Сначала восстановление от прежнего максимума HP. Новый уровень не лечит героя. */
export function applyDefeatWithXp(game: GameState, victoryExp: number, now: number = Date.now()) {
  return applyDefeatXp(applyDefeat(game, now), victoryExp);
}

/** Полевое поражение v4 с опытом: локация и карточка встречи сохраняются, бой снят. */
export function applyFieldDefeatWithXp(game: GameState, victoryExp: number, now: number = Date.now()) {
  return applyDefeatXp(applyFieldDefeat(game, now), victoryExp);
}

/** Поражение в подземелье с опытом: поход и комната сохраняются, бой снят. */
export function applyDungeonDefeatWithXp(game: GameState, victoryExp: number, now: number = Date.now()) {
  return applyDefeatXp(applyDungeonDefeat(game, now), victoryExp);
}
