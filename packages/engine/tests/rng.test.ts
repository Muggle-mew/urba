import { describe, expect, it } from 'vitest';
import type { Rng } from '@urba/shared';
import { createRng } from '@urba/engine';

describe('createRng (mulberry32)', () => {
  it('нормальный: одинаковый seed даёт одинаковую последовательность', () => {
    const a = createRng(12345);
    const b = createRng(12345);
    const seqA = Array.from({ length: 5 }, () => a.next());
    const seqB = Array.from({ length: 5 }, () => b.next());
    expect(seqA).toEqual(seqB);
    expect(seqA[0]).toBeGreaterThanOrEqual(0);
    expect(seqA[0]).toBeLessThan(1);
  });

  it('граничный: int возвращает значения в диапазоне включительно', () => {
    const rng = createRng(99);
    for (let i = 0; i < 300; i++) {
      const v = rng.int(3, 7);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
      expect(Number.isInteger(v)).toBe(true);
    }
    expect(rng.int(5, 5)).toBe(5);
  });

  it('граничный: chance(0) всегда false, chance(1) всегда true, отрицательные/больше 1 зажаты', () => {
    const rng = createRng(7);
    for (let i = 0; i < 30; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(-0.5)).toBe(false);
      expect(rng.chance(1)).toBe(true);
      expect(rng.chance(5)).toBe(true);
    }
  });

  it('ошибка/устойчивость: разные seed дают разные последовательности, а int с перевёрнутыми границами не падает', () => {
    const a = createRng(1);
    const b = createRng(2);
    expect(a.next()).not.toBe(b.next());
    const fake: Rng = createRng(3);
    const v = fake.int(7, 3);
    expect(v).toBeGreaterThanOrEqual(3);
    expect(v).toBeLessThanOrEqual(7);
  });
});
