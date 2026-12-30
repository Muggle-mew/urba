import { describe, expect, it } from 'vitest';
import { previewStageAStats, quoteOath } from '@urba/engine';
import { FACTION_REPS, STARTING_STATS, getItemDef } from '@urba/shared';

const cases = [
  // Без оружия и брони, уровень 11. Проверяем итог, включая косвенный эффект +1 силы.
  { factionId: null,       str: 5, dex: 5, int: 5, hp: 192, spirit: 30, crit: 0.07, dodge: 0.050, parry: 0.035, multiplier: 1 },
  { factionId: 'ustav',    str: 6, dex: 5, int: 5, hp: 206, spirit: 30, crit: 0.07, dodge: 0.050, parry: 0.038, multiplier: 1 },
  { factionId: 'pepel',    str: 5, dex: 6, int: 5, hp: 192, spirit: 30, crit: 0.22, dodge: 0.054, parry: 0.035, multiplier: 1 },
  { factionId: 'anarhiya', str: 6, dex: 6, int: 5, hp: 196, spirit: 30, crit: 0.07, dodge: 0.054, parry: 0.038, multiplier: 1 },
  { factionId: 'kontur',   str: 5, dex: 5, int: 6, hp: 192, spirit: 34, crit: 0.07, dodge: 0.050, parry: 0.035, multiplier: 1 },
  { factionId: 'oskolki',  str: 5, dex: 5, int: 6, hp: 192, spirit: 32, crit: 0.07, dodge: 0.050, parry: 0.035, multiplier: 1.1 },
] as const;

describe('#12 · предварительный расчёт характеристик', () => {
  it.each(cases)('$factionId — эффективные значения и производные', row => {
    const { effectiveStats, derived } = previewStageAStats({
      permanentStats: STARTING_STATS, level: 11, factionId: row.factionId,
    }, {});
    expect(effectiveStats).toEqual({
      strength: row.str, dexterity: row.dex, intuition: 5, intelligence: row.int,
    });
    expect(derived).toMatchObject({
      maxHp: row.hp, maxSpirit: row.spirit, damageMultiplier: row.multiplier, weaponMastery: 3,
      minDamage: row.str === 6 ? 4.4 : 3.9, maxDamage: row.str === 6 ? 8.8 : 7.7,
    });
    expect(derived.critChance).toBeCloseTo(row.crit, 6);
    expect(derived.dodgeChance).toBeCloseTo(row.dodge, 6);
    expect(derived.parryChance).toBeCloseTo(row.parry, 6);
  });

  it.each(FACTION_REPS)('$factionId — вход, выход, повторная присяга с экипировкой', rep => {
    const hero = {
      permanentStats: Object.freeze({ strength: 10, dexterity: 12, intuition: 8, intelligence: 9 }),
      level: 11, factionId: null, hasSworn: false, locationId: rep.locationId, gold: 1000,
    };
    const weapon = {
      ...getItemDef('w_rusty_pistol')!, uid: 'test',
      bonuses: { strength: 2, parryChance: 0.01, critChance: 0.70 },
    };
    const equipment = { weapon };
    const initial = previewStageAStats(hero, equipment);
    expect(initial.effectiveStats.strength).toBe(12);
    expect(initial.derived.parryChance).toBeCloseTo(0.066, 6);
    expect(initial.derived.critChance).toBe(0.75);
    const enter = quoteOath(hero, rep.npcId);
    if (!enter.ok) throw new Error(enter.reason);
    const member = { ...hero, ...enter.next };
    const first = previewStageAStats(member, equipment);
    expect(first.derived.critChance).toBe(0.75);
    expect(previewStageAStats(member, equipment)).toEqual(first);
    const exit = quoteOath(member, rep.npcId);
    if (!exit.ok) throw new Error(exit.reason);
    const neutral = { ...hero, ...exit.next, gold: hero.gold - exit.cost };
    expect(previewStageAStats(neutral, equipment)).toEqual(initial);
    const reenter = quoteOath(neutral, rep.npcId);
    if (!reenter.ok) throw new Error(reenter.reason);
    expect(previewStageAStats({ ...neutral, ...reenter.next }, equipment)).toEqual(first);
    expect(previewStageAStats(neutral, {}).effectiveStats).toEqual(hero.permanentStats);
  });
});
