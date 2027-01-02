// task-28: CLI Рє scripts/one-zone-balance-research.ts. Р—Р°РїСѓСЃРє РёР· РєРѕСЂРЅСЏ:
//   node scripts/run-one-zone-balance-research.mjs --suite e,b,bosses --seeds 200 --out .tmp/one-zone-e.json
//   node scripts/run-one-zone-balance-research.mjs --suite e,b,bosses --seeds 3000 --seed-start 1 --out .tmp/calibration.json
//   node scripts/run-one-zone-balance-research.mjs --suite e,b,bosses --seeds 3000 --seed-start 3001 --out .tmp/holdout.json
// Р”Р»СЏ Р±РѕСЃСЃРѕРІ seed'С‹ 1..N (--boss-seeds); РїРѕРґР·РµРјРµР»СЊСЏ вЂ” seed РїРѕС…РѕРґР° 1..N (--dungeon-seeds).
import { registerHooks } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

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

const research = await import('./one-zone-balance-research.ts');
hooks.deregister();

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1] !== undefined && !process.argv[index + 1].startsWith('--')) {
    return process.argv[index + 1];
  }
  return fallback;
}
const flag = (name) => process.argv.includes(`--${name}`);
const list = (name, fallback) => String(arg(name, fallback)).split(',').map((s) => s.trim()).filter(Boolean);

const options = {
  suite: list('suite', 'e,b,bosses'),
  seeds: Number(arg('seeds', '200')),
  seedStart: Number(arg('seed-start', '1')),
  kits: list('kits', 'series,prev,mixed,old'),
  tactics: list('tactics', 'smart,fixed'),
  species: arg('species', '') ? list('species', '') : undefined,
  levels: arg('levels', '') ? list('levels', '').map(Number) : undefined,
  levelsMode: arg('levels-mode', 'actual'),
  bossSeeds: arg('boss-seeds', '') ? Number(arg('boss-seeds', '')) : undefined,
  dungeonSeeds: arg('dungeon-seeds', '') ? Number(arg('dungeon-seeds', '')) : undefined,
  dungeonPolicy: arg('dungeon-policy', 'full'),
  weaponSeeds: arg('weapon-seeds', '') ? Number(arg('weapon-seeds', '')) : undefined,
  counterfactual: flag('counterfactual'),
  primaryTactic: arg('primary-tactic', 'smart'),
  quiet: flag('quiet'),
  out: arg('out', ''),
};
if (!['actual', 'all'].includes(options.levelsMode)) throw new Error('--levels-mode: actual|all');

const started = Date.now();
const result = research.runResearch(options);
result.meta.elapsedSec = Math.round((Date.now() - started) / 100) / 10;
for (const line of research.summarize(result)) console.log(line);
console.log(`Р“РѕС‚РѕРІРѕ Р·Р° ${result.meta.elapsedSec} СЃ${result.acceptance ? `; E series ${result.acceptance.e.passed}/${result.acceptance.e.checked}, other ${result.acceptance.eOther.passed}/${result.acceptance.eOther.checked}, bosses ${result.acceptance.bosses.passed}/${result.acceptance.bosses.checked}` : ''}`);
if (options.out) {
  mkdirSync(dirname(options.out), { recursive: true });
  writeFileSync(options.out, JSON.stringify(result, null, 2));
  console.log(`JSON: ${options.out}`);
}
