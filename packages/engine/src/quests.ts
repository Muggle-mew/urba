// Задания: принятие, прогресс, завершение, награды.
import { BALANCE, QUEST_BY_ID, getItemDef } from '@urba/shared';
import type { GameState, QuestState } from '@urba/shared';
import { addItemById } from './inventory';
import { applyXp } from './progression';

export interface QuestResult {
  state: GameState;
  ok: boolean;
  error?: string;
  leveledUp?: number[];
}

export function getQuestState(state: GameState, questId: string): QuestState | undefined {
  return state.quests.find((q) => q.id === questId);
}

export function countInventoryItem(state: GameState, itemId: string): number {
  return state.inventory.filter((i) => i.id === itemId).length;
}

export function hasQuestItem(state: GameState, itemId: string, count: number): boolean {
  return countInventoryItem(state, itemId) >= count;
}

/** Есть ли предмет у героя: в сумке или надетым (в экипировке). */
export function ownsItem(state: GameState, itemId: string): boolean {
  if (countInventoryItem(state, itemId) > 0) return true;
  return Object.values(state.equipment).some((item) => item?.id === itemId);
}

export interface QuestRewardOption {
  itemId: string;
  name: string;
  count: number;
  /** Основная награда задания — доступна всегда. */
  isMain: boolean;
  hint?: string;
}

/**
 * Варианты предметной награды задания (URBA-05). Основной вариант доступен всегда;
 * альтернативы (предмет в пустой слот, расходник) — только если основной предмет уже есть у героя.
 * Если у задания нет предметной награды — пустой список.
 */
export function questRewardOptions(state: GameState, questId: string): QuestRewardOption[] {
  const def = QUEST_BY_ID[questId];
  const mainId = def?.rewards.itemId;
  if (!def || !mainId) return [];
  const mainDef = getItemDef(mainId);
  if (!mainDef) return [];
  const options: QuestRewardOption[] = [{ itemId: mainId, name: mainDef.name, count: 1, isMain: true }];
  if (!def.rewardAlternatives?.length || !ownsItem(state, mainId)) return options;
  for (const alt of def.rewardAlternatives) {
    const itemDef = getItemDef(alt.itemId);
    if (!itemDef) continue;
    options.push({
      itemId: alt.itemId,
      name: itemDef.name,
      count: Math.max(1, alt.count ?? 1),
      isMain: false,
      hint: alt.hint,
    });
  }
  return options;
}

/**
 * Можно ли выдать предмет-награду за победу в бою.
 * Обычные предметы (оружие, броня, расходники) падают всегда.
 * Квестовые предметы (kind === 'quest') падают ТОЛЬКО если у игрока взято активное задание типа «принести»
 * с целью на этот предмет, и в сумке ещё меньше нужного количества. Без задания предмет не выпадает.
 */
export function canDropRewardItem(state: GameState, itemId: string): boolean {
  const def = getItemDef(itemId);
  if (!def) return false;
  if (def.kind !== 'quest') return true;
  return state.quests.some((qs) => {
    if (qs.status !== 'active') return false;
    const quest = QUEST_BY_ID[qs.id];
    return (
      quest?.type === 'fetch' &&
      quest.target === itemId &&
      countInventoryItem(state, itemId) < quest.count
    );
  });
}

/** Текущий прогресс задания (для fetch считается по инвентарю). */
export function questProgress(state: GameState, questId: string): number {
  const def = QUEST_BY_ID[questId];
  const qs = getQuestState(state, questId);
  if (!def || !qs) return 0;
  if (def.type === 'fetch') return Math.min(def.count, countInventoryItem(state, def.target));
  return Math.min(def.count, qs.progress);
}

/**
 * Пересчитывает статусы заданий по текущему состоянию:
 * - fetch: прогресс всегда берётся из инвентаря; статус active/completed пересчитывается заново
 *   (если предмета больше нет — completed снова становится active); rewarded не трогаем;
 * - kill/visit: только active → completed, когда накоплен нужный прогресс.
 * Возвращает исходный объект, если ничего не изменилось.
 */
export function refreshQuestStatuses(state: GameState): GameState {
  let changed = false;
  const quests = state.quests.map((qs) => {
    const def = QUEST_BY_ID[qs.id];
    if (!def || qs.status === 'rewarded') return qs;
    if (def.type === 'fetch') {
      const progress = Math.min(def.count, countInventoryItem(state, def.target));
      const status = progress >= def.count ? ('completed' as const) : ('active' as const);
      if (status !== qs.status || progress !== qs.progress) {
        changed = true;
        return { ...qs, progress, status };
      }
      return qs;
    }
    if (qs.status !== 'active') return qs;
    if (qs.progress >= def.count) {
      changed = true;
      return { ...qs, status: 'completed' as const };
    }
    return qs;
  });
  return changed ? { ...state, quests } : state;
}

