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
const { retry } = await import('./retry.ts');
hooks.deregister();

const allItems = process.argv.includes('--all-items');
if (!isMainThread) {
  const rows = [];
  for (const single of [true, false]) rows.push(...retry(workerData.level, workerData.bought, single, undefined, workerData.allItems));
  parentPort.postMessage(rows);
} else {
  const jobs = [];
  for (const level of [4, 5, 6]) for (const bought of [false, true]) {
    jobs.push(new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { level, bought, allItems } });
      worker.once('message', resolve);
      worker.once('error', reject);
    }));
  }
  const rows = (await Promise.all(jobs)).flat();
  if (rows.length !== 60 || rows.some(r => Object.values(r).some(v => typeof v === "number" && !Number.isFinite(v)))) throw Error("Неполные данные");
  // Сохраняем исходную схему контрольного CSV для побайтового сравнения.
  if (!allItems) for (const row of rows) {
    for (const key of ['medkits', 'returnSmall', 'returnKits', 'finalKits']) delete row[key];
  }
  const csv = [Object.keys(rows[0]).join(','), ...rows.map(r => Object.values(r).join(','))].join('\n') + '\n';
  mkdirSync('.tmp', { recursive: true });
  const path = allItems ? '.tmp/retry-all-items.csv' : '.tmp/retry.csv';
  writeFileSync(path, csv);
  console.log('Походов:', rows.reduce((s, r) => s + r.starts, 0), 'Результаты в', path);
}
