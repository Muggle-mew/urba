import { prepareNovice, trial, trials } from './bunker.ts';

export function mixedStart() {
  return prepareNovice(4, true, 'mixed').game;
}

export function mixedResults(full: boolean, count = trials) {
  const start = mixedStart();
  const row = {
    mode: full ? 'route' : 'solo', starts: count, reached: 0, phase2: 0, victory: 0, defeat: 0, draw: 0,
    bossDefeat: 0, bossDraw: 0, winsAfterPhase2: 0, lossesAfterPhase2: 0, drawsAfterPhase2: 0,
    totalBossTurns: 0, totalHpAtBoss: 0, totalLevelAtBoss: 0, stimUsed: 0,
  };
  for (let seed = 1; seed <= count; seed++) {
    const r = trial(start, seed, full, false);
    row.reached += r.reached;
    row.phase2 += r.phase2;
    row.victory += r.victory;
    row.defeat += r.defeat;
    row.draw += r.draw;
    row.bossDefeat += r.reached * r.defeat;
    row.bossDraw += r.bossDraw;
    row.winsAfterPhase2 += r.phase2 * r.victory;
    row.lossesAfterPhase2 += r.phase2 * r.defeat;
    row.drawsAfterPhase2 += r.phase2 * r.draw;
    row.totalBossTurns += r.bossTurns;
    row.totalHpAtBoss += r.hpAtBoss;
    row.totalLevelAtBoss += r.levelAtBoss;
    row.stimUsed += r.stim;
  }
  return row;
}