export function acceptQuest(state: GameState, questId: string): QuestResult {
  const def = QUEST_BY_ID[questId];
  if (!def) return { state, ok: false, error: 'Задание не найдено' };
  if (getQuestState(state, questId)) return { state, ok: false, error: 'Задание уже взято' };
  const next: GameState = {
    ...state,
    quests: [...state.quests, { id: questId, status: 'active', progress: 0 }],
  };
  return { state: refreshQuestStatuses(next), ok: true };
}

/**
 * Отмечает прогресс заданий на убийство. Вызывать после победы над противником.
 * Заодно пересчитывает fetch-задания: только что выпавший квестовый предмет сразу закрывает задание.
 */
export function onEnemyKilled(state: GameState, enemyId: string): GameState {
  const quests = state.quests.map((qs) => {
    const def = QUEST_BY_ID[qs.id];
    if (!def || qs.status !== 'active' || def.type !== 'kill' || def.target !== enemyId) return qs;
    const progress = Math.min(def.count, qs.progress + 1);
    return progress >= def.count ? { ...qs, progress, status: 'completed' as const } : { ...qs, progress };
  });
  return refreshQuestStatuses({ ...state, quests });
}

/** Отмечает прогресс заданий «навестить NPC». Вызывать при разговоре с NPC. */
export function onTalkToNpc(state: GameState, npcId: string): GameState {
  const quests = state.quests.map((qs) => {
    const def = QUEST_BY_ID[qs.id];
    if (!def || qs.status !== 'active' || def.type !== 'visit' || def.target !== npcId) return qs;
    return { ...qs, progress: def.count, status: 'completed' as const };
  });
  return refreshQuestStatuses({ ...state, quests });
}

/**
 * Выдача награды за выполненное задание.
 * rewardChoice — id альтернативного предмета награды (доступен, только если основной предмет уже есть).
 * Без rewardChoice выдаётся основная награда. Если награда не помещается в сумку, задание не сдаётся
 * (предметы задания и награда не теряются).
 */
export function completeQuest(state: GameState, questId: string, rewardChoice?: string): QuestResult {
  const def = QUEST_BY_ID[questId];
  const qs = getQuestState(state, questId);
  if (!def || !qs) return { state, ok: false, error: 'Задание не взято' };
  if (qs.status === 'rewarded') return { state, ok: false, error: 'Награда уже получена' };
  const refreshed = refreshQuestStatuses(state);
  const cur = getQuestState(refreshed, questId);
  if (!cur || cur.status !== 'completed') {
    return { state: refreshed, ok: false, error: 'Условия задания ещё не выполнены' };
  }

  // Выбор предметной награды: основной предмет или альтернатива (если основной уже есть у героя).
  const mainId = def.rewards.itemId;
  const options = questRewardOptions(refreshed, questId);
  let chosen: QuestRewardOption | undefined;
  if (options.length > 0) {
    if (!rewardChoice || rewardChoice === mainId) {
      chosen = options.find((o) => o.isMain) ?? options[0];
    } else {
      chosen = options.find((o) => !o.isMain && o.itemId === rewardChoice);
      if (!chosen) return { state: refreshed, ok: false, error: 'Этот вариант награды недоступен' };
    }
  }

  // Для заданий «принести» предмет забирается при сдаче.
  let afterFetchInventory = refreshed.inventory;
  if (def.type === 'fetch') {
    let toRemove = def.count;
    afterFetchInventory = refreshed.inventory.filter((i) => {
      if (i.id === def.target && toRemove > 0) {
        toRemove -= 1;
        return false;
      }
      return true;
    });
  }

  // Проверяем, что награда поместится в сумку: иначе не сдаём задание (ни предмет, ни награда не теряются).
  const chosenDef = chosen ? getItemDef(chosen.itemId) : undefined;
  const rewardCount = chosen && chosenDef ? chosen.count : 0;
  if (chosen && chosenDef && afterFetchInventory.length + rewardCount > BALANCE.inventory.maxSlots) {
    return { state: refreshed, ok: false, error: 'Сумка полна — освободите место для награды' };
  }

  let next: GameState = { ...refreshed, inventory: afterFetchInventory };
  const expRes = applyXp(next, def.rewards.exp);
  next = expRes.state;
  next = { ...next, gold: next.gold + def.rewards.gold };

  if (chosen && chosenDef) {
    for (let i = 0; i < chosen.count; i++) {
      const inv = [...next.inventory];
      next = { ...next, inventory: inv };
      addItemById(next, chosenDef, `q_${Date.now()}_${questId}_${i}`);
    }
  }

  next = {
    ...next,
    quests: next.quests.map((q) => (q.id === questId ? { ...q, status: 'rewarded' as const } : q)),
  };
  return { state: next, ok: true, leveledUp: expRes.leveledUp };
}
