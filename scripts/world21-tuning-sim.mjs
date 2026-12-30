// #21, task-20: подбор пакета настройки новых вещей и боссов 19/26/30.
// Исторический harness: пакет `final` уже внесён в data; `baseline` теперь = настроенные данные.
// Игровые данные не меняются: overrides живут только в памяти процесса (см. world21-tuning-sim.ts).
// Запуск:
//   node scripts/world21-tuning-sim.mjs --variant final --out "$env:TEMP\w21-tuning-final.json"
//   node scripts/world21-tuning-sim.mjs --variant final --only bosses --boss-kits series --boss-levels boss \
//        --boss-ids en_salt_baron,en_smelter,en_helios_zero --boss-seeds 500 --no-counterfactual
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

const sim = await import('./world21-tuning-sim.ts');
hooks.deregister();

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1] !== undefined && !process.argv[index + 1].startsWith('--')) {
    return process.argv[index + 1];
  }
  return fallback;
}
const flag = (name) => process.argv.includes(`--${name}`);

const variant = arg('variant', 'baseline');
const only = String(arg('only', 'all')).split(',').map((s) => s.trim()).filter(Boolean);
const outPath = arg('out', '');
const quiet = flag('quiet');
const result = sim.runTuning({
  variant,
  only,
  dungeonSeeds: Number(arg('dungeon-seeds', '300')),
  bossSeeds: Number(arg('boss-seeds', '1000')),
  weaponSeeds: Number(arg('weapon-seeds', '1000')),
  kits: arg('kits', ''),
  bossKits: arg('boss-kits', ''),
  dungeonIds: arg('dungeon-ids', '') ? String(arg('dungeon-ids', '')).split(',') : undefined,
  bossIds: arg('boss-ids', '') ? String(arg('boss-ids', '')).split(',') : undefined,
  bossLevels: arg('boss-levels', 'both'),
  counterfactual: !flag('no-counterfactual'),
  log: quiet ? undefined : (text) => console.log(text),
});

const inv = result.invariants;
console.log(`Вариант: ${variant} — ${result.package.title}`);
console.log(`Инварианты: старые=${inv.oldUnchanged}, серии=${inv.seriesSame}, ID/цены=${inv.newIdsSame}, ядро боссов=${Object.values(inv.bossesSameCore).every(Boolean)}, поля=${inv.touchedNoForbidden && inv.bossesTouchedAllowed}`);
if (result.xp) {
  const total = Object.keys(result.xp.checks).length;
  const failed = Object.entries(result.xp.checks).filter(([, value]) => !value).map(([key]) => key);
  console.log(`XP: проверок ${total}, провалов ${failed.length}${failed.length ? ': ' + failed.join(',') : ''}; 292/286/258 = ${result.xp.full.none.wins}/${result.xp.full.gates.wins}/${result.xp.full.all.wins}`);
}
if (result.audit) {
  console.log(`Аудит: sell35=${result.audit.newSellPrice35}, req=${result.audit.newReqLevelMatchesSeries}, seriesPriceSum=${result.audit.seriesPriceSumOk}, oldR=${result.audit.oldBaseLevelsEqualOldLevel}, bossFixed=${result.audit.bossLevelsFixed}, noBonuses=${result.audit.newNoBonuses}`);
}
if (result.dungeons) {
  for (const row of result.dungeons) {
    console.log(`${row.dungeonName} L${row.level} ${row.kit}: ${row.clearedPct}% (def ${row.defeats}, boss ${row.defeatsAtBoss}), turns ${row.avgTurnsPerRun}, hpAfter ${row.avgHpAfterClearPct}%`);
  }
}
if (result.bosses) {
  for (const row of result.bosses) {
    console.log(`${row.bossName} L${row.heroLevel} ${row.kit}: win ${row.winPct}%${row.noPhaseWinPct !== undefined && result.options.counterfactual ? ` (noPhase ${row.noPhaseWinPct}%, dW ${row.deltaWinPct})` : ''}, turns ${row.avgTurns}, hpWin ${row.avgHpAfterWinPct}%, phase2 ${row.phase2TriggeredPct}%`);
  }
}
if (result.weapons) {
  for (const scenario of result.weapons.scenarios) {
    const wins = scenario.weapons.map((w) => w.winPct);
    console.log(`${scenario.scenario.label}: побед ${Math.min(...wins)}–${Math.max(...wins)}%`);
  }
}
if (result.catalog) {
  for (const row of result.catalog.seriesWeapons.filter((r) => r.oldWeaponId === 'w_psionic_mg')) {
    console.log(`Оружие L${row.level}: ${row.weaponName} avg ${row.avgRoll} vs MG ${row.oldAvgRoll} (MG better ${row.oldBetterAvg}); HP ${row.heroHp} vs old ${row.oldHeroHp}; parry ${row.heroParryPct}% vs ${row.oldHeroParryPct}%`);
  }
}
if (result.changed) {
  console.log(`Изменено: предметов ${result.changed.items.length}, боссов ${result.changed.bosses.length}`);
}
if (outPath) {
  writeFileSync(outPath, JSON.stringify(result, null, 2));
  console.log(`JSON: ${outPath}`);
}
