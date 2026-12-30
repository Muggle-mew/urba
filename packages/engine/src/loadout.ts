// #12, PR4. Доступные герою приёмы и связки. Пока таблица AbilityUnlock пуста,
// у героя нет ни 7 навыков, ни 3 связок — только обычная атака (и урон без затрат заряда).
import { ABILITY_UNLOCKS, COMBOS, PLAYER_ABILITY_IDS, type AbilityUnlock } from '@urba/shared';

export interface PlayerLoadout {
  abilities: string[];
  combos: string[];
}

/**
 * Что герою доступно на данном уровне. Прогрессия после 10-го уровня — TBD:
 * при пустой таблице возвращается пустой набор; если таблица появится, навыки
 * открываются по уровню. Связки до отдельного согласования не открываются.
 */
export function getPlayerLoadout(
  level: number,
  unlocks: readonly AbilityUnlock[] = ABILITY_UNLOCKS,
): PlayerLoadout {
  if (unlocks.length === 0) return { abilities: [], combos: [] };
  const abilities = [
    ...new Set(
      unlocks
        .filter((u) => u.level <= level)
        .map((u) => u.abilityId)
        .filter((id) => PLAYER_ABILITY_IDS.includes(id)),
    ),
  ];
  return { abilities, combos: [] };
}

/** Все ID связок — для формата v2 (старые бои) и проверок. */
export function allComboIds(): string[] {
  return COMBOS.map((c) => c.id);
}
