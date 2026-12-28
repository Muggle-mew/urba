// Торговля и улучшение предметов (крышки — внутреннее поле gold).
import { BALANCE, getItemDef } from '@urba/shared';
import type { GameState, InventoryItem } from '@urba/shared';
import { recalcDerived } from './progression';

export interface TradeResult {
  state: GameState;
  ok: boolean;
  error?: string;
}

let uidSeq = 0;
function newUid(prefix: string): string {
  uidSeq += 1;
  return `${prefix}_${Date.now()}_${uidSeq}`;
}

export function buyItem(state: GameState, itemId: string): TradeResult {
  const def = getItemDef(itemId);
  if (!def) return { state, ok: false, error: 'Товар не найден' };
  if (state.gold < def.price) return { state, ok: false, error: 'Недостаточно крышек' };
  if (state.inventory.length >= BALANCE.inventory.maxSlots) {
    return { state, ok: false, error: 'Сумка полна' };
  }
  const inst: InventoryItem = { ...def, uid: newUid('buy') };
  return {
    state: {
      ...state,
      gold: state.gold - def.price,
      inventory: [...state.inventory, inst],
    },
    ok: true,
  };
}

export function sellItem(state: GameState, uid: string): TradeResult {
  const item = state.inventory.find((i) => i.uid === uid);
  if (!item) return { state, ok: false, error: 'Предмет не найден в сумке' };
  if (item.sellPrice <= 0) return { state, ok: false, error: 'Этот предмет не покупают' };
  return {
    state: {
      ...state,
      gold: state.gold + item.sellPrice,
      inventory: state.inventory.filter((i) => i.uid !== uid),
    },
    ok: true,
  };
}

/** Улучшает предмет в сумке или в экипировке до upgradesTo за upgradeCost крышек. */
export function upgradeItem(state: GameState, uid: string): TradeResult {
  const invItem = state.inventory.find((i) => i.uid === uid);
  const equipSlot = (Object.keys(state.equipment) as (keyof typeof state.equipment)[]).find(
    (s) => state.equipment[s]?.uid === uid,
  );
  const equipItem = equipSlot ? state.equipment[equipSlot] : undefined;
  const item = invItem ?? equipItem;
  if (!item) return { state, ok: false, error: 'Предмет не найден' };
  if (!item.upgradesTo) return { state, ok: false, error: 'Этот предмет нельзя улучшить' };
  const nextDef = getItemDef(item.upgradesTo);
  if (!nextDef) return { state, ok: false, error: 'Улучшение недоступно' };
  const cost = item.upgradeCost ?? 0;
  if (state.gold < cost) return { state, ok: false, error: `Недостаточно крышек: нужно ${cost}` };

  const upgraded: InventoryItem = { ...nextDef, uid: item.uid };

  if (invItem) {
    return {
      state: {
        ...state,
        gold: state.gold - cost,
        inventory: state.inventory.map((i) => (i.uid === uid ? upgraded : i)),
      },
      ok: true,
    };
  }

  const equipment = { ...state.equipment, [equipSlot!]: upgraded };
  const next: GameState = { ...state, gold: state.gold - cost, equipment };
  const derived = recalcDerived(next.character, next.equipment);
  return {
    state: {
      ...next,
      character: {
        ...next.character,
        hp: Math.min(next.character.hp, derived.maxHp),
        spirit: Math.min(next.character.spirit, derived.maxSpirit),
      },
    },
    ok: true,
  };
}

/** Стоимость улучшения предмета (0, если улучшать нечего). */
export function upgradeCostOf(item: InventoryItem): number {
  return item.upgradesTo ? item.upgradeCost ?? 0 : 0;
}
