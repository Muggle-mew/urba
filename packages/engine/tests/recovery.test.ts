import { describe, expect, it } from 'vitest';
import { BALANCE } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { applyRecovery, createInitialState, enterDungeon, healAtHealer, healerCost, recalcDerived } from '@urba/engine';

function damaged(): { state: GameState; maxHp: number } {
  const base = createInitialState('ark', 'Страж', 0);
  const derived = recalcDerived(base.character, base.equipment);
  const state: GameState = {
    ...base,
    character: { ...base.character, hp: derived.maxHp - 10, hpUpdatedAt: 1000 },
  };
  return { state, maxHp: derived.maxHp };
}

describe('восстановление здоровья по времени', () => {
  it('нормальный: начисляет HP за прошедшие интервалы от временной метки', () => {
    const { state } = damaged();
    const interval = BALANCE.recovery.intervalMs;
    const afterTwo = applyRecovery(state, 1000 + interval * 2 + 1);
    expect(afterTwo.character.hp).toBe(state.character.hp + 2 * BALANCE.recovery.hpPerTick);
    expect(afterTwo.character.hpUpdatedAt).toBe(1000 + interval * 2);
  });

  it('граничный: не начисляет HP, если интервал ещё не прошёл', () => {
    const { state } = damaged();
    const res = applyRecovery(state, 1000 + BALANCE.recovery.intervalMs - 1);
    expect(res).toBe(state);
  });

  it('граничный: при полном здоровье состояние не меняется (метка не сдвигается)', () => {
    const { state } = damaged();
    const full: GameState = { ...state, character: { ...state.character, hp: recalcDerived(state.character, state.equipment).maxHp, hpUpdatedAt: 5000 } };
    const res = applyRecovery(full, 999999);
    expect(res).toBe(full);
    expect(res.character.hpUpdatedAt).toBe(5000);
  });

  it('граничный: здоровье не превышает максимум', () => {
    const { state, maxHp } = damaged();
    const res = applyRecovery(state, 1000 + BALANCE.recovery.intervalMs * 1000);
    expect(res.character.hp).toBe(maxHp);
  });

  it('ошибка/условие: во время подземелья восстановление отключено', () => {
    const { state } = damaged();
    const inDungeon = enterDungeon(state, 'dungeon_bunker', 7, 1000);
    const res = applyRecovery(inDungeon, 1000 + BALANCE.recovery.intervalMs * 100);
    expect(res).toBe(inDungeon);
  });
});

describe('медик (бывш. целитель)', () => {
  it('нормальный: стоимость лечения зависит от уровня персонажа', () => {
    const state = createInitialState('ark', 'Страж', 0);
    expect(healerCost(state)).toBe(BALANCE.healer.costPerLevel * state.character.level);
  });

  it('нормальный: полное лечение списывает крышки и восстанавливает HP', () => {
    const { state, maxHp } = damaged();
    const res = healAtHealer(state, 7777);
    expect(res.ok).toBe(true);
    expect(res.state.character.hp).toBe(maxHp);
    expect(res.state.character.hpUpdatedAt).toBe(7777);
    expect(res.state.gold).toBe(state.gold - healerCost(state));
  });

  it('ошибка: при нехватке крышек лечение не применяется', () => {
    const { state } = damaged();
    const poor: GameState = { ...state, gold: 0 };
    const res = healAtHealer(poor, 7777);
    expect(res.ok).toBe(false);
    expect(res.state).toBe(poor);
    expect(res.error).toBe('Недостаточно крышек: нужно 5');
  });

  it('ошибка: при полном здоровье лечение не требуется', () => {
    const { state, maxHp } = damaged();
    const full: GameState = { ...state, character: { ...state.character, hp: maxHp } };
    const res = healAtHealer(full, 7777);
    expect(res.ok).toBe(false);
    expect(res.state).toBe(full);
  });
});
