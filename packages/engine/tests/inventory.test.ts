import { describe, expect, it } from 'vitest';
import { getItemDef } from '@urba/shared';
import type { GameState } from '@urba/shared';
import {
  checkRequirements,
  createInitialState,
  equipItem,
  recalcDerived,
  unequipItem,
  consumeItem,
} from '@urba/engine';

describe('инвентарь и экипировка', () => {
  it('нормальный: экипировка предмета из сумки меняет слот и производные характеристики', () => {
    const base = createInitialState('ark', 'Носчик', 0);
    const helm = getItemDef('h_dust_helmet')!;
    const state: GameState = { ...base, inventory: [...base.inventory, { ...helm, uid: 'helm_1' }] };
    const res = equipItem(state, 'helm_1');
    expect(res.ok).toBe(true);
    expect(res.state.equipment.head?.id).toBe('h_dust_helmet');
    expect(res.state.inventory.some((i) => i.uid === 'helm_1')).toBe(false);
    expect(recalcDerived(res.state.character, res.state.equipment).armor[1]).toBe(2);
  });

  it('граничный: снятие экипировки возвращает предмет в сумку; при полной сумке — отказ', () => {
    const base = createInitialState('ark', 'Носчик', 0);
    const unequipped = unequipItem(base, 'chest');
    expect(unequipped.ok).toBe(true);
    expect(unequipped.state.equipment.chest).toBeUndefined();
    expect(unequipped.state.inventory.length).toBe(base.inventory.length + 1);
    expect(unequipItem(unequipped.state, 'head').ok).toBe(false);

    const full: GameState = { ...base, inventory: Array.from({ length: 24 }, (_, i) => ({ ...getItemDef('p_small_stim')!, uid: `full_${i}` })) };
    const res = unequipItem(full, 'chest');
    expect(res.ok).toBe(false);
    expect(res.state).toBe(full);
  });

  it('ошибка: требования, чужой uid и неверный тип предмета отклоняются', () => {
    const base = createInitialState('ark', 'Носчик', 0);
    const heavy = getItemDef('w_psionic_mg')!; // требует уровень 3 и силу 4
    const state: GameState = { ...base, inventory: [...base.inventory, { ...heavy, uid: 'mg_1' }] };
    const req = checkRequirements(heavy, state);
    expect(req.ok).toBe(false);
    expect(equipItem(state, 'mg_1').ok).toBe(false);
    expect(equipItem(state, 'нет-такого').ok).toBe(false);
    // Расходник нельзя надеть, но можно использовать.
    const potion = base.inventory.find((i) => i.kind === 'consumable')!;
    expect(equipItem(base, potion.uid).ok).toBe(false);
    const hurt: GameState = { ...base, character: { ...base.character, hp: 10 } };
    const used = consumeItem(hurt, potion.uid);
    expect(used.ok).toBe(true);
    expect(used.state.character.hp).toBe(10 + (potion.use?.hp ?? 0));
    expect(used.state.inventory.some((i) => i.uid === potion.uid)).toBe(false);
  });
});
