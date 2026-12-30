// Из корня проекта: node scripts/neutral-run.mjs (Node 24).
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
const { plans, measureC0 } = await import('./neutral-c0.ts');
const { factions, TRIALS } = await import('./combat-research.ts');
hooks.deregister();

console.log('| Старт | Тактика | Победы | Поражения | Ничьи | Победы, % | Ходы | HP |');
console.log('|---|---|---:|---:|---:|---:|---:|---:|');
for (const [label, profiles] of [['C0', factions], ['Нейтрал', ['neutral']]]) {
  for (const plan of plans) {
    const { victory, defeat, draw, turns, hp } = measureC0(profiles, plan, TRIALS);
    const n = profiles.length * TRIALS;
    assert.equal(victory + defeat + draw, n);
    const avg = value => (value / n).toFixed(2);
    console.log('|', [label, plan, victory, defeat, draw, avg(100 * victory), avg(turns), avg(hp)].join(' | '), '|');
  }
}
