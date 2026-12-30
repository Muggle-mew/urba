// Предметы, экипировка и расходники.
import { BALANCE } from '@urba/shared';
import type { EquipSlot, GameState, InventoryItem, ItemDef, ItemRequirements } from '@urba/shared';
import { effectiveStats, recalcDerived } from './progression';

export interface ItemDelta {
  name: string;
  from?: number;
  to?: number;
}

export interface EquipResult {
  state: GameState;
  ok: boolean;
  error?: string;
}

export function checkRequirements(
  item: ItemDef,
  state: GameState,
): { ok: boolean; reason?: string } {
  const req: ItemRequirements | undefined = item.requirements;
  if (!req) return { ok: true };
  if (req.level && state.character.level < req.level) {
    return { ok: false, reason: `Требуется уровень ${req.level}` };
  }
  if (req.stats) {
    const stats = effectiveStats(state.character, state.equipment);
    for (const [key, val] of Object.entries(req.stats)) {
      const k = key as keyof typeof stats;
      if (stats[k] < (val ?? 0)) {
        return { ok: false, reason: `Недостаточно характеристики: ${statName(k)} (нужно ${val})` };
      }
    }
  }
  return { ok: true };
}

export function statName(key: string): string {
  switch (key) {
    case 'strength':
      return 'Сила';
    case 'dexterity':
      return 'Ловкость';
    case 'intuition':
      return 'Интуиция';
    case 'intelligence':
      return 'Интеллект';
    default:
      return key;
  }
}

export function equipItem(state: GameState, uid: string): EquipResult {
  const item = state.inventory.find((i) => i.uid === uid);
  if (!item) return { state, ok: false, error: 'Предмет не найден в инвентаре' };
  if (!item.slot) return { state, ok: false, error: 'Этот предмет нельзя экипировать' };

  const check = checkRequirements(item, state);
  if (!check.ok) return { state, ok: false, error: check.reason };

  const slot: EquipSlot = item.slot;
  const prev = state.equipment[slot];
  const inventory = state.inventory.filter((i) => i.uid !== uid);
  if (prev) inventory.push(prev);

  const equipment = { ...state.equipment, [slot]: item };
  const next: GameState = { ...state, inventory, equipment };
  const derived = recalcDerived(next.character, next.equipment);
  next.character = {
    ...next.character,
    hp: Math.min(next.character.hp, derived.maxHp),
    spirit: Math.min(next.character.spirit, derived.maxSpirit),
  };
  return { state: next, ok: true };
}

export function unequipItem(state: GameState, slot: EquipSlot): EquipResult {
  const item = state.equipment[slot];
  if (!item) return { state, ok: false, error: 'Слот пуст' };
  if (state.inventory.length >= BALANCE.inventory.maxSlots) {
    return { state, ok: false, error: 'Инвентарь полон' };
  }
  const equipment = { ...state.equipment };
  delete equipment[slot];
  const next: GameState = { ...state, equipment, inventory: [...state.inventory, item] };
  const derived = recalcDerived(next.character, next.equipment);
  next.character = {
    ...next.character,
    hp: Math.min(next.character.hp, derived.maxHp),
    spirit: Math.min(next.character.spirit, derived.maxSpirit),
  };
  return { state: next, ok: true };
}

export function consumeItem(state: GameState, uid: string): EquipResult {
  const item = state.inventory.find((i) => i.uid === uid);
  if (!item) return { state, ok: false, error: 'Предмет не найден' };
  if (item.kind !== 'consumable' || !item.use) {
    return { state, ok: false, error: 'Этот предмет нельзя использовать' };
  }
  const derived = recalcDerived(state.character, state.equipment);
  const hp = Math.min(derived.maxHp, state.character.hp + (item.use.hp ?? 0));
  const spirit = Math.min(derived.maxSpirit, state.character.spirit + (item.use.spirit ?? 0));
  const next: GameState = {
    ...state,
    inventory: state.inventory.filter((i) => i.uid !== uid),
    character: { ...state.character, hp, spirit },
  };
  return { state: next, ok: true };
}

/** Добавляет новый предмет из каталога в инвентарь (мутирует массив состояния). Возвращает false, если сумка полна. */
export function addItemById(state: GameState, def: ItemDef, uid: string): boolean {
  if (state.inventory.length >= BALANCE.inventory.maxSlots) return false;
  const inst: InventoryItem = { ...def, uid };
  state.inventory.push(inst);
  return true;
}

export function itemSellPrice(item: ItemDef): number {
  return Math.max(0, Math.floor(item.sellPrice));
}
