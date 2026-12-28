// Общие константы: сохранение, аватары, тексты ролей NPC.

export const SAVE_KEY = 'urba-save';
/** Версия схемы сохранения. v1 — прототип (старый сеттинг), v2 — пост-апокалипсис и 5 фракций. */
export const SAVE_VERSION = 2;

/** Аватары героя (плейсхолдеры-эмодзи, заменяются на PNG без изменения кода). */
export const AVATARS = ['🥷', '🧑‍🔧', '🧟', '🤖', '🦹', '🧑‍🚀'];

/** Спрайт героя в игровых экранах (шапка, инвентарь, бой). */
export const PLAYER_SPRITE = 'assets/sprites/player.png';

export const NPC_ROLE_NAMES: Record<'trader' | 'quest' | 'healer', string> = {
  trader: 'Скупщик',
  quest: 'Смотритель',
  healer: 'Медик',
};

export const RESOURCE_NAMES = {
  gold: 'Крышки',
  goldGenitive: 'крышек',
  spirit: 'Заряд',
  spiritGenitive: 'заряда',
} as const;

/** Человекочитаемая подпись диапазона уровней. */
export function levelRangeText(range: readonly [number, number]): string {
  return `ур. ${range[0]}–${range[1]}`;
}
