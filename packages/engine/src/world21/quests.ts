// #21: задания мира v4 — 17 поручений (6 + 6 + 5). Принятие, цели, посты, награды и допуски.
// Правила: docs/issue-21-implementation.md, URBA-21-world.md §3, URBA-21-design.md «Задания и услуги»,
// решения автора от 30.12.2026. Чистые функции без React, DOM и проверок по дате.
// Все экспорты названы с префиксом world*, чтобы не конфликтовать со старым движком v2/v3 при `export *`.
import {
  BALANCE,
  WORLD21_DUNGEONS,
  WORLD21_ENCOUNTER_TABLES,
  WORLD21_ENEMIES,
  WORLD21_LOCATION_BY_ID,
  WORLD21_NPC_BY_ID,
  WORLD21_QUESTS,
  WORLD21_QUEST_BY_ID,
  getWorldItemDef,
} from '@urba/shared';
import type {
  GameState,
  InventoryItem,
  QuestState,
  WorldPermit,
  WorldQuestDef,
} from '@urba/shared';
import { applyXp } from '../progression';

export interface WorldQuestResult {
  state: GameState;
  ok: boolean;
  error?: string;
  leveledUp?: number[];
  /** Допуск, реально добавленный при сдаче поста (если он уже был — не заполняется). */
  permitGranted?: WorldPermit;
  /** Для осмотра: объект уже был отмечен раньше, состояние не изменилось. */
  alreadyMarked?: boolean;
}

export interface WorldQuestRewardOption {
  itemId: string;
  name: string;
  count: number;
  isMain: boolean;
  hint?: string;
}

export interface WorldPostAction {
  questId: string;
  code: string;
  label: string;
  ready: boolean;
  reason?: string;
}

/** UID предметных наград: не совпадает с it_* стартовых предметов; счётчик — world.rewardSerial. */
const REWARD_UID_PREFIX = 'item_';

/** Реплика Клима для К5, если «Отражение» уже сдано: маяк слышали, но К5 по-прежнему доступно. */
const HELIOS_BEACON_KNOWN_LINE =
  'Мастер Клим: «Маяк в Стеклянной пустоши уже слышал Котлован — теперь поставь приёмник в Котловане и найди вход в разлом. Частота «Гелиоса» сама себя выдаст.»';

// ---------- Внутренние помощники ----------

function inventoryCount(state: GameState, itemId: string): number {
  return state.inventory.filter((item) => item.id === itemId).length;
}

/** Предмет есть у героя: в сумке или надетым (в экипировке). */
function ownsItem(state: GameState, itemId: string): boolean {
  if (inventoryCount(state, itemId) > 0) return true;
  return Object.values(state.equipment).some((item) => item?.id === itemId);
}

/** Уникальные отметки объектов в порядке первого появления. */
function uniqueMarks(qs: QuestState): string[] {
  const result: string[] = [];
  for (const mark of qs.marks ?? []) {
    if (!result.includes(mark)) result.push(mark);
  }
  return result;
}

function locationName(locationId: string): string {
  return WORLD21_LOCATION_BY_ID[locationId]?.name ?? locationId;
}

/** Обязательные для поста узлы, которых нет в истории фактических прибытий. */
function missingVisited(state: GameState, def: WorldQuestDef): string[] {
  const visited = new Set(state.world?.visited ?? []);
  return (def.requiresVisited ?? []).filter((locationId) => !visited.has(locationId));
}

function missingVisitedNames(state: GameState, def: WorldQuestDef): string[] {
  return missingVisited(state, def).map(locationName);
}

/** Убирает из сумки не больше count экземпляров itemId; экипировку не трогает. */
function removeInventoryItems(inventory: InventoryItem[], itemId: string, count: number): InventoryItem[] {
  let left = Math.max(0, Math.floor(count));
  const result: InventoryItem[] = [];
  for (const item of inventory) {
    if (left > 0 && item.id === itemId) {
      left -= 1;
      continue;
    }
    result.push(item);
  }
  return result;
}

/** Все занятые UID: сумка, экипировка и зарезервированные записи очереди наград. */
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
 * Узлы, где вид встречается в таблицах встреч, плюс узлы входа в подземелья,
 * в пуле которых этот вид есть. Порядок: сначала внешние таблицы, затем подземелья.
 */
