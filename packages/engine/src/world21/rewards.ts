// #21: награды мира v4 — выдача предметов в сумку, очередь отложенных наград при полной сумке,
// начисление победы (опыт v4, крышки, предмет) и трофей босса. Чистые функции без React и DOM.
import {
  BALANCE,
  WORLD21_ENEMY_BY_ID,
  getWorldItemDef,
  worldSeriesForLevel,
  type BattleState,
  type GameState,
  type InventoryItem,
  type PendingReward,
} from '@urba/shared';
import { applyXp } from '../progression';
import { createRng } from '../rng';

export interface WorldItemGrantResult {
  state: GameState;
  ok: boolean;
  error?: string;
  itemId?: string;
  itemName?: string;
  delivered: boolean;
  pending: boolean;
  uid?: string;
}

export interface WorldPendingResult {
  state: GameState;
  granted: PendingReward[];
  pendingCount: number;
}

export interface WorldVictoryResult {
  state: GameState;
  ok: boolean;
  error?: string;
  exp?: number;
  gold?: number;
  itemId?: string;
  itemName?: string;
  itemDelivered?: boolean;
  itemPending?: boolean;
  leveledUp?: number[];
}

/** Префикс UID предметных наград мира. Важно: не совпадает с `it_*` стартовых предметов. */
const REWARD_UID_PREFIX = 'item_';

const NO_WORLD_ERROR = 'Награды мира доступны только в схеме v4: нет состояния мира.';

function rewardUid(serial: number): string {
  return `${REWARD_UID_PREFIX}${serial}`;
}

/** Все занятые UID: сумка, экипировка и зарезервированные записи очереди. */
function occupiedUids(state: GameState): Set<string> {
  const used = new Set<string>();
  for (const item of state.inventory) used.add(item.uid);
  for (const item of Object.values(state.equipment)) {
    if (item) used.add(item.uid);
  }
  for (const pending of state.pendingRewards ?? []) used.add(pending.uid);
  return used;
}

/**
 * Детерминированно подбирает UID по счётчику `world.rewardSerial`.
 * Если такой UID уже занят (старые данные, ручная правка), счётчик сдвигается до свободного:
 * выдача не должна создавать дубликаты UID и при этом не зависит от времени или случайности.
 */
function allocateRewardUid(state: GameState): { uid: string; serialAfter: number } {
  const used = occupiedUids(state);
  const raw = state.world?.rewardSerial ?? 0;
  let serial = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
  let uid = rewardUid(serial);
  while (used.has(uid)) {
    serial += 1;
    uid = rewardUid(serial);
  }
  return { uid, serialAfter: serial + 1 };
}

/**
 * Выдаёт предмет из каталога мира (#21: 26 старых + 52 новых).
 * Есть место — кладёт экземпляр в `inventory` с новым UID; сумка полна — не теряет предмет,
 * а резервирует UID и ставит запись `{ itemId, source, uid }` в `pendingRewards`.
 * Входное состояние не мутируется; на ошибках (нет мира, неизвестный предмет) возвращается
 * исходный state без изменений и без увеличения `rewardSerial`.
 */
export function worldGrantItemReward(state: GameState, itemId: string, source: string): WorldItemGrantResult {
  if (!state.world) {
    return { state, ok: false, error: NO_WORLD_ERROR, delivered: false, pending: false };
  }
  const def = getWorldItemDef(itemId);
  if (!def) {
    return {
      state,
      ok: false,
      error: `Неизвестный предмет награды: ${itemId}`,
      delivered: false,
      pending: false,
    };
  }
  const { uid, serialAfter } = allocateRewardUid(state);
  const world = { ...state.world, rewardSerial: serialAfter };
  if (state.inventory.length < BALANCE.inventory.maxSlots) {
    const instance: InventoryItem = { ...def, uid };
    return {
      state: { ...state, inventory: [...state.inventory, instance], world },
      ok: true,
      itemId: def.id,
      itemName: def.name,
      delivered: true,
      pending: false,
      uid,
    };
  }
  const entry: PendingReward = { itemId: def.id, source: source || 'unknown', uid };
  return {
    state: { ...state, pendingRewards: [...(state.pendingRewards ?? []), entry], world },
    ok: true,
    itemId: def.id,
    itemName: def.name,
    delivered: false,
    pending: true,
    uid,
  };
}

/**
 * Выдаёт отложенные награды из головы очереди, пока в сумке есть место.
 * Зарезервированный UID не меняется; порядок очереди сохраняется. Неизвестный предмет
 * (или уже занятый UID) не теряется — выдача останавливается на нём. `rewardSerial` не меняется.
 * Если выдать нечего (очередь пуста, нет места, нет мира), возвращается исходный state.
 */
