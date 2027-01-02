// Исследование #3. Воспроизводим бой через API движка, без клиента и сохранений.
import { createBattle, createInitialState, createRng, recalcDerived, resolveTurn } from '../packages/engine/src/index.ts';
import { ENEMIES, FACTIONS } from '../packages/shared/src/index.ts';
import type { EnemyDef, Faction, PlayerAction } from '../packages/shared/src/types.ts';

export const TRIALS = 3000;
export const modes = ['A', 'B'] as const;
export const tactics = ['T1', 'T2', 'T3', 'T4'] as const;
export const factions = Object.keys(FACTIONS) as Faction[];
export const enemies = ENEMIES;
type Mode = typeof modes[number];
type Tactic = typeof tactics[number];

export function prepare(faction: Faction, enemy: EnemyDef, mode: Mode) {
  const game = createInitialState(faction, 'Герой', 0, 0);
  const hero = game.character;
  hero.level = enemy.level;
  hero.stats = { ...enemy.stats };
  const derived = recalcDerived(hero, game.equipment);
  hero.hp = derived.maxHp;
  hero.spirit = derived.maxSpirit;
  // createBattle пока не использует seed. Все броски делает генератор в simulate.
  const battle = createBattle(game, enemy.id, 0);
  if (mode === 'B') {
    const { name, abilities } = battle.player;
    battle.player = { ...structuredClone(battle.enemy), name, abilities };
  }
  return { game, battle };
}

export function actionFor(tactic: Tactic, turn: number): PlayerAction {
  // Одна зона атаки и одна зона защиты (решение автора 02.01.2027).
  // T4 в первом ходу бьёт связкой combo_rip в выбранную зону «живот».
  if (tactic === 'T4' && turn === 1) {
    return { attackZones: [3], defenseZones: [1], comboId: 'combo_rip' };
  }
  if (tactic === 'T1') return { attackZones: [2], defenseZones: [2] };
  if (tactic === 'T2') return { attackZones: [1], defenseZones: [2] };
  return { attackZones: [1], defenseZones: [1] };
}

export function category(wins: number, trials: number) {
  if (wins === 0) return 'zero';
  if (wins === trials) return 'all';
  return wins * 5 > trials * 3 ? 'above' : 'within';
}

export function simulate(mode: Mode, faction: Faction, enemy: EnemyDef, tactic: Tactic, trials = TRIALS) {
  const { battle } = prepare(faction, enemy, mode);
  const outcomes = { victory: 0, defeat: 0, draw: 0 };
  const lengths: number[] = [];
  let hp = 0;
  for (let seed = 1; seed <= trials; seed++) {
    // resolveTurn копирует входное состояние. Первый ход всех испытаний одинаков.
    let state = battle;
    const rng = createRng(seed);
    while (state.status === 'ongoing') {
      state = resolveTurn(state, actionFor(tactic, state.turn), rng);
    }
    outcomes[state.status]++;
    lengths.push(state.history.length);
    hp += state.player.hp;
  }
  lengths.sort((a, b) => a - b);
  const turns = (lengths[Math.floor((trials - 1) / 2)] + lengths[Math.floor(trials / 2)]) / 2;
  return {
    mode, group: enemy.boss ? 'boss' : 'ordinary', enemy: enemy.id, faction, tactic, trials,
    ...outcomes, winPct: (outcomes.victory * 100 / trials).toFixed(3),
    category: category(outcomes.victory, trials), medianTurns: turns, avgHp: (hp / trials).toFixed(3),
  };
}
