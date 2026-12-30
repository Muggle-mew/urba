import { createBattle, createRng } from '@urba/engine';
import { variantTurn } from '../../../scripts/variants.ts';
import { expect, it } from 'vitest';
import { chargeTrial, prepare, trial } from '../../../scripts/bunker.ts';

it.each([true, false])('нулевая цена воспроизводит полный C1, лечение %s', heal => {
  const { game } = prepare('ark', 4);
  for (let seed = 1; seed <= 8; seed++) {
    expect(chargeTrial(game, seed, heal, 'base')).toEqual({
      ...trial(game, seed, true, heal, true), singles: 0, paid: 0, missedHeal: 0,
    });
  }
});

it.each([2, 3, 5] as const)('цена %i списана только за парные атаки', cost => {
  const { game } = prepare('ark', 4);
  let heals = 0, singles = 0;
  for (let seed = 1; seed <= 32; seed++) {
    const r = chargeTrial(game, seed, true, `C${cost}`);
    expect(r.paid).toBe(cost * (r.turns - r.heals - r.singles));
    expect(r.victory + r.defeat + r.draw).toBe(1);
    expect(r.charge).toBeGreaterThanOrEqual(0);
    heals += r.heals;
    singles += r.singles;
  }
  expect(heals).toBeGreaterThan(0);
  if (cost === 5) expect(singles).toBeGreaterThan(0);
});

it.each([
  ['C3', [3, 2, 4, 3]],
  ['C5', [3, 5, 2, 4]],
] as const)('%s меняет достижимость порога лечения на обычных атаках', (rule, expected) => {
  const { game } = prepare('ark', 4);
  let state = createBattle(game, 'en_boss_psionic', 1);
  state.player.spirit = 3;
  const rng = createRng(1);
  const trace = [3];
  for (let turn = 0; turn < 3; turn++) {
    state = variantTurn(state, { attackZones: [1, 2], defenseZones: [2, 3] }, rule, rng).next;
    expect(state.status).toBe('ongoing');
    trace.push(state.player.spirit);
  }
  expect(trace).toEqual(expected);
});

it('резерв меняет C3 только при необходимости лечения и сохраняет оплату', () => {
  const { game } = prepare('ark', 4);
  let changes = 0;
  for (let seed = 1; seed <= 32; seed++) {
    const saved = chargeTrial(game, seed, true, 'C3', true);
    const normal = chargeTrial(game, seed, true, 'C3');
    if (saved.heals !== normal.heals) changes++;
    expect(saved.paid).toBe(3 * (saved.turns - saved.heals - saved.singles));
    expect(saved.singles).toBeGreaterThanOrEqual(saved.missedHeal);
    expect(chargeTrial(game, seed, false, 'C3', true)).toEqual(chargeTrial(game, seed, false, 'C3'));
    for (const rule of ['base', 'C5'] as const) {
      expect(chargeTrial(game, seed, true, rule, true)).toEqual(chargeTrial(game, seed, true, rule));
    }
  }
  expect(changes).toBeGreaterThan(0);
});