export function worldFlushPendingRewards(state: GameState): WorldPendingResult {
  const queue = state.pendingRewards ?? [];
  const capacity = BALANCE.inventory.maxSlots;
  if (!state.world || queue.length === 0 || state.inventory.length >= capacity) {
    return { state, granted: [], pendingCount: queue.length };
  }
  const used = new Set<string>();
  for (const item of state.inventory) used.add(item.uid);
  for (const item of Object.values(state.equipment)) {
    if (item) used.add(item.uid);
  }
  const granted: PendingReward[] = [];
  const remaining = [...queue];
  const inventory = [...state.inventory];
  while (remaining.length > 0 && inventory.length < capacity) {
    const head = remaining[0];
    const def = getWorldItemDef(head.itemId);
    // Проверки до мутации: неизвестный предмет или занятый UID оставляем в очереди.
    if (!def || used.has(head.uid)) break;
    inventory.push({ ...def, uid: head.uid });
    used.add(head.uid);
    remaining.shift();
    granted.push(head);
  }
  if (granted.length === 0) {
    return { state, granted: [], pendingCount: queue.length };
  }
  return {
    state: { ...state, inventory, pendingRewards: remaining },
    granted,
    pendingCount: remaining.length,
  };
}

/**
 * Трофей босса (#21): Владыка отдаёт именной `w_psionic_mg`, остальные боссы — равновероятный
 * слот серии своего уровня (шесть слотов, включая старые ID серии). Детерминировано по seed.
 * Для не-босса или неизвестного вида — undefined.
 */
export function worldBossTrophyItem(bossId: string, seed: number): string | undefined {
  const boss = WORLD21_ENEMY_BY_ID[bossId];
  if (!boss?.boss) return undefined;
  // Именной трофей (Псионик-Владыка) не зависит от seed.
  if (boss.rewards.itemId) return boss.rewards.itemId;
  const series = worldSeriesForLevel(boss.level);
  if (!series) return undefined;
  const rng = createRng(seed);
  // Серия всегда из шести слотов: int(0, 5) — равновероятный выбор слота.
  return series.itemIds[rng.int(0, series.itemIds.length - 1)];
}

/** Неотрицательное целое из награды: отрицательные, NaN, Infinity и дроби обрезаются/обнуляются. */
function toNonNegativeInt(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/**
 * Начисляет награды за победу в бою v4: опыт через `applyXp` (шкала v4 до 30-го уровня),
 * крышки и предмет из `battle.rewards.itemId` через `worldGrantItemReward` (при полной сумке
 * предмет уходит в `pendingRewards`). `canDropItem` решает, можно ли ронять предмет (например,
 * квестовый); без него предмет выдаётся всегда. Задания, замена встреч и переходы подземелий
 * здесь не выполняются — это делает вызывающий код. Входное состояние и battle не мутируются.
 */
export function worldApplyVictoryRewards(
  state: GameState,
  battle: BattleState,
  opts?: { canDropItem?: (state: GameState, itemId: string) => boolean },
): WorldVictoryResult {
  if (battle.status !== 'victory') {
    return { state, ok: false, error: 'Награды начисляются только за победу.' };
  }
  if (!state.world) {
    return { state, ok: false, error: NO_WORLD_ERROR };
  }
  const exp = toNonNegativeInt(battle.rewards?.exp);
  const gold = toNonNegativeInt(battle.rewards?.gold);

  const xp = applyXp(state, exp);
  let next: GameState = { ...xp.state, gold: xp.state.gold + gold };
  const leveledUp = xp.leveledUp;

  let itemId: string | undefined;
  let itemName: string | undefined;
  let itemDelivered = false;
  let itemPending = false;
  const rawItemId = battle.rewards?.itemId;
  if (rawItemId) {
    // Проверка квеста/условий падения — до выдачи; опыт и крышки уже начислены.
    const allowed = opts?.canDropItem ? opts.canDropItem(next, rawItemId) : true;
    if (allowed) {
      const isBoss = Boolean(battle.boss) || Boolean(WORLD21_ENEMY_BY_ID[battle.enemyId]?.boss);
      const granted = worldGrantItemReward(next, rawItemId, isBoss ? 'boss' : 'battle');
      if (granted.ok) {
        next = granted.state;
        itemId = granted.itemId ?? rawItemId;
        itemName = granted.itemName;
        itemDelivered = granted.delivered;
        itemPending = granted.pending;
      }
      // Неизвестный предмет в награде боя не отменяет уже начисленные опыт и крышки.
    }
  }

  return {
    state: next,
    ok: true,
    exp,
    gold,
    ...(itemId ? { itemId } : {}),
    ...(itemName ? { itemName } : {}),
    itemDelivered,
    itemPending,
    leveledUp,
  };
}
