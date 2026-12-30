// Из корня проекта: node scripts/first-fight.mjs (Node 24).
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';

const hooks = registerHooks({
  resolve(id, context, next) {
    if (id === '@urba/shared') return next(new URL('../packages/shared/src/index.ts', import.meta.url).href, context);
    try {
      return next(id, context);
    } catch (error) {
      if (id.startsWith('.') && error.code === 'ERR_MODULE_NOT_FOUND') return next(id + '.ts', context);
      if (id.startsWith('.') && error.code === 'ERR_UNSUPPORTED_DIR_IMPORT') return next(id + '/index.ts', context);
      throw error;
    }
  },
});
const { createInitialState, createBattle, resolveTurn, createRng } = await import('../packages/engine/src/index.ts');
const { FACTIONS } = await import('../packages/shared/src/index.ts');
hooks.deregister();

console.log('| Фракция | Зоны | Победы | Поражения | Ничьи | Победы, % | Ходов в среднем |');
console.log('|---|---|---:|---:|---:|---:|---:|');
for (const faction of Object.keys(FACTIONS)) {
  const game = createInitialState(faction, 'Старт', 0, 0);
  assert.equal(game.character.level, 1);
  for (const attackZones of [[2], [1], [1, 2]]) {
    const count = { victory: 0, defeat: 0, draw: 0 };
    let turns = 0;
    const trials = 3000;
    for (let seed = 1; seed <= trials; seed++) {
      const rng = createRng(seed);
      let battle = createBattle(game, 'en_raider', 0);
      while (battle.status === 'ongoing') {
        battle = resolveTurn(battle, { attackZones: [...attackZones], defenseZones: [2, 3] }, rng);
      }
      count[battle.status]++;
      turns += battle.history.length;
    }
    const { victory, defeat, draw } = count;
    assert.equal(victory + defeat + draw, trials);
    console.log('|', [faction, attackZones.join('+'), victory, defeat, draw,
      (100 * victory / trials).toFixed(2), (turns / trials).toFixed(2)].join(' | '), '|');
  }
}
