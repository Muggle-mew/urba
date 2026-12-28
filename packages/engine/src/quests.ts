// Задания: принятие, прогресс, завершение, награды.
import { QUEST_BY_ID, getItemDef } from '@urba/shared';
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

function refreshStatuses(state: GameState): GameState {
  let changed = false;
  const quests = state.quests.map((qs) => {
    const def = QUEST_BY_ID[qs.id];
    if (!def || qs.status !== 'active') return qs;
    const progress = def.type === 'fetch' ? Math.min(def.count, countInventoryItem(state, def.target)) : qs.progress;
    if (progress >= def.count) {
      changed = true;
      return { ...qs, progress, status: 'completed' as const };
    }
    if (progress !== qs.progress) {
      changed = true;
      return { ...qs, progress };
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
  return { state: refreshStatuses(next), ok: true };
}

/** Отмечает прогресс заданий на убийство. Вызывать после победы над противником. */
export function onEnemyKilled(state: GameState, enemyId: string): GameState {
  const quests = state.quests.map((qs) => {
    const def = QUEST_BY_ID[qs.id];
    if (!def || qs.status !== 'active' || def.type !== 'kill' || def.target !== enemyId) return qs;
    const progress = Math.min(def.count, qs.progress + 1);
    return progress >= def.count ? { ...qs, progress, status: 'completed' as const } : { ...qs, progress };
  });
  return { ...state, quests };
}

/** Отмечает прогресс заданий «навестить NPC». Вызывать при разговоре с NPC. */
export function onTalkToNpc(state: GameState, npcId: string): GameState {
  const quests = state.quests.map((qs) => {
    const def = QUEST_BY_ID[qs.id];
    if (!def || qs.status !== 'active' || def.type !== 'visit' || def.target !== npcId) return qs;
    return { ...qs, progress: def.count, status: 'completed' as const };
  });
  return refreshStatuses({ ...state, quests });
}

/** Выдача награды за выполненное задание. */
export function completeQuest(state: GameState, questId: string): QuestResult {
  const def = QUEST_BY_ID[questId];
  const qs = getQuestState(state, questId);
  if (!def || !qs) return { state, ok: false, error: 'Задание не взято' };
  if (qs.status === 'rewarded') return { state, ok: false, error: 'Награда уже получена' };
  const refreshed = refreshStatuses(state);
  const cur = getQuestState(refreshed, questId);
  if (!cur || cur.status !== 'completed') {
    return { state: refreshed, ok: false, error: 'Условия задания ещё не выполнены' };
  }

  let next: GameState = refreshed;
  // Для заданий «принести» предмет забирается при сдаче.
  if (def.type === 'fetch') {
    let toRemove = def.count;
    const inv = next.inventory.filter((i) => {
      if (i.id === def.target && toRemove > 0) {
        toRemove -= 1;
        return false;
      }
      return true;
    });
    next = { ...next, inventory: inv };
  }

  const expRes = applyXp(next, def.rewards.exp);
  next = expRes.state;
  next = { ...next, gold: next.gold + def.rewards.gold };

  if (def.rewards.itemId) {
    const itemDef = getItemDef(def.rewards.itemId);
    if (itemDef) {
      const inv = [...next.inventory];
      next = { ...next, inventory: inv };
      addItemById(next, itemDef, `q_${Date.now()}_${questId}`);
    }
  }

  next = {
    ...next,
    quests: next.quests.map((q) => (q.id === questId ? { ...q, status: 'rewarded' as const } : q)),
  };
  return { state: next, ok: true, leveledUp: expRes.leveledUp };
}
