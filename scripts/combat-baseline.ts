// Node.js 24. Ручной запуск из корня проекта: node scripts/combat-baseline.ts
import { registerHooks } from 'node:module';
import type { AttackZone, PlayerAction } from '../packages/shared/src/types.ts';

// Пакеты проекта используют разрешение путей bundler. Для запуска без Vite
// дополняем только относительные пути TS-модулей в рамках текущего процесса.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith('.') || !(error instanceof Error) || !('code' in error)) throw error;
      if (error.code === 'ERR_UNSUPPORTED_DIR_IMPORT') return nextResolve(specifier + '/index.ts', context);
      if (error.code === 'ERR_MODULE_NOT_FOUND') return nextResolve(specifier + '.ts', context);
      throw error;
    }
  },
});
const { createInitialState, createBattle, createRng, resolveTurn } = await import('../packages/engine/src/index.ts');
hooks.deregister();

// Одна зона атаки и одна зона защиты (решение автора 02.01.2027).
const scenarios: { attack: AttackZone[]; defense: AttackZone[]; opening?: string }[] = [
  { attack: [2], defense: [2] },
  { attack: [2], defense: [1] },
  { attack: [1], defense: [1] },
  { attack: [1], defense: [2] },
  { attack: [3], defense: [1], opening: 'combo_rip' },
];
const trials = 1000;
const game = createInitialState('rusted', 'Тест', 0);
console.log('Ржавые против рейдера. Начальное здоровье', game.character.hp, 'Заряд', game.character.spirit);
console.log('Атака | Защита | Первый ход | Победы | Поражения | Ничьи | Медиана ходов | Среднее HP');
for (const { attack, defense, opening } of scenarios) {
  const lengths: number[] = [];
  const outcomes = { victory: 0, defeat: 0, draw: 0 };
  let remainingHp = 0;
  for (let seed = 1; seed <= trials; seed++) {
    const rng = createRng(seed);
    let battle = createBattle(game, 'en_raider', seed);
    while (battle.status === 'ongoing') {
      const action: PlayerAction = opening && battle.turn === 1
        ? { attackZones: attack, defenseZones: defense, comboId: opening }
        : { attackZones: attack, defenseZones: defense };
      battle = resolveTurn(battle, action, rng);
    }
    lengths.push(battle.history.length);
    outcomes[battle.status]++;
    remainingHp += battle.player.hp;
  }
  lengths.sort((a, b) => a - b);
  const median = (lengths[Math.floor((trials - 1) / 2)] + lengths[Math.floor(trials / 2)]) / 2;
  console.log([
    attack.join('+'), defense.join('+'), opening ?? 'обычный', outcomes.victory,
    outcomes.defeat, outcomes.draw, median, (remainingHp / trials).toFixed(3),
  ].join(' | '));
}
