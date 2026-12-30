// Исследование #3 для #12. Только симуляция, без записи игрового состояния.
import { createBattle, createInitialState, createRng, recalcDerived, resolveTurn } from '../packages/engine/src/index.ts';
import { FACTIONS, STARTING_STATS } from '../packages/shared/src/index.ts';
import type { Faction } from '../packages/shared/src/types.ts';
import { actionFor } from './combat-research.ts';

export const plans = ['T1', 'Z1', 'T2'] as const;
type Plan = typeof plans[number];
type Profile = Faction | 'neutral';

export function prepareC0(profile: Profile) {
  // У «Анархии» только стартовые прибавки к характеристикам. Заменяем их исходными значениями.
  const game = createInitialState(profile === 'neutral' ? 'anarchy' : profile, 'Старт', 0, 0);
  if (profile === 'neutral') {
    const f = FACTIONS.anarchy;
    if (f.hpBonus || f.spiritBonus || f.critBonus || f.damageMultiplier !== 1) {
      throw new Error('Проверьте модель нейтрала после изменения бонусов Анархии');
    }
    game.character.stats = { ...STARTING_STATS };
    const derived = recalcDerived(game.character, game.equipment);
    game.character.hp = derived.maxHp;
    game.character.spirit = derived.maxSpirit;
  }
  return game;
}

export function fightC0(profile: Profile, plan: Plan, seed: number) {
  const rng = createRng(seed);
  let battle = createBattle(prepareC0(profile), 'en_raider', 0);
  if (profile === 'neutral') battle.player.abilities = [];
  while (battle.status === 'ongoing') {
    battle = resolveTurn(battle, actionFor(plan, battle.turn), rng);
  }
  return battle;
}

export function measureC0(profiles: Profile[], plan: Plan, trials: number) {
  const totals = { victory: 0, defeat: 0, draw: 0, turns: 0, hp: 0 };
  for (const profile of profiles) {
    for (let seed = 1; seed <= trials; seed++) {
      const battle = fightC0(profile, plan, seed);
      if (battle.status === 'ongoing') throw new Error('Незавершённый бой');
      totals[battle.status]++;
      totals.turns += battle.history.length;
      totals.hp += battle.player.hp;
    }
  }
  return totals;
}
