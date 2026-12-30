import { expect, it } from 'vitest';
import { mixedResults, mixedStart } from '../../../scripts/mixed.ts';

it('изолирует mixed уровня 4 от накоплений и повторных походов', () => {
  const game = mixedStart();
  expect(game.character).toMatchObject({
    level: 4, exp: 0, hp: 141, spirit: 30, freePoints: 0,
    stats: { strength: 10, dexterity: 9, intelligence: 5, intuition: 5 },
  });
  expect(game.gold).toBe(0);
  expect(game.inventory.filter(i => i.id === 'p_small_stim')).toHaveLength(1);
  expect(game.equipment.weapon?.id).toBe('w_assault_rifle');
  expect(game.equipment.head?.id).toBe('h_army_helmet');
});

it.each([false, true])('разделяет старты, встречи и вторую фазу, полный поход %s', full => {
  const r = mixedResults(full, 32);
  expect(r.starts).toBe(32);
  expect(r.victory + r.defeat + r.draw).toBe(r.starts);
  expect(r.victory + r.bossDefeat + r.bossDraw).toBe(r.reached);
  expect(r.winsAfterPhase2 + r.lossesAfterPhase2 + r.drawsAfterPhase2).toBe(r.phase2);
  expect(r.phase2).toBeLessThanOrEqual(r.reached);
  expect(r.reached).toBeLessThanOrEqual(r.starts);
  if (!full) {
    expect(r.totalHpAtBoss).toBe(141 * r.starts);
    expect(r.stimUsed).toBe(0);
  } else {
    expect(r.stimUsed).toBeGreaterThan(0);
    expect(r.totalLevelAtBoss).toBeGreaterThan(4 * r.reached);
  }
});
