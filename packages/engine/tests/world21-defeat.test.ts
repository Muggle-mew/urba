// #21 / #4: опыт за поражение в мире v4 (10% от опыта победы) и корректный расчёт при повышении уровня.
import { describe, expect, it } from 'vitest';
import { worldExpForLevel } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { applyDefeatWithXp, applyXp, createStageAInitialState, createWorldInitialState, expForLevel } from '@urba/engine';

function worldHero(level = 1, exp = 0, gold = 100): GameState {
  const base = createWorldInitialState('Поражение', 0, 1_000, 42);
  return { ...base, gold, character: { ...base.character, level, exp } };
}

describe('#21 / #4 · поражение в мире v4', () => {
  it('даёт 10% опыта победы, округляя по математике; крышки −10%, возрождение в Убежище', () => {
    const state = worldHero(1, 0, 100);
    const before = state.character;
    const res = applyDefeatWithXp(state, 45);
    // 45 × 0.1 = 4,5 → 5 опыта; старый порог 100 не достигнут.
    expect(res.rewards.exp).toBe(5);
    expect(res.state.character.exp).toBe(5);
    expect(res.state.character.level).toBe(1);
    expect(res.state.locationId).toBe('loc_shelter12');
    expect(res.state.gold).toBe(90);
    expect(res.state.world).toBeTruthy();
    expect(res.state.character.hp).toBeGreaterThan(0);
    expect(res.state.character.hp).toBeLessThanOrEqual(before.hp);
  });

  it('при переходе на новый уровень от поражения показывает ровно начисленный опыт (новая шкала)', () => {
    // 178 + 10 = 188 → 2-й уровень с остатком 8 (порог v4 — 180).
    const state = worldHero(1, 178, 100);
    expect(worldExpForLevel(1)).toBe(180);
    const res = applyDefeatWithXp(state, 100); // 10% = 10
    expect(res.state.character.level).toBe(2);
    expect(res.state.character.exp).toBe(8);
    // В отчёте — фактически начисленные 10 опыта, а не отрицательная величина из старой шкалы.
    expect(res.rewards.exp).toBe(10);
    expect(res.leveledUp).toEqual([2]);
  });

  it('сохраняет отложенные награды и состояние мира', () => {
    const base = worldHero(1, 0, 50);
    const state: GameState = {
      ...base,
      pendingRewards: [{ itemId: 'p_small_stim', source: 'battle', uid: 'item_0' }],
    };
    const res = applyDefeatWithXp(state, 45);
    expect(res.state.pendingRewards).toEqual(state.pendingRewards);
    expect(res.state.world?.encounters).toEqual(state.world?.encounters);
  });

  it('старая шкала v3 не затронута', () => {
    const base = createStageAInitialState('Старый', 0, 1_000);
    const state: GameState = { ...base, character: { ...base.character, level: 1, exp: 95 } };
    const res = applyDefeatWithXp(state, 100); // 10 опыта; 95 + 10 = 105 → 2-й уровень (старый порог 100)
    expect(res.state.character.level).toBe(2);
    expect(res.rewards.exp).toBe(10);
    expect(expForLevel(1)).toBe(100);
    // Проверка, что applyXp для v3 по-прежнему использует старую шкалу.
    expect(applyXp(base, 100).state.character.level).toBe(2);
  });
});
