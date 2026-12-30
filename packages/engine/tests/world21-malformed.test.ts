// #21: повреждённые активные бой/поход в v3 не должны попадать в v4 и ронять экран после загрузки.
import { describe, expect, it } from 'vitest';
import type { GameState } from '@urba/shared';
import { createBattle, createStageAInitialState, createWorldInitialState, worldEnterDungeon } from '@urba/engine';
import { migrateV3ToV4, validateWorldSave } from '../src/world21/migration';

function v3AtKuznya(): GameState {
  const base = createStageAInitialState('Повреждённый', 0, 1_000);
  return { ...base, locationId: 'loc_kuznya', character: { ...base.character, level: 20, exp: 0 } };
}

function v3WithBattle(): GameState {
  const base = v3AtKuznya();
  return { ...base, battle: createBattle(base, 'en_raider', 7), battleSource: 'location' };
}

function v3WithDungeon(): GameState {
  return {
    ...v3AtKuznya(),
    battle: null,
    dungeon: { dungeonId: 'dungeon_bunker', seed: 99, floor: 0, roomIndex: 0, resolved: [] },
  };
}

describe('#21 · повреждённые активные бой/поход', () => {
  it('v3 с полным активным боем/походом переносится (контроль)', () => {
    expect(migrateV3ToV4(v3WithBattle(), 1_000).state).not.toBeNull();
    const dungeon = migrateV3ToV4(v3WithDungeon(), 1_000);
    expect(dungeon.state).not.toBeNull();
    expect(dungeon.state?.dungeon?.rules).toBe('v3');
  });

  it('бой без участников/хода/журнала/наград отклоняется до записи', () => {
    for (const broken of [
      { status: 'ongoing' },
      { ...v3WithBattle().battle!, player: undefined },
      { ...v3WithBattle().battle!, log: undefined },
      { ...v3WithBattle().battle!, rewards: undefined },
      { ...v3WithBattle().battle!, enemy: { ...v3WithBattle().battle!.enemy, hp: 'много' } },
    ]) {
      const raw: GameState = { ...v3WithBattle(), battle: broken as never };
      const res = migrateV3ToV4(raw, 1_000);
      expect(res.state).toBeNull();
      expect(res.error).toMatch(/бой повреждён|бой уже завершён/i);
    }
  });

  it('поход без seed/позиции/resolved или вне сетки отклоняется', () => {
    const base = v3WithDungeon();
    for (const broken of [
      { dungeonId: 'dungeon_bunker' },
      { ...base.dungeon!, seed: 'нет' },
      { ...base.dungeon!, floor: 99 },
      { ...base.dungeon!, roomIndex: -1 },
      { ...base.dungeon!, resolved: 'f0r0' },
    ]) {
      const raw: GameState = { ...base, dungeon: broken as never };
      const res = migrateV3ToV4(raw, 1_000);
      expect(res.state).toBeNull();
      expect(res.error).toMatch(/поход/i);
    }
  });

  it('validateWorldSave пропускает полные бой/поход и отклоняет неполные', () => {
    const battleState = migrateV3ToV4(v3WithBattle(), 1_000).state!;
    expect(validateWorldSave(battleState)).toBe(true);
    expect(validateWorldSave({ ...battleState, battle: { status: 'ongoing' } })).toBe(false);
    expect(validateWorldSave({ ...battleState, battle: { ...battleState.battle!, player: undefined } })).toBe(false);

    const dungeonState = migrateV3ToV4(v3WithDungeon(), 1_000).state!;
    expect(validateWorldSave(dungeonState)).toBe(true);
    expect(validateWorldSave({ ...dungeonState, dungeon: { dungeonId: 'dungeon_bunker' } })).toBe(false);
    expect(validateWorldSave({ ...dungeonState, dungeon: { ...dungeonState.dungeon!, floor: 99 } })).toBe(false);
  });

  it('новый v4-поход проходит validateWorldSave; вне сетки — нет', () => {
    const base = createWorldInitialState('Новый', 0, 1_000, 12);
    const entered = worldEnterDungeon({ ...base, locationId: 'loc_dump' }, 'dungeon_ashfield', 5, 1_000);
    expect(validateWorldSave(entered)).toBe(true);
    expect(validateWorldSave({ ...entered, dungeon: { ...entered.dungeon!, floor: 9 } })).toBe(false);
    expect(validateWorldSave({ ...entered, dungeon: { ...entered.dungeon!, roomIndex: 9 } })).toBe(false);
  });
});
