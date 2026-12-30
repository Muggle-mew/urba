// Исследование #3. Воспроизводим бой через API движка, без клиента и сохранений.
import { applyDefeatWithXp, createBattle, createInitialState, createRng, recalcDerived, resolveTurn } from '../packages/engine/src/index.ts';
import { ENEMIES, FACTIONS } from '../packages/shared/src/index.ts';
import type { AttackZone, EnemyDef, Faction, PlayerAction } from '../packages/shared/src/types.ts';

export const TRIALS = 3000;
export const modes = ['A', 'B'] as const;
export const tactics = ['T1', 'T2', 'T3', 'T4'] as const;
export const factions = Object.keys(FACTIONS) as Faction[];
export const enemies = ENEMIES;
type Mode = typeof modes[number];
export const zonePlans = {
  Z1: [1], Z2: [2], Z3: [3], Z4: [4], Z12: [1, 2], Z23: [2, 3], Z34: [3, 4],
} satisfies Record<string, AttackZone[]>;
export const zoneTactics = Object.keys(zonePlans) as (keyof typeof zonePlans)[];
type Tactic = typeof tactics[number] | keyof typeof zonePlans;
export const secondsPerTurn = 5;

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
  if (tactic in zonePlans) {
    return { attackZones: [...zonePlans[tactic as keyof typeof zonePlans]], defenseZones: [2, 3] };
  }
  if (tactic === 'T4' && turn === 1) {
    return { attackZones: [], defenseZones: [1, 2], comboId: 'combo_rip' };
  }
  return {
    attackZones: tactic === 'T1' ? [2] : [1, 2],
    defenseZones: tactic === 'T1' || tactic === 'T2' ? [2, 3] : [1, 2],
  };
}

export function category(wins: number, trials: number) {
  if (wins === 0) return 'zero';
  if (wins === trials) return 'all';
  return wins * 5 > trials * 3 ? 'above' : 'within';
}

export function simulate(mode: Mode, faction: Faction, enemy: EnemyDef, tactic: Tactic, trials = TRIALS) {
  const { game, battle } = prepare(faction, enemy, mode);
  const outcomes = { victory: 0, defeat: 0, draw: 0 };
  const lengths: number[] = [];
  let hp = 0;
  let totalTurns = 0;
  let netSpirit = 0;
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
    totalTurns += state.history.length;
    netSpirit += battle.player.spirit - state.player.spirit;
  }
  lengths.sort((a, b) => a - b);
  const turns = (lengths[Math.floor((trials - 1) / 2)] + lengths[Math.floor(trials / 2)]) / 2;
  // Каждый бой начинается с исходного героя. Награда за поражение одинакова
  // внутри сценария, при ничьей опыт не выдаётся.
  const defeatXp = applyDefeatWithXp(game, enemy.rewards.exp, 0).rewards.exp;
  const xp = outcomes.victory * enemy.rewards.exp + outcomes.defeat * defeatXp;
  return {
    mode, group: enemy.boss ? 'boss' : 'ordinary', enemy: enemy.id, faction, tactic, trials,
    ...outcomes, winPct: (outcomes.victory * 100 / trials).toFixed(3),
    category: category(outcomes.victory, trials), medianTurns: turns, avgHp: (hp / trials).toFixed(3),
    ...(tactic in zonePlans ? {
      totalTurns, avgTurns: (totalTurns / trials).toFixed(3), totalHp: hp,
      avgNetSpiritSpent: (netSpirit / trials).toFixed(3),
      victoryXp: enemy.rewards.exp, defeatXp, xp, secondsPerTurn, xpPerMinute: (60 * xp / (secondsPerTurn * totalTurns)).toFixed(3),
    } : {}),
  };
}
