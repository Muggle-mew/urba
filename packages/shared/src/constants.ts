// Общие константы: сохранение, аватары, тексты ролей NPC.
import type { NpcRole } from './types';

export const SAVE_KEY = 'urba-save';
/** Версия схемы сохранения. v1 — прототип (старый сеттинг), v2 — пост-апокалипсис и 5 фракций. */
export const SAVE_VERSION = 2;

/**
 * Этап A (#12). Новый профиль хранится под отдельным ключом; старый ключ и старые герои
 * не изменяются и остаются для отката на прежнюю версию.
 */
export const STAGE_A_SAVE_KEY = 'urba-save-v3';
export const STAGE_A_SAVE_VERSION = 3;

/** Аватары героя (плейсхолдеры-эмодзи, заменяются на PNG без изменения кода). */
export const AVATARS = ['🥷', '🧑‍🔧', '🧟', '🤖', '🦹', '🧑‍🚀'];

/** Спрайт героя в игровых экранах (шапка, инвентарь, бой). */
export const PLAYER_SPRITE = 'assets/sprites/player.png';

export const NPC_ROLE_NAMES: Record<NpcRole, string> = {
  trader: 'Скупщик',
  quest: 'Смотритель',
  healer: 'Медик',
  representative: 'Представитель',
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
