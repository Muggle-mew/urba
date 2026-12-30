// Исследование #3. Меняется только входное состояние локальной симуляции.
import { applyDefeatWithXp, createRng, resolveTurn } from '../packages/engine/src/index.ts';
import type { BattleState, EnemyDef, Faction, PlayerAction } from '../packages/shared/src/types.ts';
import { actionFor, prepare, secondsPerTurn, zoneTactics } from './combat-research.ts';

export const trials = 1000;
export const rules = {
  base: { factor: 1, cost: 0 },
  D50: { factor: 0.50, cost: 0 },
  D60: { factor: 0.60, cost: 0 },
  D70: { factor: 0.70, cost: 0 },
  D75: { factor: 0.75, cost: 0 },
  C2: { factor: 1, cost: 2 },
  C3: { factor: 1, cost: 3 },
  C5: { factor: 1, cost: 5 },
} as const;
type Variant = keyof typeof rules;
type Zone = typeof zoneTactics[number];

export const plans = zoneTactics.flatMap(zone =>
  (Object.keys(rules) as Variant[])
    .filter(rule => rule === 'base' || actionFor(zone, 1).attackZones.length === 2)
    .map(rule => ({ zone, rule })));

export function variantTurn(state: BattleState, plan: PlayerAction, variant: Variant, rng: ReturnType<typeof createRng>) {
  const { factor, cost } = rules[variant];
  const pair = plan.attackZones.length === 2;
  const fallback = pair && state.player.spirit < cost;
  const action = fallback ? { ...plan, attackZones: plan.attackZones.slice(0, 1) } : plan;
  const paid = pair && !fallback ? cost : 0;
  const initial = state.player.damageMultiplier;
  // На один ход масштабируем оба удара до брони, без повторного накопления коэффициента.
  const input = pair && !fallback && variant !== 'base'
    ? { ...state, player: { ...state.player, spirit: state.player.spirit - paid, damageMultiplier: initial * factor } }
    : state;
  const next = resolveTurn(input, action, rng);
  next.player.damageMultiplier = initial;
  return { next, paid, fallback };
}

export function series(enemy: EnemyDef, faction: Faction, zone: Zone, variant: Variant, n = trials) {
  const { game, battle } = prepare(faction, enemy, 'A');
  const action = actionFor(zone, 1);
  const outcomes = { victory: 0, defeat: 0, draw: 0 };
  let turns = 0, hp = 0, spent = 0, net = 0, singles = 0, fallbackBattles = 0;
  const lengths = [];
  for (let seed = 1; seed <= n; seed++) {
    let state = battle;
    const rng = createRng(seed);
    const before = singles;
    while (state.status === 'ongoing') {
      const { next, paid, fallback } = variantTurn(state, action, variant, rng);
      state = next;
      spent += paid;
      if (fallback) singles++;
    }
    if (singles > before) fallbackBattles++;
    turns += state.history.length;
    lengths.push(state.history.length);
    hp += state.player.hp;
    net += battle.player.spirit - state.player.spirit;
    outcomes[state.status]++;
  }
  lengths.sort((a,b) => a - b);
  const defeatXp = applyDefeatWithXp(game, enemy.rewards.exp, 0).rewards.exp;
  const xp = outcomes.victory * enemy.rewards.exp + outcomes.defeat * defeatXp;
  return {
    enemy: enemy.id, faction, zone, variant, trials: n, ...outcomes, winPct: 100 * outcomes.victory / n,
    turns, avgTurns: turns / n, medianTurns: (lengths[Math.floor(n/2)] + lengths[Math.floor((n-1)/2)]) / 2,
    avgHp: hp / n, avgSpent: spent / n, avgNetSpent: net / n, fallbackTurns: singles, fallbackBattles,
    xp, xpPerMinute: (60 * xp / (secondsPerTurn * turns)).toFixed(3),
  };
}
