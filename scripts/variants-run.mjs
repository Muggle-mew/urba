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
const { plans, series } = await import('./variants.ts');
const { enemies, factions } = await import('./combat-research.ts');
hooks.deregister();
const output = '.tmp/variants.csv';

if (!isMainThread) {
  const rows = [];
  let order = 0;
  for (const enemy of enemies.filter(e => !e.boss)) {
    for (const faction of factions) {
      for (const { zone, rule } of plans) {
        if (order % workerData.count === workerData.index) {
          rows.push({ order, result: series(enemy, faction, zone, rule) });
        }
        order++;
      }
    }
    if (workerData.index === 0) console.log('Первая группа прошла:', enemy.name);
  }
  parentPort.postMessage(rows);
} else {
  const count = 6;
  const jobs = Array.from({ length: count }, (_, index) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { index, count }, argv: process.argv.slice(2) });
    let result;
    worker.once('message', rows => { result = rows; });
    worker.once('error', reject);
    worker.once('exit', code => {
      if (code || !result) reject(new Error('Не завершён расчёт группы ' + index));
      else resolve(result);
    });
  }));
  const rows = (await Promise.all(jobs)).flat().sort((a, b) => a.order - b.order).map(job => job.result);
  const csv = [Object.keys(rows[0]).join(','), ...rows.map(r => Object.values(r).join(','))].join('\n') + '\n';
  mkdirSync('.tmp', { recursive: true });
  writeFileSync(output, csv);
  console.log('Сценариев:', rows.length, 'Боёв:', rows.reduce((sum, r) => sum + r.trials, 0));
  console.log('Результаты записаны в', output);
}
