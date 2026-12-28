import { describe, expect, it } from 'vitest';
import { BALANCE } from '@urba/shared';
import type { ActiveEffect, ArmorByZone, Rng } from '@urba/shared';
import { damagePipeline } from '@urba/engine';

const armor0: ArmorByZone = { 1: 0, 2: 0, 3: 0, 4: 0 };

/** Rng без случайностей: int → max, next → 0.5; chance решается по номеру вызова (1 уклонение, 2 крит, 3 парирование/блок, 4 пробитие блока). */
function flagsRng(f: { dodge?: boolean; crit?: boolean; parry?: boolean; breakBlock?: boolean } = {}): Rng {
  let call = 0;
  return {
    next: () => 0.5,
    int: (min, max) => Math.max(min, max),
    chance: () => {
      call += 1;
      if (call === 1) return f.dodge ?? false;
      if (call === 2) return f.crit ?? false;
      if (call === 3) return f.parry ?? f.breakBlock ?? false;
      return f.breakBlock ?? false;
    },
  };
}

function attacker(over: Partial<Parameters<typeof damagePipeline>[0]['attacker']> = {}) {
  return { minDamage: 10, maxDamage: 10, critChance: 0, damageMultiplier: 1, effects: [] as ActiveEffect[], ...over };
}
function defender(over: Partial<Parameters<typeof damagePipeline>[0]['defender']> = {}) {
  return { armor: armor0, dodgeChance: 0, parryChance: 0, effects: [] as ActiveEffect[], ...over };
}

