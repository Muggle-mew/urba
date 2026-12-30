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
const { modes, factions, enemies, tactics, zoneTactics, simulate } = await import('./combat-research.ts');
hooks.deregister();
const zones = process.argv.includes('--zones');
const output = zones ? '.tmp/attack-zones.csv' : '.tmp/combat-research.csv';

if (!isMainThread) {
  const rows = [];
  // Встречи с защитным ИИ значительно длиннее. Делим каждого врага между потоками.
  let scenario = 0;
  for (const enemy of enemies) {
    if (zones && enemy.boss) continue;
    for (const mode of modes) {
      for (const faction of factions) {
        for (const tactic of (zones ? zoneTactics : tactics)) {
          if (scenario++ % workerData.count === workerData.index) {
            rows.push({ order: scenario, result: simulate(mode, faction, enemy, tactic) });
          }
        }
      }
    }
    if (workerData.index === 0) console.log('Идёт расчёт. Первая группа прошла:', enemy.name);
  }
  parentPort.postMessage(rows);
} else {
  const count = zones ? 6 : 3;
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
