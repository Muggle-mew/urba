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
const { factions, prepare, trial, trials, chargeTrial } = await import('./bunker.ts');
hooks.deregister();
const reserve = isMainThread ? process.argv.includes('--reserve') : workerData.reserve;
const charge = isMainThread ? process.argv.includes('--charge') : workerData.charge;
const preFight = process.argv.includes('--pre-fight');
const neutral = isMainThread ? process.argv.includes('--neutral') : workerData.neutral;
if (Number(neutral) + Number(preFight) + Number(charge) + Number(reserve) > 1) throw Error('Выберите один режим');
const scenarios = reserve ? [4, 7].flatMap(level => factions.flatMap(faction =>
  ['base', 'C3', 'C5'].flatMap(rule => [false, true].map(save =>
    ({ level, faction, full: true, heal: true, rule, save }))))) : charge ? [4, 7].flatMap(level => factions.flatMap(faction =>
  [false, true].flatMap(heal => ['base', 'C2', 'C3', 'C5'].map(rule =>
    ({ level, faction, full: true, heal, rule }))))) : neutral ? [4, 5, 6, 7].flatMap(level =>
  ['neutral', ...factions].flatMap(faction =>
    (faction === 'neutral' ? ['solo', 'route', 'noStim'] : ['solo', 'route'])
      .map(mode => ({ level, faction, full: mode !== 'solo', heal: false, mode })))) : [4, 7].flatMap(level => factions.flatMap(faction =>
  [false, true].flatMap(full => [false, true].map(heal => ({ level, faction, full, heal })))));
if (!isMainThread) {
  const rows = [];
  for (const [index, config] of scenarios.entries()) {
    if (index % workerData.count !== workerData.index) continue;
    const { level, faction, full, heal } = config;
    if (workerData.preFight && !full) continue;
    const { game, derived, cost } = prepare(faction, level);
    const sums = {};
    for (let seed = 1; seed <= trials; seed++) {
      const run = charge || reserve
        ? chargeTrial(game, seed, heal, config.rule, config.save)
        : trial(game, seed, full, heal, workerData.preFight, config.mode !== 'noStim');
      for (const [name, value] of Object.entries(run)) sums[name] = (sums[name] ?? 0) + value;
    }
    rows.push({ index, ...config, trials, cost, ...game.character.stats,
      maxHp: derived.maxHp, maxCharge: derived.maxSpirit, minDamage: derived.minDamage,
      maxDamage: derived.maxDamage, damageMultiplier: derived.damageMultiplier,
      crit: derived.critChance, dodge: derived.dodgeChance, parry: derived.parryChance, ...sums });
  }
  parentPort.postMessage(rows);
} else {
  const count = 4;
  const groups = await Promise.all(Array.from({ length: count }, (_, index) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { index, count, preFight, neutral, charge, reserve } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  const rows = groups.flat().sort((a, b) => a.index - b.index);
  const expected = scenarios.filter(s => !preFight || s.full);
  if (rows.length !== expected.length || rows.some((row, i) =>
    Object.entries(expected[i]).some(([key, value]) => row[key] !== value))) {
    throw Error('Набор результатов не совпал с планом эксперимента');
  }
  mkdirSync('.tmp', { recursive: true });
  const target = reserve ? '.tmp/reserve.csv' : charge ? '.tmp/charge.csv' : neutral ? '.tmp/bunker-neutral.csv' : preFight ? '.tmp/bunker-pre-fight.csv' : '.tmp/bunker.csv';
  writeFileSync(target, [Object.keys(rows[0]), ...rows.map(r => Object.values(r))]
    .map(row => row.join(',')).join('\n') + '\n');
  console.log(rows.length, 'сценариев по', trials, 'попыток →', target);
}
