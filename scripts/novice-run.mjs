// Node.js 24. Разрешаем относительные импорты пакетов как в scripts/combat-baseline.ts.
import { registerHooks } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    // На Windows pnpm может разместить физическую копию в node_modules.
    // Node не снимает типы из таких .ts, поэтому берём исходник рабочего дерева.
    if (specifier === '@urba/shared') {
      return nextResolve(new URL('../packages/shared/src/index.ts', import.meta.url).href, context);
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith('.')) throw error;
      if (error.code === 'ERR_UNSUPPORTED_DIR_IMPORT') return nextResolve(specifier + '/index.ts', context);
      if (error.code === 'ERR_MODULE_NOT_FOUND') return nextResolve(specifier + '.ts', context);
      throw error;
    }
  },
});
const { prepareNovice, runRoute, trials } = await import('./bunker.ts');
hooks.deregister();

const scenarios = [];
for (const level of [4, 5, 6]) for (const plan of ['unused', 'strength', 'dexterity', 'mixed'])
  for (const bought of [false, true]) for (const single of [true, false])
    scenarios.push({level, plan, bought, single});

if (isMainThread) {
  const count = 4;
  const groups = await Promise.all(Array.from({length: count}, (_, index) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), {workerData: {index, count}});
      worker.once('message', resolve);
      worker.once('error', reject);
    })));
  const rows = groups.flat().sort((a,b) => a.index - b.index);
  if (rows.length !== scenarios.length || rows.some((r,i) => r.index !== i ||
      r.victory + r.defeat + r.draw !== trials || r.heals || r.victory > r.reached))
    throw Error('Нарушен протокол походов');
  mkdirSync('.tmp', {recursive:true});
  writeFileSync('.tmp/novice.csv', [Object.keys(rows[0]), ...rows.map(r => Object.values(r))]
    .map(row => row.join(',')).join('\n') + '\n');
  console.log(rows.length * trials, 'походов');
} else {
  const rows = [];
  for (const [index, config] of scenarios.entries()) {
    if (index % workerData.count !== workerData.index) continue;
    const {level, plan, bought, single} = config;
    const {game, cost, derived} = prepareNovice(level, bought, plan);
    const sums = {};
    for (let seed = 1; seed <= trials; seed++) {
      const {out} = runRoute(game, seed, single);
      for (const [key, value] of Object.entries(out)) sums[key] = (sums[key] ?? 0) + value;
    }
    rows.push({index, ...config, trials, cost, ...game.character.stats, maxHp: derived.maxHp, ...sums});
  }
  parentPort.postMessage(rows);
}
