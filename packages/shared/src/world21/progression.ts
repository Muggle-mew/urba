// #21: кривая опыта и награды мира до 30-го уровня. Старая шкала v2/v3 остаётся в BALANCE/expForLevel.

export const WORLD21_MAX_LEVEL = 30;

/** Множитель K(L): число равноуровневых побед с нулевого остатка до следующего уровня. */
export function worldK(level: number): number {
  const l = Math.max(1, Math.floor(level));
  if (l <= 9) return 4 + Math.floor((l - 1) / 2);
  if (l <= 19) return 8 + Math.floor((l - 10) / 2);
  return 12 + Math.floor((l - 20) / 2);
}

/** Порог перехода с уровня L: (40 + 5L) × K(L). Для 1–29; на 30-м перехода нет. */
export function worldExpForLevel(level: number): number {
  const l = Math.max(1, Math.floor(level));
  return (40 + 5 * l) * worldK(l);
}

/** Награда за обычную победу над противником фактического уровня L. */
export function worldEnemyRewards(level: number): { exp: number; gold: number } {
  const l = Math.max(1, Math.floor(level));
  return { exp: 40 + 5 * l, gold: 10 + 2 * l };
}

/** Награда только за босса уровня L (обычные комнаты считаются отдельно). */
export function worldBossRewards(level: number): { exp: number; gold: number } {
  const l = Math.max(1, Math.floor(level));
  return { exp: 4 * (40 + 5 * l), gold: 3 * (10 + 2 * l) };
}
