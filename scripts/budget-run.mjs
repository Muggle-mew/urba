// Из корня проекта: node scripts/budget-run.mjs (Node 24).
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
import { mkdirSync, writeFileSync } from 'node:fs';
const { policies, budget } = await import('./budget.ts');
hooks.deregister();
const trials = 3000;
const rows = [];
for (const mixed of [false, true]) for (const policy of policies) for (const tactic of ['T1', 'T2']) {
  const results = Array.from({ length: trials }, (_, i) => budget(i + 1, tactic, policy, mixed));
  for (const level of [4, 5, 6]) {
    const runs = results.map(c => c.find(r => r.level === level));
    assert.ok(runs.every(Boolean));
    const total = key => runs.reduce((sum, r) => sum + (r[key] ?? 0), 0);
    const percentile = (key, p) => runs.map(r => r[key]).sort((a,b) => a-b)[Math.ceil(p * trials)-1];
    const row = { mixed, policy, tactic, level, trials };
    for (const key of Object.keys(runs[0])) if (key !== 'level') row[key] = total(key);
    row.afforded = runs.filter(r => r.firstKit > 0).length;
    row.noLoss = runs.filter(r => !r.defeats).length;
    for (const p of [10, 50, 90]) row['goldP' + p] = percentile('gold', p / 100);
    rows.push(row);
  }
}
mkdirSync('.tmp', {recursive:true});
writeFileSync('.tmp/budget.csv', [Object.keys(rows[0]), ...rows.map(r => Object.values(r))]
  .map(row => row.join(',')).join('\n') + '\n');
console.log(rows.length, 'срезов → .tmp/budget.csv');
