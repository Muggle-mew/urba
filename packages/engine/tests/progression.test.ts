import { describe, expect, it } from 'vitest';
import { BALANCE, FACTIONS } from '@urba/shared';
import {
  applyXp,
  createInitialState,
  expForLevel,
  recalcDerived,
  spendStatPoint,
  totalStats,
} from '@urba/engine';

describe('progression: опыт и уровни (applyXp)', () => {
  it('expForLevel(1..4) = 100, 120, 144, 173 (как в данных референса)', () => {
    expect(expForLevel(1)).toBe(100);
    expect(expForLevel(2)).toBe(120);
    expect(expForLevel(3)).toBe(144);
    expect(expForLevel(4)).toBe(173);
    expect(expForLevel(0)).toBe(100);
  });

  it('нормальный: applyXp повышает уровень и начисляет очки', () => {
    const state = createInitialState('ark', 'Тестер', 0);
    const startPoints = state.character.freePoints;
    const { state: next, leveledUp } = applyXp(state, 250);
    expect(leveledUp).toEqual([2, 3]);
    expect(next.character.level).toBe(3);
    expect(next.character.exp).toBe(30);
    expect(next.character.freePoints).toBe(startPoints + 2 * BALANCE.progression.pointsPerLevel);
  });

  it('граничный: applyXp без уровня оставляет уровень прежним; отрицательный опыт игнорируется', () => {
    const state = createInitialState('ash', 'Тестер', 0);
    const { state: next, leveledUp } = applyXp(state, 10);
    expect(leveledUp).toEqual([]);
    expect(next.character.level).toBe(1);
    expect(next.character.exp).toBe(10);
    const neg = applyXp(state, -50);
    expect(neg.state.character.exp).toBe(0);
    expect(neg.leveledUp).toEqual([]);
  });

  it('граничный: на максимальном уровне опыт не копится сверх порога', () => {
    const state = createInitialState('ark', 'Макс', 0);
    const maxed = { ...state, character: { ...state.character, level: BALANCE.progression.maxLevel, exp: 0 } };
    const res = applyXp(maxed, 10_000_000);
    expect(res.leveledUp).toEqual([]);
    expect(res.state.character.level).toBe(BALANCE.progression.maxLevel);
    expect(res.state.character.exp).toBe(expForLevel(BALANCE.progression.maxLevel) - 1);
  });

  it('ошибка: распределение очка без свободных очков не меняет состояние', () => {
    const state = createInitialState('ark', 'Нет очков', 0);
    const noPoints = { ...state, character: { ...state.character, freePoints: 0 } };
    expect(spendStatPoint(noPoints, 'strength')).toBe(noPoints);
    const withPoints = spendStatPoint(state, 'strength');
    expect(withPoints.character.stats.strength).toBe(state.character.stats.strength + 1);
    expect(withPoints.character.freePoints).toBe(state.character.freePoints - 1);
  });
});

describe('progression: recalcDerived', () => {
  it('нормальный: экипировка оружия повышает урон', () => {
    const state = createInitialState('rusted', 'Тестер', 0);
    const noWeapon = recalcDerived(state.character, { ...state.equipment, weapon: undefined });
    const withWeapon = recalcDerived(state.character, state.equipment);
    expect(withWeapon.maxDamage).toBeGreaterThan(noWeapon.maxDamage);
    expect(withWeapon.minDamage).toBeGreaterThan(noWeapon.minDamage);
    expect(recalcDerived(state.character, {}).minDamage).toBeGreaterThan(0);
  });

  it('граничный: шансы зажимаются максимумом 75%, броня суммируется по зонам', () => {
    const state = createInitialState('ark', 'Тестер', 0);
    const superStats = { ...state.character, stats: { strength: 300, dexterity: 300, intuition: 300, intelligence: 300 } };
    const d = recalcDerived(superStats, state.equipment);
    expect(d.critChance).toBe(BALANCE.combat.maxChance);
    expect(d.dodgeChance).toBe(BALANCE.combat.maxChance);
    expect(d.parryChance).toBe(BALANCE.combat.maxChance);
    // Стартовая экипировка: куртка даёт броню груди (зона 2).
    const normal = recalcDerived(state.character, state.equipment);
    expect(normal.armor[2]).toBeGreaterThan(0);
    expect(normal.armor[1]).toBe(0);
  });

  it('ошибка/устойчивость: totalStats и recalcDerived не падают на пустой экипировке и не мутируют вход', () => {
    const state = createInitialState('ark', 'Тестер', 0);
    const statsCopy = { ...state.character.stats };
    const d = recalcDerived(state.character, {});
    expect(d.maxHp).toBeGreaterThan(0);
    expect(d.minDamage).toBeGreaterThanOrEqual(1);
    expect(state.character.stats).toEqual(statsCopy);
    expect(totalStats(state.character.stats, {}).strength).toBe(state.character.stats.strength);
  });

  it('пять фракций: бонусы применяются по ТЗ этапа A', () => {
    const ark = createInitialState('ark', 'A', 0);
    const ash = createInitialState('ash', 'B', 0);
    const rusted = createInitialState('rusted', 'C', 0);
    const anarchy = createInitialState('anarchy', 'D', 0);
    const circuit = createInitialState('circuit', 'E', 0);

    // Ковчег: +1 интеллект, +10 HP.
    expect(ark.character.stats.intelligence).toBe(6);
    expect(ark.character.stats.strength).toBe(5);
    const arkHp = recalcDerived(ark.character, ark.equipment).maxHp;
    const sameStatsNoHpBonus = recalcDerived({ ...ark.character, faction: 'anarchy' }, ark.equipment).maxHp;
    expect(arkHp).toBe(sameStatsNoHpBonus + FACTIONS.ark.hpBonus);
    // Пепел: +1 сила, ×1.1 урона.
    expect(ash.character.stats.strength).toBe(6);
    expect(FACTIONS.ash.damageMultiplier).toBe(1.1);
    expect(recalcDerived(ash.character, ash.equipment).damageMultiplier).toBe(1.1);
    // Ржавые: +1 ловкость, +15% крита.
    expect(rusted.character.stats.dexterity).toBe(6);
    const rustedCrit = recalcDerived(rusted.character, rusted.equipment).critChance;
    const anarchySameCrit = recalcDerived({ ...rusted.character, faction: 'anarchy' }, rusted.equipment).critChance;
    expect(rustedCrit).toBeCloseTo(anarchySameCrit + FACTIONS.rusted.critBonus, 5);
    // Анархия: +1 сила, +1 ловкость.
    expect(anarchy.character.stats.strength).toBe(6);
    expect(anarchy.character.stats.dexterity).toBe(6);
    // Контур: +1 интеллект, +2 к максимальному заряду.
    expect(circuit.character.stats.intelligence).toBe(6);
    const circuitSpirit = recalcDerived(circuit.character, circuit.equipment).maxSpirit;
    const baseSpirit = recalcDerived({ ...circuit.character, faction: 'anarchy' }, circuit.equipment).maxSpirit;
    expect(circuitSpirit).toBe(baseSpirit + 2);
  });
});
