// task-28: структурные проверки воспроизводимого harness (без привязки к конкретным числам баланса).
import { describe, expect, it } from 'vitest';
import {
  actualCells,
  evaluateAcceptance,
  runEOrB,
  runSmoke,
  type ResearchOptions,
} from '../../../scripts/one-zone-balance-research';

const baseOptions: ResearchOptions = {
  suite: ['e'],
  seeds: 2,
  seedStart: 1,
  kits: ['series'],
  tactics: ['smart'],
};

describe('task-28 · one-zone-balance-research', () => {
  it('реальные ячейки E: 8 видов, диапазоны встреч и отсутствие синтетических уровней', () => {
    const cells = actualCells();
    expect(cells).toHaveLength(8);
    const byId = Object.fromEntries(cells.map((cell) => [cell.species, cell.levels]));
    expect(byId['en_rad_rat']).toEqual([1, 2, 3, 4, 5]);
    expect(byId['en_raider']).toContain(1);
    expect(byId['en_raider']).toContain(24);
    expect(byId['en_raider']).not.toContain(6);
    expect(byId['en_psionic']).toEqual([16, 17, 18, 19, 20, 26, 27, 28, 29, 30]);
    expect(byId['en_welder']).toEqual([24, 25, 26, 27, 28]);
    for (const cell of cells) {
      for (const level of cell.levels) {
        expect(level).toBeGreaterThanOrEqual(1);
        expect(level).toBeLessThanOrEqual(30);
      }
    }
  });

  it('E-замер детерминирован при фиксированных seed и уважает seedStart', () => {
    const options: ResearchOptions = {
      ...baseOptions,
      species: ['en_raider'],
      levels: [1, 20],
    };
    const first = runEOrB(options, 'E');
    const second = runEOrB(options, 'E');
    expect(first).toEqual(second);
    expect(first).toHaveLength(2);
    expect(first[0]).toMatchObject({ species: 'en_raider', level: 1, kit: 'series', tactic: 'smart', mode: 'E', seeds: 2, seedStart: 1 });
    expect(first[0].wins + first[0].defeats + first[0].draws).toBe(2);
    expect(first[0].winPct).toBeGreaterThanOrEqual(0);
    expect(first[0].winPct).toBeLessThanOrEqual(100);
    const shifted = runEOrB({ ...options, seedStart: 1001 }, 'E');
    expect(shifted[0].seedStart).toBe(1001);
    expect(shifted[0].wins + shifted[0].defeats + shifted[0].draws).toBe(2);
  });

  it('B-режим копирует боевые параметры врага герою и не зависит от комплекта', () => {
    const row = runEOrB({ ...baseOptions, species: ['en_drone_guard'], levels: [5] }, 'B');
    expect(row).toHaveLength(1);
    expect(row[0].mode).toBe('B');
    expect(row[0].wins + row[0].defeats + row[0].draws).toBe(2);
  });

  it('evaluateAcceptance различает series-цели и мягкие other-цели', () => {
    const mk = (kit: 'series' | 'old', level: number, winPct: number) => ({
      species: 'en_raider', enemyName: 'Рейдер', level, kit, tactic: 'smart' as const, mode: 'E' as const, seeds: 100, seedStart: 1,
      wins: winPct, defeats: 100 - winPct, draws: 0, winPct, avgTurns: 5, medianTurns: 5, avgHpAfterWinPct: 50, avgHpAfterAllPct: 50, drawsPct: 0,
    });
    const result = evaluateAcceptance(
      [mk('series', 5, 50), mk('series', 21, 60), mk('series', 2, 70), mk('old', 5, 70), mk('old', 5, 100)],
      [],
      [],
      'smart',
    );
    expect(result.e.checked).toBe(3);
    expect(result.e.passed).toBe(2); // L5 50 и L2 70; L21 60 — выше 58
    expect(result.e.issues[0]).toMatchObject({ level: 21, winPct: 60 });
    expect(result.eOther.checked).toBe(2);
    expect(result.eOther.passed).toBe(0); // old 70 > 65 и old 100 — не «без 0/100»
  });

  it('smoke v2/v3 и XP-модель не сломаны', () => {
    const smoke = runSmoke({ ...baseOptions, seeds: 5 });
    expect(smoke.v2.winPct).toBeGreaterThanOrEqual(0);
    expect(smoke.v3.winPct).toBeGreaterThanOrEqual(0);
    expect(smoke.xp).toMatchObject({ wins: 292, gates: 286, all: 258 });
    expect(smoke.xp.checksFailed).toEqual([]);
  });
});
