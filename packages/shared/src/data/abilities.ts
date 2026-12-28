// Боевые способности (пост-апокалипсис). Числовые параметры не менялись по сравнению с прототипом — только названия.
import type { AbilityDef } from '../types';

export const ABILITIES: AbilityDef[] = [
  {
    id: 'ab_power_shot',
    name: 'Мощный выстрел',
    description: 'Обрушивает выстрел в выбранную зону с усилением +80% урона.',
    spiritCost: 4,
    kind: 'damage',
    value: 0.8,
  },
  {
    id: 'ab_medkit',
    name: 'Аптечка',
    description: 'Восстанавливает 25% максимального здоровья.',
    spiritCost: 5,
    kind: 'heal',
    value: 0.25,
  },
  {
    id: 'ab_frag_round',
    name: 'Разрывной патрон',
    description: 'Наносит обычный выстрел и накладывает кровотечение (3 урона за ход, 3 хода).',
    spiritCost: 4,
    kind: 'bleed',
    value: 3,
    turns: 3,
  },
  {
    id: 'ab_armor_plates',
    name: 'Бронепластины',
    description: 'Добавляет +10 брони всем зонам на 2 хода.',
    spiritCost: 3,
    kind: 'guard',
    value: 10,
    turns: 2,
  },
  {
    id: 'ab_suppress',
    name: 'Подавление',
    description: 'Подавляет противника: его урон снижается на 25% на 2 хода.',
    spiritCost: 4,
    kind: 'weaken',
    value: 0.25,
    turns: 2,
  },
  {
    id: 'ab_flashbang',
    name: 'Светошумовая граната',
    description: 'Обычный выстрел по выбранной зоне. При попадании противник оглушён и пропускает следующий ход.',
    spiritCost: 6,
    kind: 'stun',
    value: 0,
    turns: 1,
  },
  {
    id: 'ab_aim',
    name: 'Прицеливание',
    description: 'Следующий выстрел получает +50% к шансу критического удара.',
    spiritCost: 3,
    kind: 'focus',
    value: 0.5,
    turns: 2,
  },
  // Способности противников
  {
    id: 'ab_enemy_salvo',
    name: 'Сокрушающий залп',
    description: 'Противник вкладывает все силы в выстрел (+100% урона).',
    spiritCost: 3,
    kind: 'damage',
    value: 1,
  },
  {
    id: 'ab_enemy_armor',
    name: 'Аварийная броня',
    description: 'Противник усиливает броню на +12 на 2 хода.',
    spiritCost: 2,
    kind: 'guard',
    value: 12,
    turns: 2,
  },
  {
    id: 'ab_enemy_toxins',
    name: 'Токсичный газ',
    description: 'Противник травит вас: 2 урона за ход, 3 хода.',
    spiritCost: 3,
    kind: 'bleed',
    value: 2,
    turns: 3,
  },
];

export const ABILITY_BY_ID: Record<string, AbilityDef> = Object.fromEntries(
  ABILITIES.map((a) => [a.id, a]),
);

export const PLAYER_ABILITY_IDS = [
  'ab_power_shot',
  'ab_medkit',
  'ab_frag_round',
  'ab_armor_plates',
  'ab_suppress',
  'ab_flashbang',
  'ab_aim',
];

/** Способности, не требующие выбора зоны атаки. */
export const NON_STRIKE_ABILITY_IDS = ['ab_medkit', 'ab_armor_plates', 'ab_suppress', 'ab_aim'];
