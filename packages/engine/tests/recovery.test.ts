import { describe, expect, it } from 'vitest';
import { BALANCE } from '@urba/shared';
import type { GameState } from '@urba/shared';
import {
  applyRecovery,
  createInitialState,
  createWorldInitialState,
  enterDungeon,
  healAtHealer,
  healerCost,
  recalcDerived,
  worldEnterDungeon,
} from '@urba/engine';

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

  it('решение 02.01.2027: вне боя в подземелье восстановление работает как обычно', () => {
    const { state, maxHp } = damaged();
    const inDungeon = enterDungeon(state, 'dungeon_bunker', 7, 1000);
    const res = applyRecovery(inDungeon, 1000 + BALANCE.recovery.intervalMs * 100);
    expect(res).not.toBe(inDungeon);
    expect(res.character.hp).toBe(maxHp);
    expect(res.character.hpUpdatedAt).toBe(1000 + BALANCE.recovery.intervalMs * 100);
  });

  it('решение 02.01.2027: в подземелье v4 вне боя HP восстанавливается от hpUpdatedAt', () => {
    const base = createWorldInitialState('Страж', 0, 1000, 42);
    const atDump: GameState = {
      ...base,
      locationId: 'loc_dump',
      world: { ...base.world!, visited: [...base.world!.visited, 'loc_dump'] },
    };
    const inDungeon = worldEnterDungeon(atDump, 'dungeon_ashfield', 7, 1000);
    const { maxHp } = recalcDerived(inDungeon.character, inDungeon.equipment);
    const hurt: GameState = {
      ...inDungeon,
      character: { ...inDungeon.character, hp: maxHp - 10, hpUpdatedAt: 1000 },
    };
    const interval = BALANCE.recovery.intervalMs;
    const healed = applyRecovery(hurt, 1000 + interval * 2 + 1);
    expect(healed.character.hp).toBe(maxHp - 10 + 2 * BALANCE.recovery.hpPerTick);
    expect(healed.character.hpUpdatedAt).toBe(1000 + interval * 2);
    expect(healed.dungeon).toEqual(inDungeon.dungeon);
  });
});

describe('восстановление при разном максимуме HP на одном уровне', () => {
  const start = 1000;
  const armed = createInitialState('ark', 'Страж', 0, start);
  const unarmed = { ...armed, equipment: { ...armed.equipment } };
  delete unarmed.equipment.weapon; // Ржавый пистолет даёт +1 к силе.
  const lowerMax = recalcDerived(unarmed.character, unarmed.equipment).maxHp;
  const higherMax = recalcDerived(armed.character, armed.equipment).maxHp;

  function hpAfter(hero: GameState, hp: number, elapsedMs: number): number {
    const state = { ...hero, character: { ...hero.character, hp } };
    return applyRecovery(state, start + elapsedMs).character.hp;
  }

  it('с нуля оба получают 1 HP каждые 5 секунд, но больший запас заполняется позже', () => {
    expect(armed.character.level).toBe(unarmed.character.level);
    expect(higherMax).toBeGreaterThan(lowerMax);
    for (const hero of [unarmed, armed]) {
      expect(hpAfter(hero, 0, 4999)).toBe(0);
      expect(hpAfter(hero, 0, 5000)).toBe(1);
      expect(hpAfter(hero, 0, 10000)).toBe(2);
    }

    const earlier = lowerMax * 5000;
    const later = higherMax * 5000;
    expect(hpAfter(unarmed, 0, earlier - 1)).toBe(lowerMax - 1);
    expect(hpAfter(unarmed, 0, earlier)).toBe(lowerMax);
    expect(hpAfter(armed, 0, earlier)).toBe(lowerMax);
    expect(hpAfter(armed, 0, later - 1)).toBe(higherMax - 1);
    expect(hpAfter(armed, 0, later)).toBe(higherMax);
  });

  it('при нехватке 10 HP оба полностью восстанавливаются за 50 секунд', () => {
    for (const hero of [unarmed, armed]) {
      const { maxHp } = recalcDerived(hero.character, hero.equipment);
      expect(hpAfter(hero, maxHp - 10, 49999)).toBe(maxHp - 1);
      expect(hpAfter(hero, maxHp - 10, 50000)).toBe(maxHp);
    }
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
