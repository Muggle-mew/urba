// #21: первичная симуляция мира трёх карт. Запуск:
//   node scripts/simulate-world21.mjs [--out path.json] [--dungeon-seeds 300] [--boss-seeds 1000]
//                                     [--weapon-seeds 500] [--only dungeons,bosses,weapons,xp,kits]
// Скрипт не меняет правила/данные/UI: только импортирует движок и печатает/сохраняет результаты.
import { registerHooks } from 'node:module';
import { writeFileSync } from 'node:fs';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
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

const sim = await import('./world21-simulation.ts');
hooks.deregister();

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1] !== undefined) return process.argv[index + 1];
  return fallback;
}

const outPath = arg('out', '');
const dungeonSeeds = Number(arg('dungeon-seeds', '300'));
const bossSeeds = Number(arg('boss-seeds', '1000'));
const weaponSeeds = Number(arg('weapon-seeds', '1000'));
const only = String(arg('only', 'all'))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (name) => only.includes('all') || only.includes(name);
const tactic = arg('tactic', 'smart');
sim.setTactic(tactic);
const kitsArg = arg('kits', '');
const kits = kitsArg ? kitsArg.split(',').map((s) => s.trim()).filter(Boolean) : ['series', 'mixed', 'old', 'prev'];
const bossKitsArg = arg('boss-kits', '');
const bossKits = bossKitsArg ? bossKitsArg.split(',').map((s) => s.trim()).filter(Boolean) : ['series', 'mixed', 'prev', 'old'];
const started = Date.now();
const result = {
  meta: {
    node: process.version,
    generatedAt: new Date().toISOString(),
    dungeonSeeds,
    bossSeeds,
    weaponSeeds,
    tactic,
    seeds: 'seed' + 'ы 1..N для каждого варианта; в подземельях seed похода = 1..N, seed боя = mixSeed(seed похода, номер комнаты, 1)',
  },
};

sim.assertEngineApi();

if (want('audit')) {
  result.audit = sim.auditCatalog();
}

if (want('kits')) {
  result.kits = sim.kitTable();
}

if (want('xp')) {
  result.xp = sim.verifyXp();
}

if (want('dungeons')) {
  const t0 = Date.now();
  const { summaries } = sim.simulateDungeons(dungeonSeeds, kits, undefined, (text) => console.log(text));
  result.dungeons = summaries;
  console.log(`Подземелья: ${((Date.now() - t0) / 1000).toFixed(1)} с`);
}

if (want('bosses')) {
  const t0 = Date.now();
  const rows = [];
  for (const cfg of sim.BOSS_CONFIGS) {
    for (const heroLevel of [cfg.minLevel, cfg.bossLevel]) {
      for (const kit of bossKits) {
        const summary = sim.simulateBoss(cfg, heroLevel, kit, bossSeeds, true);
        rows.push(summary);
        console.log(
          `${summary.bossName} · герой ур.${heroLevel} · ${kit}: побед ${summary.winPct}% (без фазы ${summary.noPhaseWinPct}%), ходов ${summary.avgTurns}, фаза 2 в ${summary.phase2TriggeredPct}%`,
        );
      }
    }
  }
  result.bosses = rows;
  console.log(`Боссы: ${((Date.now() - t0) / 1000).toFixed(1)} с`);
}

if (want('weapons')) {
  const t0 = Date.now();
  result.weapons = sim.simulateWeapons(weaponSeeds);
  for (const scenario of result.weapons.scenarios) {
    console.log(`\n${scenario.scenario.label}`);
    for (const weapon of scenario.weapons) {
      console.log(`  ${weapon.name}: побед ${weapon.winPct}%, ходов ${weapon.avgTurns}, HP после победы ${weapon.avgHpAfterWin}`);
    }
  }
  console.log(`Оружие: ${((Date.now() - t0) / 1000).toFixed(1)} с`);
}

if (want('catalog')) {
  result.catalog = {
    comparisons: sim.catalogComparisons([4, 5, 6, 7, 8, 9, 10, 14, 19, 22, 26, 28, 30]),
    seriesWeapons: sim.seriesWeaponSweep([10, 13, 16, 19, 22, 25, 28, 30]),
  };
}

result.meta.elapsedSec = Math.round((Date.now() - started) / 100) / 10;
if (outPath) {
  writeFileSync(outPath, JSON.stringify(result, null, 2));
  console.log(`\nJSON: ${outPath}`);
}

if (result.xp) {
  console.log('\nXP-модель:', JSON.stringify({
    checks: result.xp.checks,
    scenarios: result.xp.scenarios,
    thresholdSum: result.xp.thresholdSum,
    questRewardSum: result.xp.questRewardSum,
    bossRewardSum: { exp: result.xp.bossRewardSum.exp, gold: result.xp.bossRewardSum.gold },
  }, null, 1));
}