function nodesForSpecies(speciesIds: string[]): string[] {
  const wanted = new Set(speciesIds);
  const result: string[] = [];
  const add = (locationId: string) => {
    if (!result.includes(locationId)) result.push(locationId);
  };
  for (const table of WORLD21_ENCOUNTER_TABLES) {
    if (table.rows.some((row) => wanted.has(row.species))) add(table.nodeId);
  }
  for (const dungeon of WORLD21_DUNGEONS) {
    if (dungeon.enemyPool.some((id) => wanted.has(id))) add(dungeon.locationId);
  }
  return result;
}

/**
 * Общая выдача награды за сдачу. Вызывается только после всех проверок (статус, место, выбор).
 * Начисляет опыт v4, крышки, предметы, статус rewarded и допуск поста в одном новом состоянии.
 * При отказе (недоступный выбор, полная сумка) возвращает переданное состояние без изменений.
 */
function finishQuest(state: GameState, def: WorldQuestDef, rewardChoice: string | undefined): WorldQuestResult {
  // Выбор предметной награды: основной вариант или доступная альтернатива.
  const mainId = def.rewards.itemId;
  const options = worldQuestRewardOptions(state, def.id);
  let chosen: WorldQuestRewardOption | undefined;
  if (options.length > 0) {
    if (!rewardChoice || rewardChoice === mainId) {
      chosen = options.find((option) => option.isMain);
    } else {
      chosen = options.find((option) => !option.isMain && option.itemId === rewardChoice);
      if (!chosen) return { state, ok: false, error: 'Этот вариант награды недоступен' };
    }
  }
  const chosenDef = chosen ? getWorldItemDef(chosen.itemId) : undefined;

  // «Принести»: предметы задания списываются из сумки при сдаче (экипировка не трогается).
  let afterFetch = state.inventory;
  if (def.type === 'fetch' && def.target) {
    afterFetch = removeInventoryItems(state.inventory, def.target, def.count);
  }

  // Полная сумка: предметная награда должна поместиться уже после списания предметов задания.
  // Иначе отказываем целиком: предметы, прогресс, опыт и крышки остаются как были.
  const rewardCount = chosen && chosenDef ? chosen.count : 0;
  if (chosen && chosenDef && afterFetch.length + rewardCount > BALANCE.inventory.maxSlots) {
    return { state, ok: false, error: 'Сумка полна — освободите место для награды' };
  }

  let next: GameState = { ...state, inventory: afterFetch };
  const expResult = applyXp(next, def.rewards.exp);
  next = expResult.state;
  next = { ...next, gold: next.gold + def.rewards.gold };

  if (chosen && chosenDef) {
    const used = occupiedUids(next);
    const rawSerial = next.world?.rewardSerial ?? 0;
    let serial = Number.isFinite(rawSerial) ? Math.max(0, Math.floor(rawSerial)) : 0;
    const inventory = [...next.inventory];
    for (let i = 0; i < chosen.count; i += 1) {
      let uid = `${REWARD_UID_PREFIX}${serial}`;
      while (used.has(uid)) {
        serial += 1;
        uid = `${REWARD_UID_PREFIX}${serial}`;
      }
      used.add(uid);
      serial += 1;
      inventory.push({ ...chosenDef, uid });
    }
    next = { ...next, inventory };
    if (next.world) next = { ...next, world: { ...next.world, rewardSerial: serial } };
  }

  next = {
    ...next,
    quests: next.quests.map((qs) => (qs.id === def.id ? { ...qs, status: 'rewarded' as const } : qs)),
  };

  let permitGranted: WorldPermit | undefined;
  const permit = def.grantsPermit;
  if (permit && next.world && !next.world.permits.includes(permit)) {
    next = { ...next, world: { ...next.world, permits: [...next.world.permits, permit] } };
    permitGranted = permit;
  }

  return {
    state: next,
    ok: true,
    leveledUp: expResult.leveledUp,
    ...(permitGranted ? { permitGranted } : {}),
  };
}

// ---------- Чтение состояния заданий ----------

export function worldGetQuestState(state: GameState, questId: string): QuestState | undefined {
  return state.quests.find((qs) => qs.id === questId);
}

/**
 * Причина, по которой задание нельзя взять сейчас, или null — можно.
 * Порядок: существует ли задание, не взято ли, уровень героя, локация выдающего NPC.
 * Чистая проверка без побочных эффектов.
 */
