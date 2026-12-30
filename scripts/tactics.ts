// Отдельная выборка #3 для проверки защиты и стартовой связки.
import { applyDefeatWithXp, createBattle, createRng, resolveTurn } from '../packages/engine/src/index.ts';
import { COMBOS } from '../packages/shared/src/data/combos.ts';
import type { EnemyDef, Faction } from '../packages/shared/src/types.ts';
import { prepare as prepareC1, prepareNovice } from './bunker.ts';
import { actionFor, enemies, factions, modes, prepare, secondsPerTurn, TRIALS } from './combat-research.ts';
import { prepareC0 } from './neutral-c0.ts';

type Scenario = {
  mode: 'A' | 'B' | 'C0' | 'C1' | 'C1mixed' | 'C0mixed';
  faction: Faction | 'neutral';
  enemy: EnemyDef;
  level: number;
  tactic: 'T2' | 'T3' | 'T4';
};

const firstSeed = 3001;
const cost = COMBOS.find(c => c.id === 'combo_rip')!.spiritCost;
export const cases: Scenario[] = [];
for (const tactic of ['T2', 'T3', 'T4'] as const) {
  for (const mode of modes) {
    for (const enemy of enemies) {
      for (const faction of factions) cases.push({ mode, faction, enemy, level: enemy.level, tactic });
    }
  }
  for (const faction of [...factions, 'neutral'] as const) {
    if (faction === 'neutral' && tactic === 'T4') continue;
    cases.push({ mode: 'C0', enemy: enemies.find(e => e.id === 'en_raider')!, faction, level: 1, tactic });
    if (faction === 'neutral') {
      cases.push({ mode: 'C0mixed', enemy: enemies.find(e => e.id === 'en_raider')!, faction, level: 1, tactic });
      for (const level of [4, 5, 6, 7]) cases.push({ mode: 'C1mixed', enemy: enemies.find(e => e.boss)!, faction, level, tactic });
    }
    for (const level of [4, 7]) cases.push({ mode: 'C1', enemy: enemies.find(e => e.boss)!, faction, level, tactic });
  }
}

function setup({ mode, faction, enemy, level, tactic }: Scenario) {
  if (mode === 'A' || mode === 'B') {
    if (faction === 'neutral') throw Error('В A/B нужна фракция');
    return prepare(faction, enemy, mode);
  }
  if (faction === 'neutral' && tactic === 'T4') throw Error('Связка недоступна нейтралу');
  const game = mode === 'C0mixed' || mode === 'C1mixed'
    ? prepareNovice(level, mode === 'C1mixed', 'mixed').game
    : mode === 'C0' ? prepareC0(faction) : prepareC1(faction, level).game;
  const battle = createBattle(game, enemy.id, 0);
  if (faction === 'neutral') battle.player.abilities = [];
  return { game, battle };
}

export function measure(scenario: Scenario, trials = TRIALS) {
  const { mode, enemy, faction, level, tactic } = scenario;
  const { game, battle } = setup(scenario);
  const spent = tactic === 'T4' ? cost : 0;
  if (battle.player.spirit < spent) throw Error('Недостаточно заряда для первого хода');
  const outcomes = { victory: 0, defeat: 0, draw: 0 };
  let turns = 0;
  let hp = 0;
  let netSpirit = 0;
  for (let seed = firstSeed; seed < firstSeed + trials; seed++) {
    let state = battle;
    const rng = createRng(seed);
    while (state.status === 'ongoing') state = resolveTurn(state, actionFor(tactic, state.turn), rng);
    outcomes[state.status]++;
    turns += state.history.length;
    hp += state.player.hp;
    netSpirit += battle.player.spirit - state.player.spirit;
  }
  const defeatXp = applyDefeatWithXp(game, enemy.rewards.exp, 0).rewards.exp;
  const xp = outcomes.victory * enemy.rewards.exp + outcomes.defeat * defeatXp;
  return {
    mode, group: enemy.boss ? 'boss' : 'ordinary', enemy: enemy.id, faction, level, tactic,
    firstSeed, trials, ...outcomes, winPct: (100 * outcomes.victory / trials).toFixed(3),
    turns, hp, spent, netSpirit, xp, secondsPerTurn, xpPerMinute: (60 * xp / (secondsPerTurn * turns)).toFixed(3),
  };
}
