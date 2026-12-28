import { describe, expect, it } from 'vitest';
import { SAVE_KEY, SAVE_VERSION } from '@urba/shared';
import { createInitialState, migrate, validateSave, validateState } from '@urba/engine';

describe('validateSave', () => {
  it('нормальный: валидное состояние проходит проверку', () => {
    const state = createInitialState('ark', 'Тестер', 0);
    expect(validateSave(state)).toBe(true);
    expect(validateSave(JSON.parse(JSON.stringify(state)))).toBe(true);
    expect(validateState(state)).toBe(true);
    expect(SAVE_KEY).toBe('urba-save');
    expect(SAVE_VERSION).toBe(2);
  });

  it('граничный: минимально допустимая структура проходит, отсутствие обязательных полей — нет', () => {
    const minimal = {
      character: { name: 'A', level: 1, stats: {} },
      inventory: [],
      equipment: {},
      locationId: 'loc_shelter12',
      gold: 1,
      version: 2,
      savedAt: 1,
    };
    expect(validateSave(minimal)).toBe(true);
    expect(validateSave({ ...minimal, gold: 'много' })).toBe(false);
    expect(validateSave({ ...minimal, inventory: {} })).toBe(false);
    expect(validateSave({ ...minimal, character: {} })).toBe(false);
    expect(validateSave({ ...minimal, version: undefined })).toBe(false);
  });

  it('ошибка: мусор и не-объекты отклоняются', () => {
    expect(validateSave(null)).toBe(false);
    expect(validateSave(undefined)).toBe(false);
    expect(validateSave('строка')).toBe(false);
    expect(validateSave([])).toBe(false);
    expect(validateSave({})).toBe(false);
    expect(validateSave({ character: {} })).toBe(false);
  });
});

describe('migrate (v1 → v2)', () => {
  it('нормальный: сохранение прототипа конвертируется в новый сеттинг', () => {
    const v2 = createInitialState('ash', 'Ветеран', 1);
    const v1 = {
      ...v2,
      version: 1,
      character: { ...v2.character, faction: 'dark' },
      locationId: 'loc_haven',
      equipment: {
        weapon: { id: 'w_iron_axe', uid: 'it_1', name: 'Железный топор' },
        chest: { id: 'c_padded_jacket', uid: 'it_2', name: 'Стёганая куртка' },
      },
      inventory: [{ id: 'p_small_heal', uid: 'it_3' }],
      quests: [{ id: 'qst_brigands', status: 'active', progress: 1 }],
      dungeon: { seed: 42, floor: 1, roomIndex: 2, resolved: ['f0r0'] },
      travel: { fromId: 'loc_haven', toId: 'loc_forest', startedAt: 1, endsAt: 2 },
    };
    const migrated = migrate(v1);
    expect(migrated).not.toBeNull();
    expect(migrated!.version).toBe(SAVE_VERSION);
    expect(migrated!.character.faction).toBe('ash');
    expect(migrated!.locationId).toBe('loc_shelter12');
    expect(migrated!.equipment.weapon?.id).toBe('w_sawed_shotgun');
    expect(migrated!.equipment.chest?.id).toBe('c_padded_vest');
    expect(migrated!.inventory[0].id).toBe('p_small_stim');
    expect(migrated!.quests[0].id).toBe('qst_raiders');
    expect(migrated!.dungeon).toEqual({ dungeonId: 'dungeon_bunker', seed: 42, floor: 1, roomIndex: 2, resolved: ['f0r0'] });
    expect(migrated!.travel?.toId).toBe('loc_dead_forest');
  });

  it('граничный: сохранение текущей версии проходит без изменений полей', () => {
    const state = createInitialState('circuit', 'Новое', 2);
    expect(migrate(state)).toEqual(state);
    expect(migrate(null)).toBeNull();
    expect(migrate('строка')).toBeNull();
  });

  it('ошибка: несовместимая версия и повреждённое v1 отклоняются', () => {
    const state = createInitialState('ark', 'Старый', 0);
    expect(migrate({ ...state, version: 999 })).toBeNull();
    expect(migrate({ ...state, version: 1, character: null })).toBeNull();
    expect(migrate({ version: 1 })).toBeNull();
    expect(migrate({ ...state, version: 2, gold: 'NaN' })).toBeNull();
  });
});