export function worldQuestBlockReason(state: GameState, questId: string): string | null {
  const def = WORLD21_QUEST_BY_ID[questId];
  if (!def) return 'Задание не найдено';
  if (worldGetQuestState(state, questId)) return 'Задание уже взято';
  const giver = WORLD21_NPC_BY_ID[def.npcId];
  if (!giver) return 'Выдающий задания не найден';
  if (state.character.level < def.minLevel) return `Требуется уровень ${def.minLevel}`;
  if (state.locationId !== giver.locationId) {
    return `Задание можно взять только у ${giver.name} в локации «${locationName(giver.locationId)}»`;
  }
  return null;
}

export function worldQuestAvailable(state: GameState, questId: string): boolean {
  return worldQuestBlockReason(state, questId) === null;
}

// ---------- Принятие и прогресс ----------

/**
 * Принимает задание: запись `{ id, status: 'active', progress: 0, marks: [] }`, затем безопасный
 * refresh (уже имеющийся предмет О3 сразу даёт completed). При отказе состояние не меняется.
 */
export function worldAcceptQuest(state: GameState, questId: string): WorldQuestResult {
  const blocked = worldQuestBlockReason(state, questId);
  if (blocked) return { state, ok: false, error: blocked };
  const quests: QuestState[] = [...state.quests, { id: questId, status: 'active', progress: 0, marks: [] }];
  return { state: worldRefreshQuestStatuses({ ...state, quests }), ok: true };
}

/**
 * Текущий прогресс задания (0…count):
 * fetch — по сумке, inspect — по уникальным marks, kill/visit/post — по qs.progress.
 * Для отсутствующего задания или невзятого — 0.
 */
export function worldQuestProgress(state: GameState, questId: string): number {
  const def = WORLD21_QUEST_BY_ID[questId];
  const qs = worldGetQuestState(state, questId);
  if (!def || !qs) return 0;
  const count = Math.max(0, def.count);
  if (def.type === 'fetch') {
    return Math.min(count, inventoryCount(state, def.target ?? ''));
  }
  if (def.type === 'inspect') {
    return Math.min(count, uniqueMarks(qs).length);
  }
  return Math.min(count, Math.max(0, qs.progress));
}

/**
 * Пересчитывает статусы и прогресс по текущему состоянию:
 * - fetch: прогресс из сумки, active/completed пересчитываются в обе стороны; rewarded не трогаем;
 * - inspect: прогресс по уникальным marks, active → completed при достижении count (обратно не переводим);
 * - kill/visit: только active → completed при накопленном count (обратно не переводим);
 * - post: не автозавершается;
 * - rewarded не меняется никогда.
 * Возвращает тот же объект state, если изменений нет.
 */
export function worldRefreshQuestStatuses(state: GameState): GameState {
  let changed = false;
  const quests = state.quests.map((qs) => {
    const def = WORLD21_QUEST_BY_ID[qs.id];
    if (!def || qs.status === 'rewarded') return qs;
    if (def.type === 'fetch') {
      const progress = Math.min(def.count, inventoryCount(state, def.target ?? ''));
      const status = progress >= def.count ? ('completed' as const) : ('active' as const);
      if (progress !== qs.progress || status !== qs.status) {
        changed = true;
        return { ...qs, progress, status };
      }
      return qs;
    }
    if (def.type === 'inspect') {
      const progress = Math.min(def.count, uniqueMarks(qs).length);
      const status = qs.status === 'active' && progress >= def.count ? ('completed' as const) : qs.status;
      if (progress !== qs.progress || status !== qs.status) {
        changed = true;
        return { ...qs, progress, status };
      }
      return qs;
    }
    if (def.type === 'post') return qs;
    // kill / visit
    if (qs.status !== 'active') return qs;
    if (qs.progress >= def.count) {
      changed = true;
      return { ...qs, status: 'completed' as const };
    }
    return qs;
  });
  return changed ? { ...state, quests } : state;
}

// ---------- События мира: победы, разговоры, осмотр ----------

/**
 * Отмечает победу над противником. Каждый вызов — одна новая победа; completed/rewarded не растут.
 * Третий аргумент — фактическая локация боя; если он не передан вовсе, берётся state.locationId.
 * Явный undefined (например, бой в подземелье) значит «боя в узле нет»: задания с ограничением
 * locationId (С2, С4, К3) такую победу не засчитывают. O1 считает любые победы над рейдерами.
 */