describe('damagePipeline', () => {
  it('нормальный: обычный удар по незащищённой зоне = (урон × 1.15) − броня', () => {
    const res = damagePipeline({
      attacker: attacker(),
      defender: defender({ armor: { 1: 2, 2: 0, 3: 0, 4: 0 } }),
      zone: 1,
      multiplier: 1,
      defenderZones: [2],
      rng: flagsRng(),
    });
    expect(res.hit).toBe(true);
    // 10 × 1.15 = 11.5 − 2 = 9.5 → round = 10
    expect(res.damage).toBe(Math.round(10 * 1.15 - 2));
    expect(res.armor).toBe(2);
    expect(res.crit).toBe(false);
    expect(res.defended).toBe(false);
  });

  it('граничный: защищённая зона даёт блок −50%, а бафф guard добавляет броню к зоне', () => {
    const blocked = damagePipeline({
      attacker: attacker(),
      defender: defender({ armor: { 1: 0, 2: 3, 3: 0, 4: 0 } }),
      zone: 2,
      multiplier: 1,
      defenderZones: [2],
      rng: flagsRng(),
    });
    // 10 × 0.5 = 5 − 3 = 2
    expect(blocked.blocked).toBe(true);
    expect(blocked.damage).toBe(2);
    expect(blocked.defended).toBe(true);

    const guarded = damagePipeline({
      attacker: attacker(),
      defender: defender({
        armor: { 1: 0, 2: 3, 3: 0, 4: 0 },
        effects: [{ id: 'guard', name: 'Бронепластины', turnsLeft: 2, value: 10, kind: 'buff' }],
      }),
      zone: 2,
      multiplier: 1,
      defenderZones: [2],
      rng: flagsRng(),
    });
    expect(guarded.armor).toBe(13);
    expect(guarded.damage).toBe(BALANCE.combat.minHitDamage);
  });

  it('граничный: урон не ниже 1, критический удар ×1.5', () => {
    const tiny = damagePipeline({
      attacker: attacker({ minDamage: 1, maxDamage: 1 }),
      defender: defender({ armor: { 1: 100, 2: 0, 3: 0, 4: 0 } }),
      zone: 1,
      multiplier: 1,
      defenderZones: [1],
      rng: flagsRng(),
    });
    expect(tiny.damage).toBe(1);

    const crit = damagePipeline({
      attacker: attacker({ critChance: 1 }),
      defender: defender(),
      zone: 1,
      multiplier: 1,
      defenderZones: [1],
      rng: flagsRng({ crit: true }),
    });
    expect(crit.crit).toBe(true);
    // 10 × 0.5 (блок) × 1.5 (крит) = 7.5 → round = 8
    expect(crit.damage).toBe(Math.round(10 * 0.5 * 1.5));
  });

  it('граничный: ослабление атакующего снижает урон, но не более чем на 90%', () => {
    const weak = damagePipeline({
      attacker: attacker({ effects: [{ id: 'weaken', name: 'Подавление', turnsLeft: 2, value: 0.25, kind: 'debuff' }] }),
      defender: defender(),
      zone: 1,
      multiplier: 1,
      defenderZones: [1],
      rng: flagsRng(),
    });
    // 10 × 0.75 × 0.5 = 3.75 → 4
    expect(weak.damage).toBe(4);

    const superWeak = damagePipeline({
      attacker: attacker({ effects: [{ id: 'weaken', name: 'Подавление', turnsLeft: 2, value: 5, kind: 'debuff' }] }),
      defender: defender(),
      zone: 1,
      multiplier: 1,
      defenderZones: [1],
      rng: flagsRng(),
    });
    // 10 × 0.1 × 0.5 = 0.5 → 1 (минимум)
    expect(superWeak.damage).toBe(1);
  });

  it('эффекты уклонения и парирования: промах без урона; при парировании focus тратится, при уклонении — нет', () => {
    const focus: ActiveEffect[] = [{ id: 'focus', name: 'Прицеливание', turnsLeft: 2, value: 0.5, kind: 'buff' }];
    const dodged = damagePipeline({
      attacker: attacker({ effects: focus }),
      defender: defender({ dodgeChance: 0.9 }),
      zone: 1,
      multiplier: 1,
      defenderZones: [2],
      rng: flagsRng({ dodge: true }),
    });
    expect(dodged.hit).toBe(false);
    expect(dodged.dodged).toBe(true);
    expect(dodged.damage).toBe(0);
    expect(dodged.focusConsumed).toBe(false);

    const parried = damagePipeline({
      attacker: attacker({ effects: focus }),
      defender: defender({ parryChance: 0.5 }),
      zone: 1,
      multiplier: 1,
      defenderZones: [2],
      rng: flagsRng({ parry: true }),
    });
    expect(parried.hit).toBe(false);
    expect(parried.parried).toBe(true);
    expect(parried.focusConsumed).toBe(true);

    // Парирование не срабатывает по защищённой зоне (там решает блок).
    const protectedZone = damagePipeline({
      attacker: attacker(),
      defender: defender({ parryChance: 0.5 }),
      zone: 2,
      multiplier: 1,
      defenderZones: [2],
      rng: flagsRng({ parry: true }),
    });
    expect(protectedZone.parried).toBe(false);
    // Флаги parry/breakBlock общие для третьего вызова: в защищённой зоне это бросок пробития блока (истина).
    expect(protectedZone.broken).toBe(true);
    expect(protectedZone.blocked).toBe(false);
  });

  it('нормальный: пробитие блока пропускает полный урон, focus-бонус аддитивен к шансу крита', () => {
    // chance(p) = p > 0.55: уклонение 0 → false, крит 0.9 → true, блок 0.25 → false (блок не пробит).
    const critAndBlocked = damagePipeline({
      attacker: attacker({ critChance: 0.4, effects: [{ id: 'focus', name: 'Прицеливание', turnsLeft: 2, value: 0.5, kind: 'buff' }] }),
      defender: defender(),
      zone: 2,
      multiplier: 1,
      defenderZones: [2],
      rng: { next: () => 0.5, int: (a, b) => Math.max(a, b), chance: (p) => p > 0.55 },
    });
    expect(critAndBlocked.crit).toBe(true);
    expect(critAndBlocked.focusConsumed).toBe(true);
    expect(critAndBlocked.blocked).toBe(true);
    expect(critAndBlocked.broken).toBe(false);

    // Тот же удар без focus (0.4) при пороге 0.55 — не крит.
    const noFocus = damagePipeline({
      attacker: attacker({ critChance: 0.4 }),
      defender: defender(),
      zone: 2,
      multiplier: 1,
      defenderZones: [2],
      rng: { next: () => 0.5, int: (a, b) => Math.max(a, b), chance: (p) => p > 0.55 },
    });
    expect(noFocus.crit).toBe(false);
    expect(noFocus.focusConsumed).toBe(false);

    // Пробитие блока: chance(p) = p < 0.3 → блок (0.25) пробит, крит 0 → false, уклонение 0 → false.
    const broken = damagePipeline({
      attacker: attacker(),
      defender: defender(),
      zone: 2,
      multiplier: 1,
      defenderZones: [2],
      rng: { next: () => 0.5, int: (a, b) => Math.max(a, b), chance: (p) => p > 0 && p < 0.3 },
    });
    expect(broken.broken).toBe(true);
    expect(broken.blocked).toBe(false);
    // Полный урон без блока: 10 − 0 = 10.
    expect(broken.damage).toBe(10);
  });
});
