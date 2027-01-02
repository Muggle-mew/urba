// #21 / #4 + уточнение 02.01.2027: опыт за поражение (10% от опыта победы), корректный расчёт
// при повышении уровня; в мире v4 герой после поражения остаётся в той же локации.
import { describe, expect, it } from 'vitest';
import { BALANCE, worldExpForLevel } from '@urba/shared';
import type { GameState } from '@urba/shared';
import {
  applyDefeatWithXp,
  applyFieldDefeatWithXp,
  applyXp,
  createStageAInitialState,
  createWorldInitialState,
  expForLevel,
  recalcDerived,
} from '@urba/engine';

function worldHero(level = 1, exp = 0, gold = 100): GameState {
  const base = createWorldInitialState('Поражение', 0, 1_000, 42);
  return { ...base, gold, character: { ...base.character, level, exp } };
}

describe('#21 / #4 · поражение в мире v4', () => {
  it('даёт 10% опыта победы, округляя по математике; крышки не списываются, герой остаётся в той же локации', () => {
    const hero = worldHero(1, 0, 100);
    const state: GameState = { ...hero, locationId: 'loc_dump' };
    const before = state.character;
    const maxHp = recalcDerived(state.character, state.equipment).maxHp;
    const res = applyFieldDefeatWithXp(state, 45);
    // 45 × 0.1 = 4,5 → 5 опыта; старый порог 100 не достигнут.
    expect(res.rewards.exp).toBe(5);
    expect(res.state.character.exp).toBe(5);
    expect(res.state.character.level).toBe(1);
    // Уточнение автора (02.01.2027): после поражения герой не возвращается в Убежище 12.
    expect(res.state.locationId).toBe('loc_dump');
    // Решение автора (02.01.2027): крышки при поражении не списываются.
    expect(res.state.gold).toBe(100);
    expect(res.state.world).toBeTruthy();
    expect(res.state.character.hp).toBe(Math.max(1, Math.round(maxHp * BALANCE.defeat.reviveHpPercent)));
    expect(res.state.character.hp).toBeLessThanOrEqual(before.hp);
  });

  it('полевое поражение v4 снимает бой/поход/переход, сохраняя локацию, мир и крышки', () => {
    const base = worldHero(1, 0, 100);
    const state: GameState = {
      ...base,
      locationId: 'loc_dump',
      gold: 123,
      battle: null,
      travel: { fromId: 'loc_shelter12', toId: 'loc_dump', startedAt: 0, endsAt: 1000 },
      dungeon: { dungeonId: 'dungeon_ashfield', seed: 42, floor: 1, roomIndex: 2, resolved: ['f0r0'], rules: 'v4' },
    };
    const res = applyFieldDefeatWithXp(state, 100, 5000);
    expect(res.state.locationId).toBe('loc_dump');
    expect(res.state.dungeon).toBeNull();
    expect(res.state.travel).toBeNull();
    expect(res.state.battle).toBeNull();
    expect(res.state.battleSource).toBe('location');
    expect(res.state.gold).toBe(123);
    expect(res.state.world).toBe(base.world);
    expect(res.state.character.hpUpdatedAt).toBe(5000);
  });

  it('legacy-поражение (v2/v3) сохраняет прежний возврат в Убежище 12', () => {
    const state: GameState = { ...worldHero(1, 0, 100), locationId: 'loc_dump' };
    const res = applyDefeatWithXp(state, 45);
    expect(res.state.locationId).toBe('loc_shelter12');
  });

  it('при переходе на новый уровень от поражения показывает ровно начисленный опыт (новая шкала)', () => {
    // 178 + 10 = 188 → 2-й уровень с остатком 8 (порог v4 — 180).
    const state = worldHero(1, 178, 100);
    expect(worldExpForLevel(1)).toBe(180);
    const res = applyFieldDefeatWithXp(state, 100); // 10% = 10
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
    const res = applyFieldDefeatWithXp(state, 45);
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