export function worldOnEnemyKilled(
  state: GameState,
  enemyId: string,
  ...locationArg: [locationId?: string]
): GameState {
  const locationId = locationArg.length > 0 ? locationArg[0] : state.locationId;
  let changed = false;
  const quests = state.quests.map((qs) => {
    const def = WORLD21_QUEST_BY_ID[qs.id];
    if (!def || qs.status !== 'active' || def.type !== 'kill' || def.target !== enemyId) return qs;
    if (def.locationId !== undefined && locationId !== def.locationId) return qs;
    changed = true;
    const progress = Math.min(def.count, qs.progress + 1);
    return progress >= def.count
      ? { ...qs, progress, status: 'completed' as const }
      : { ...qs, progress };
  });
  return worldRefreshQuestStatuses(changed ? { ...state, quests } : state);
}

/**
 * Разговор с NPC. Отмечает визит (О5), только если цель задания совпадает с NPC и герой
 * находится в локации этого NPC. Разговор с выдающим (Мироном) цель не отмечает.
 */
export function worldOnTalkNpc(state: GameState, npcId: string): GameState {
  const target = WORLD21_NPC_BY_ID[npcId];
  let changed = false;
  const quests = state.quests.map((qs) => {
    const def = WORLD21_QUEST_BY_ID[qs.id];
    if (!def || qs.status !== 'active' || def.type !== 'visit' || def.target !== npcId) return qs;
    if (!target || state.locationId !== target.locationId) return qs;
    changed = true;
    return { ...qs, progress: def.count, status: 'completed' as const };
  });
  return worldRefreshQuestStatuses(changed ? { ...state, quests } : state);
}

/**
 * Осмотр объекта. Принимается только активным inspect-заданием, в локации объекта.
 * Повторное нажатие на уже отмеченный объект не увеличивает прогресс: ok: true, alreadyMarked: true,
 * то же состояние. Чужие/неактивные/неизвестные объекты — ok: false.
 */
export function worldInspectObject(state: GameState, objectId: string): WorldQuestResult {
  const def = WORLD21_QUESTS.find(
    (quest) => quest.type === 'inspect' && (quest.objects ?? []).some((object) => object.id === objectId),
  );
  if (!def) return { state, ok: false, error: 'Объект не найден' };
  const object = (def.objects ?? []).find((candidate) => candidate.id === objectId);
  const qs = worldGetQuestState(state, def.id);
  if (!object || !qs || qs.status !== 'active') {
    return { state, ok: false, error: 'Объект не относится к активному заданию' };
  }
  if (state.locationId !== object.locationId) {
    return { state, ok: false, error: `Осмотрите объект в локации «${locationName(object.locationId)}»` };
  }
  const marks = uniqueMarks(qs);
  if (marks.includes(objectId)) return { state, ok: true, alreadyMarked: true };
  const nextMarks = [...marks, objectId];
  const progress = Math.min(def.count, nextMarks.length);
  const status = progress >= def.count ? ('completed' as const) : ('active' as const);
  const next: GameState = {
    ...state,
    quests: state.quests.map((item) =>
      item.id === def.id ? { ...item, progress, status, marks: nextMarks } : item,
    ),
  };
  return { state: next, ok: true, alreadyMarked: false };
}

// ---------- Посты О6/С6 ----------

/**
 * Активные post-задания, которые сдаются в указанной локации (по умолчанию — текущей).
 * ready — все requiresVisited есть в истории фактических прибытий state.world.visited
 * (с начала мира, а не с момента принятия). Для неготового поста заполняется reason.
 */
export function worldPostActions(state: GameState, locationId: string = state.locationId): WorldPostAction[] {
  const visited = new Set(state.world?.visited ?? []);
  const actions: WorldPostAction[] = [];
  for (const def of WORLD21_QUESTS) {
    if (def.type !== 'post' || def.actionLocationId !== locationId) continue;
    const qs = worldGetQuestState(state, def.id);
    if (!qs || qs.status !== 'active') continue;
    const missing = (def.requiresVisited ?? []).filter((id) => !visited.has(id));
    const action: WorldPostAction = {
      questId: def.id,
      code: def.code,
      label: def.actionLabel ?? def.title,
      ready: missing.length === 0,
    };
    if (missing.length > 0) action.reason = `Не посещены: ${missing.map(locationName).join(', ')}`;
    actions.push(action);
  }
  return actions;
}

