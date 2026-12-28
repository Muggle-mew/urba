import { describe, expect, it } from 'vitest';
import { createInitialState, resolveTravel, startTravel, travelRemaining } from '@urba/engine';

const start = () => createInitialState('ark', 'Странник', 0);

describe('перемещение между локациями', () => {
  it('нормальный: startTravel запускает переход к соседу с длительностью из данных локации', () => {
    const state = start();
    const next = startTravel(state, 'loc_dump', 1000);
    expect(next.travel).not.toBeNull();
    expect(next.travel?.fromId).toBe('loc_shelter12');
    expect(next.travel?.toId).toBe('loc_dump');
    expect(next.travel?.startedAt).toBe(1000);
    // loc_shelter12 -> loc_dump: 20 секунд
    expect(next.travel?.endsAt).toBe(21000);
    expect(travelRemaining(next, 1000)).toBe(20);
    expect(travelRemaining(next, 15500)).toBe(6);
  });

  it('ошибка: нельзя начать переход к несоседней локации или поверх активного перехода', () => {
    const state = start();
    expect(() => startTravel(state, 'loc_shelter12', 0)).toThrow();
    // Из руин Старого города можно попасть только в Убежище 12.
    const atRuins = { ...state, locationId: 'loc_old_city_ruins' };
    expect(() => startTravel(atRuins, 'loc_dump', 0)).toThrow();
    const travelling = startTravel(state, 'loc_dump', 0);
    expect(() => startTravel(travelling, 'loc_rust_field', 0)).toThrow();
  });

  it('ошибка: неизвестная текущая локация или локация назначения', () => {
    const state = start();
    expect(() => startTravel({ ...state, locationId: 'loc_nowhere' }, 'loc_dump', 0)).toThrow();
    const bogus = { ...state, locationId: 'loc_shelter12' };
    // Подменяем соседа на несуществующую локацию, чтобы проверить проверку назначения.
    expect(() => startTravel(bogus, 'loc_nowhere', 0)).toThrow();
  });

  it('граничный: resolveTravel до истечения времени ничего не меняет, после — прибывает', () => {
    const state = start();
    const travelling = startTravel(state, 'loc_old_city_ruins', 5000);
    const early = resolveTravel(travelling, 10000);
    expect(early.arrived).toBe(false);
    expect(early.state.locationId).toBe('loc_shelter12');
    expect(early.state.travel).not.toBeNull();

    const late = resolveTravel(travelling, 25000);
    expect(late.arrived).toBe(true);
    expect(late.state.locationId).toBe('loc_old_city_ruins');
    expect(late.state.travel).toBeNull();
  });

  it('граничный: если перехода нет, resolveTravel возвращает то же состояние', () => {
    const state = start();
    const res = resolveTravel(state, 999999);
    expect(res.arrived).toBe(false);
    expect(res.state).toBe(state);
  });

  it('ошибка/устойчивость: повреждённый переход в несуществующую локацию сбрасывается без прибытия', () => {
    const state = start();
    const broken = {
      ...state,
      travel: { fromId: 'loc_shelter12', toId: 'loc_removed', startedAt: 0, endsAt: 1 },
    };
    const res = resolveTravel(broken, 1000);
    expect(res.arrived).toBe(false);
    expect(res.state.travel).toBeNull();
    expect(res.state.locationId).toBe('loc_shelter12');
  });
});
