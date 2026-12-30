// #21: лавки и продажа в мире v4. Старый trade.ts остаётся для v2/v3 и не знает новых 52 предметов.
// Покупка проверяет ассортимент конкретного NPC; продажа освобождает слот и сразу выдаёт отложенные награды.
import {
  BALANCE,
  WORLD21_NPC_BY_ID,
  getWorldItemDef,
  worldShopStock,
  type GameState,
  type InventoryItem,
  type PendingReward,
} from '@urba/shared';
import { worldFlushPendingRewards } from './rewards';

export interface WorldTradeResult {
  state: GameState;
  ok: boolean;
  error?: string;
  itemId?: string;
  itemName?: string;
  uid?: string;
  goldDelta?: number;
  /** Что выдано из очереди отложенных наград после освобождения слота. */
  granted?: PendingReward[];
}

function occupiedUids(state: GameState): Set<string> {
  const used = new Set<string>();
  for (const item of state.inventory) used.add(item.uid);
  for (const item of Object.values(state.equipment)) {
    if (item) used.add(item.uid);
  }
  for (const pending of state.pendingRewards ?? []) used.add(pending.uid);
  return used;
}

function allocateUid(state: GameState): { uid: string; serialAfter: number } {
  const used = occupiedUids(state);
  const raw = state.world?.rewardSerial ?? 0;
  let serial = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
  let uid = `item_${serial}`;
  while (used.has(uid)) {
    serial += 1;
    uid = `item_${serial}`;
  }
  return { uid, serialAfter: serial + 1 };
}

/**
 * Покупка предмета в лавке v4. NPC обязателен: проверяются роль торговца, нахождение в текущей
 * локации и ассортимент (WORLD21_SHOP_BASE + серии по уровню героя). Требования к экипировке
 * проверяет уже equipItem; старые вещи сохраняют прежние требования.
 */
export function worldBuyItem(state: GameState, itemId: string, npcId: string): WorldTradeResult {
  if (!state.world) return { state, ok: false, error: 'Лавки мира доступны только в схеме v4.' };
  const npc = WORLD21_NPC_BY_ID[npcId];
  if (!npc || !npc.roles.includes('trader')) {
    return { state, ok: false, error: 'Этот NPC не торгует.' };
  }
  if (npc.locationId !== state.locationId) {
    return { state, ok: false, error: 'Торговец находится в другой локации.' };
  }
  const def = getWorldItemDef(itemId);
  if (!def) return { state, ok: false, error: 'Товар не найден.' };
  const stock = worldShopStock(npcId, state.character.level);
  if (!stock.includes(itemId)) {
    return { state, ok: false, error: 'Этого товара нет в лавке на вашем уровне.' };
  }
  if (state.gold < def.price) return { state, ok: false, error: 'Недостаточно крышек.' };
  if (state.inventory.length >= BALANCE.inventory.maxSlots) {
    return { state, ok: false, error: 'Сумка полна — освободите место для покупки.' };
  }
  const { uid, serialAfter } = allocateUid(state);
  const instance: InventoryItem = { ...def, uid };
  const next: GameState = {
    ...state,
    gold: state.gold - def.price,
    inventory: [...state.inventory, instance],
    world: { ...state.world, rewardSerial: serialAfter },
  };
  return {
    state: next,
    ok: true,
    itemId: def.id,
    itemName: def.name,
    uid,
    goldDelta: -def.price,
  };
}

/**
 * Продажа предмета из сумки. Экипированные вещи не продаются; цена — сохранённый sellPrice.
 * После освобождения слота очередь отложенных наград сразу продвигается (без дублей).
 */
export function worldSellItem(state: GameState, uid: string): WorldTradeResult {
  if (!state.world) return { state, ok: false, error: 'Лавки мира доступны только в схеме v4.' };
  const item = state.inventory.find((i) => i.uid === uid);
  if (!item) return { state, ok: false, error: 'Предмет не найден в сумке.' };
  if (item.sellPrice <= 0) return { state, ok: false, error: 'Этот предмет нельзя продать.' };
  const price = Math.max(0, Math.floor(item.sellPrice));
  const without: GameState = {
    ...state,
    gold: state.gold + price,
    inventory: state.inventory.filter((i) => i.uid !== uid),
  };
  const flushed = worldFlushPendingRewards(without);
  return {
    state: flushed.state,
    ok: true,
    itemId: item.id,
    itemName: item.name,
    uid,
    goldDelta: price,
    granted: flushed.granted,
  };
}