/**
 * Сдача post-задания действием на посту (О6 — водяная печать в Мёртвом лесу, С6 — сверка груза
 * в Стеклянной пустоши). Требует: задание взято и активно, герой в actionLocationId, все
 * requiresVisited есть в истории. Успех одной операцией начисляет опыт/крышки, добавляет допуск
 * (без дублей), ставит rewarded. Повтор невозможен. При отказе состояние не меняется.
 */
export function worldUsePost(state: GameState, questId: string): WorldQuestResult {
  const def = WORLD21_QUEST_BY_ID[questId];
  if (!def) return { state, ok: false, error: 'Задание не найдено' };
  if (def.type !== 'post') return { state, ok: false, error: 'Это задание сдаётся не на посту' };
  const qs = worldGetQuestState(state, questId);
  if (!qs) return { state, ok: false, error: 'Задание не взято' };
  if (qs.status === 'rewarded') return { state, ok: false, error: 'Награда уже получена' };
  if (qs.status !== 'active') return { state, ok: false, error: 'Задание уже выполнено' };
  if (!def.actionLocationId) return { state, ok: false, error: 'У задания не указано место действия' };
  if (state.locationId !== def.actionLocationId) {
    const label = def.actionLabel ?? def.title;
    return {
      state,
      ok: false,
      error: `«${label}» можно выполнить только в локации «${locationName(def.actionLocationId)}»`,
    };
  }
  const missing = missingVisitedNames(state, def);
  if (missing.length > 0) {
    return { state, ok: false, error: `Не посещены обязательные места: ${missing.join(', ')}` };
  }
  return finishQuest(state, def, undefined);
}

// ---------- Награды и сдача ----------

/**
 * Варианты предметной награды. Основной доступен всегда; альтернативы (О3: щит, пояс, аптечка) —
 * только если основной предмет уже есть у героя в сумке или надет. Неизвестные предметы пропускаем.
 * Если у задания нет предметной награды — пустой список.
 */
export function worldQuestRewardOptions(state: GameState, questId: string): WorldQuestRewardOption[] {
  const def = WORLD21_QUEST_BY_ID[questId];
  const mainId = def?.rewards.itemId;
  if (!def || !mainId) return [];
  const mainDef = getWorldItemDef(mainId);
  if (!mainDef) return [];
  const options: WorldQuestRewardOption[] = [
    { itemId: mainId, name: mainDef.name, count: 1, isMain: true },
  ];
  if (!def.rewardAlternatives?.length || !ownsItem(state, mainId)) return options;
  for (const alt of def.rewardAlternatives) {
    const itemDef = getWorldItemDef(alt.itemId);
    if (!itemDef) continue;
    options.push({
      itemId: alt.itemId,
      name: itemDef.name,
      count: Math.max(1, Math.floor(alt.count ?? 1)),
      isMain: false,
      ...(alt.hint ? { hint: alt.hint } : {}),
    });
  }
  return options;
}

/**
 * Сдача задания. kill/visit/inspect/fetch — только у выдающего NPC в его локации и после completed;
 * O3 дополнительно списывает предметы задания из сумки. post (О6/С6) делегируется worldUsePost.
 * Выбор награды: без rewardChoice или rewardChoice === основной предмет — основной вариант;
 * иначе только доступная альтернатива. Полная сумка не даёт сдать задание с предметной наградой
 * (ничего не списывается и не начисляется); без предметной награды полная сумка не мешает.
 * При ошибке состояние не меняется, кроме безопасного refresh.
 */
