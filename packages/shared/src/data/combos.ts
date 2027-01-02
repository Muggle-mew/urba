// Связки приёмов: отличаются механикой, а не только названием. Числа не менялись — только названия.
// С 02.01.2027 все шаги связки бьют в одну выбранную игроком зону; attackZone шага
// оставлен в данных для совместимости, движок его игнорирует.
import type { ComboDef } from '../types';

export const COMBOS: ComboDef[] = [
  {
    id: 'combo_burst',
    name: 'Серия очередей',
    description: 'Три выстрела в одну выбранную зону с убывающим множителем урона (1.0 / 0.6 / 0.4).',
    spiritCost: 4,
    steps: [
      { attackZone: 2, multiplier: 1 },
      { attackZone: 1, multiplier: 0.6 },
      { attackZone: 4, multiplier: 0.4 },
    ],
  },
  {
    id: 'combo_rip',
    name: 'Разрывные очереди',
    description:
      'Два выстрела в одну выбранную зону. При попадании вызывает кровотечение (4 урона за ход, 3 хода). Второй выстрел — только если первый попал.',
    spiritCost: 5,
    steps: [
      { attackZone: 3, multiplier: 0.8, effectId: 'bleed', effectTurns: 3, effectValue: 4 },
      { attackZone: 2, multiplier: 0.6, needDamage: true },
    ],
  },
  {
    id: 'combo_suppress',
    name: 'Подавляющий шквал',
    description:
      'Два выстрела в одну выбранную зону. При успешном первом попадании подавляет противника на 20% на 2 хода. Второй выстрел — только если первый попал.',
    spiritCost: 5,
    steps: [
      { attackZone: 1, multiplier: 0.9, effectId: 'weaken', effectTurns: 2, effectValue: 0.2 },
      { attackZone: 2, multiplier: 0.7, needDamage: true },
    ],
  },
];

export const COMBO_BY_ID: Record<string, ComboDef> = Object.fromEntries(
  COMBOS.map((c) => [c.id, c]),
);
