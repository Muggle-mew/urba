// #21: при снятии Контура HP/заряд не остаются выше новых максимумов.
import { describe, expect, it } from 'vitest';
import type { GameState } from '@urba/shared';
import { createStageAInitialState, recalcDerived } from '@urba/engine';
import { migrateV3ToV4 } from '../src/world21/migration';

describe('#21 · перенос: снятие Контура и максимумы', () => {
  it('заряд 32 при снятом Контуре обрезается до нового максимума (30), HP — по новому максимуму', () => {
    const base = createStageAInitialState('Контур', 0, 1_000);
    const raw: GameState = {
      ...base,
      character: {
        ...base.character,
        level: 19,
        exp: 0,
        faction: 'kontur',
        hasSworn: true,
        hp: base.character.hp,
        spirit: 32,
      },
    };
    // До переноса Контур даёт +2 к максимуму заряда; после снятия максимум возвращается к базовому.
    const withKontur = recalcDerived({ ...raw.character, faction: 'kontur' }, raw.equipment);
    const neutral = recalcDerived({ ...raw.character, faction: null }, raw.equipment);
    expect(withKontur.maxSpirit).toBeGreaterThan(neutral.maxSpirit);
    expect(raw.character.spirit).toBe(32);
    const res = migrateV3ToV4(raw, 1_000);
    expect(res.state).not.toBeNull();
    expect(res.state?.character.faction).toBeNull();
    expect(res.state?.character.spirit).toBe(neutral.maxSpirit);
    expect(res.state?.character.hp).toBeLessThanOrEqual(neutral.maxHp);
    expect(res.report?.konturRemoved).toBe(true);
  });
});