export function worldCompleteQuest(state: GameState, questId: string, rewardChoice?: string): WorldQuestResult {
  const def = WORLD21_QUEST_BY_ID[questId];
  if (!def) return { state, ok: false, error: 'Задание не найдено' };
  // О6/С6 сдаются на посту, а не у выдающего: единая точка входа для интерфейса.
  if (def.type === 'post') return worldUsePost(state, questId);
  const qs = worldGetQuestState(state, questId);
  if (!qs) return { state, ok: false, error: 'Задание не взято' };
  if (qs.status === 'rewarded') return { state, ok: false, error: 'Награда уже получена' };

  const refreshed = worldRefreshQuestStatuses(state);
  const current = worldGetQuestState(refreshed, questId);
  if (!current || current.status !== 'completed') {
    return { state: refreshed, ok: false, error: 'Условия задания ещё не выполнены' };
  }

  const giver = WORLD21_NPC_BY_ID[def.npcId];
  if (!giver || !WORLD21_LOCATION_BY_ID[giver.locationId]) {
    return { state: refreshed, ok: false, error: 'Выдающий задания не найден' };
  }
  if (refreshed.locationId !== giver.locationId) {
    return {
      state: refreshed,
      ok: false,
      error: `Сдать задание можно только у ${giver.name} в локации «${locationName(giver.locationId)}»`,
    };
  }
  return finishQuest(refreshed, def, rewardChoice);
}

/**
 * Можно ли выдать предмет как добычу/награду. Не-quest предметы — всегда.
 * Quest-предмет — только если есть активное fetch-задание с этим target и в сумке меньше count.
 * Неизвестный предмет — нельзя.
 */
export function worldCanDropRewardItem(state: GameState, itemId: string): boolean {
  const def = getWorldItemDef(itemId);
  if (!def) return false;
  if (def.kind !== 'quest') return true;
  return state.quests.some((qs) => {
    if (qs.status !== 'active') return false;
    const quest = WORLD21_QUEST_BY_ID[qs.id];
    return (
      quest?.type === 'fetch' &&
      quest.target === itemId &&
      inventoryCount(state, itemId) < quest.count
    );
  });
}

// ---------- Подсказки UI, диалоги и список заданий NPC ----------

/**
 * Подсказка UI, где искать цель задания:
 * kill с locationId — [locationId]; kill без ограничения — узлы таблиц встреч этого вида плюс
 * узлы входа в подземелья с ним в пуле; fetch — узлы видов, у которых в дропе этот предмет;
 * visit — локация целевого NPC; inspect — локации объектов; post — [actionLocationId, ...requiresVisited].
 * Уникальные идентификаторы; для неизвестного задания — [].
 */
export function worldQuestTargetLocations(_state: GameState, questId: string): string[] {
  const def = WORLD21_QUEST_BY_ID[questId];
  if (!def) return [];
  switch (def.type) {
    case 'kill':
      return def.locationId ? [def.locationId] : nodesForSpecies(def.target ? [def.target] : []);
    case 'fetch': {
      const droppers = WORLD21_ENEMIES.filter(
        (enemy) => def.target !== undefined && enemy.rewards.itemId === def.target,
      ).map((enemy) => enemy.id);
      return nodesForSpecies(droppers);
    }
    case 'visit': {
      const npc = def.target ? WORLD21_NPC_BY_ID[def.target] : undefined;
      return npc ? [npc.locationId] : [];
    }
    case 'inspect': {
      const result: string[] = [];
      for (const object of def.objects ?? []) {
        if (!result.includes(object.locationId)) result.push(object.locationId);
      }
      return result;
    }
    case 'post': {
      const result: string[] = [];
      for (const locationId of [def.actionLocationId, ...(def.requiresVisited ?? [])]) {
        if (locationId && !result.includes(locationId)) result.push(locationId);
      }
      return result;
    }
    default:
      return [];
  }
}

/**
 * Реплики задания для диалога. Базовый текст — из данных, без изменений.
 * Для К5, если «Отражение» (С5) уже сдано, добавляется реплика Клима: маяк уже слышали.
 * На доступность К5 это не влияет.
 */
export function worldQuestDialogue(state: GameState, questId: string): string[] {
  const def = WORLD21_QUEST_BY_ID[questId];
  if (!def) return [];
  const dialogue = [...def.dialogue];
  if (questId === 'qst_helios_frequency') {
    const reflection = worldGetQuestState(state, 'qst_reflection');
    if (reflection?.status === 'rewarded') dialogue.push(HELIOS_BEACON_KNOWN_LINE);
  }
  return dialogue;
}

/** Все задания NPC (включая взятые и сданные) в порядке данных — для карточки NPC. */
export function worldQuestsForNpc(_state: GameState, npcId: string): WorldQuestDef[] {
  return WORLD21_QUESTS.filter((quest) => quest.npcId === npcId);
}
