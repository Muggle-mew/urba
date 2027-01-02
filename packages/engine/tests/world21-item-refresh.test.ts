// task-28: обновление старых v4-экземпляров «Винтовки выжившего» при загрузке.
import { describe, expect, it } from 'vitest';
import { createWorldInitialState, createStageAInitialState, normalizeWorldSave, normalizeStageASave } from '@urba/engine';
import { getWorldItemDef, getItemDef } from '@urba/shared';

function oldRifle(uid: string) {
  const current = getWorldItemDef('w_survivor_rifle')!;
  return {
    ...current,
    damageMin: 2,
    damageMax: 4,
    bonuses: { intelligence: 2, maxSpirit: 8 },
    uid,
  };
}

describe('task-28 · обновление снимка w_survivor_rifle в v4-сохранениях', () => {
  it('каталог: 4–8, +2 силы, цена/выкуп не изменились', () => {
    const def = getWorldItemDef('w_survivor_rifle')!;
    expect(def.damageMin).toBe(4);
    expect(def.damageMax).toBe(8);
    expect(def.bonuses).toMatchObject({ strength: 2, intelligence: 2, maxSpirit: 8 });
    expect(def.price).toBe(32);
    expect(def.sellPrice).toBe(13);
    expect(def.price).toBe(getItemDef('w_survivor_rifle')!.price);
  });

  it('v4: старая винтовка в экипировке и сумке получает новые статы, UID и прочность сохраняются', () => {
    const base = createWorldInitialState('Тест', 0, 0, 42);
    const oldEquipped = { ...oldRifle('it_old_eq'), durability: 50, maxDurability: 85 };
    const oldBag = { ...oldRifle('it_old_bag'), durability: 85, maxDurability: 85 };
    const pistol = { ...getWorldItemDef('w_rusty_pistol')!, uid: 'it_pistol', damageMin: 1 };
    const save = {
      ...base,
      equipment: { ...base.equipment, weapon: oldEquipped },
      inventory: [...base.inventory, oldBag, pistol],
    };
    const loaded = normalizeWorldSave(save);
    expect(loaded).not.toBeNull();
    expect(loaded!.equipment.weapon).toMatchObject({
      id: 'w_survivor_rifle', damageMin: 4, damageMax: 8, bonuses: { strength: 2, intelligence: 2, maxSpirit: 8 }, uid: 'it_old_eq', durability: 50, maxDurability: 85,
    });
    const bag = loaded!.inventory.find((item) => item.uid === 'it_old_bag');
    expect(bag).toMatchObject({ id: 'w_survivor_rifle', damageMin: 4, damageMax: 8, bonuses: { strength: 2 }, uid: 'it_old_bag' });
    const other = loaded!.inventory.find((item) => item.uid === 'it_pistol');
    expect(other).toMatchObject({ id: 'w_rusty_pistol', damageMin: 1, damageMax: 4, uid: 'it_pistol' });
    expect(save.equipment.weapon.damageMin).toBe(2); // вход не мутирован
  });

  it('v4: повторная загрузка идемпотентна, цена и требования не меняются', () => {
    const base = createWorldInitialState('Тест', 0, 0, 42);
    const save = { ...base, equipment: { ...base.equipment, weapon: oldRifle('it_old') } };
    const once = normalizeWorldSave(save);
    const twice = normalizeWorldSave(once);
    expect(twice).toEqual(once);
    expect(once!.equipment.weapon!.price).toBe(32);
    expect(once!.equipment.weapon!.requirements).toEqual({ stats: { intelligence: 2 } });
  });

  it('v3: снимок не обновляется (legacy-совместимость)', () => {
    const base = createStageAInitialState('Тест', 0, 0);
    const old = oldRifle('it_v3_old');
    const save = { ...base, equipment: { ...base.equipment, weapon: old } };
    const loaded = normalizeStageASave(save);
    expect(loaded).not.toBeNull();
    expect(loaded!.equipment.weapon).toMatchObject({ id: 'w_survivor_rifle', damageMin: 2, damageMax: 4, uid: 'it_v3_old' });
  });
});
