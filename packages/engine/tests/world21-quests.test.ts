// #21: движок 17 заданий v4 — доступность, принятие, цели, посты, награды и допуски.
// Модуль импортируется напрямую (index.ts подключает его отдельно); данные и типы — из @urba/shared.
import { describe, expect, it } from 'vitest';
import {
  BALANCE,
  WORLD21_DUNGEONS,
  WORLD21_ENEMIES,
  WORLD21_LOCATION_BY_ID,
  WORLD21_NPC_BY_ID,
  WORLD21_QUESTS,
  WORLD21_QUEST_BY_ID,
  getWorldItemDef,
  type GameState,
  type InventoryItem,
  type QuestState,
  type WorldQuestDef,
} from '@urba/shared';
import { createWorldInitialState } from '@urba/engine';
import {
  worldAcceptQuest,
  worldCanDropRewardItem,
  worldCompleteQuest,
  worldGetQuestState,
  worldInspectObject,
  worldOnEnemyKilled,
  worldOnTalkNpc,
  worldPostActions,
  worldQuestAvailable,
  worldQuestBlockReason,
  worldQuestDialogue,
  worldQuestProgress,
  worldQuestRewardOptions,
  worldQuestsForNpc,
  worldQuestTargetLocations,
  worldRefreshQuestStatuses,
  worldUsePost,
} from '../src/world21/quests';

const capacity = BALANCE.inventory.maxSlots;

// ---------- Помощники состояния ----------

function base(seed = 21): GameState {
  return createWorldInitialState('Тест', 0, 1, seed);
}

function atLevel(state: GameState, level: number, exp = 0): GameState {
  return { ...state, character: { ...state.character, level, exp } };
}

function at(state: GameState, node: string): GameState {
  return { ...state, locationId: node, travel: null };
}

function withVisited(state: GameState, visited: string[]): GameState {
  return { ...state, world: { ...state.world!, visited: [...visited] } };
}

function withPermits(state: GameState, permits: ('salt' | 'kuznya')[]): GameState {
  return { ...state, world: { ...state.world!, permits: [...permits] } };
}

function withQuests(state: GameState, quests: QuestState[]): GameState {
  return { ...state, quests: quests.map((q) => ({ ...q })) };
}

function item(id: string, uid: string): InventoryItem {
  const def = getWorldItemDef(id);
  if (!def) throw new Error(`Неизвестный предмет: ${id}`);
  return { ...def, uid };
}

function addItems(state: GameState, entries: { id: string; uid: string }[]): GameState {
  return { ...state, inventory: [...state.inventory, ...entries.map((e) => item(e.id, e.uid))] };
}

function countId(state: GameState, itemId: string): number {
  return state.inventory.filter((i) => i.id === itemId).length;
}

/** Наполняет сумку до total слотов «Антирадом» (не совпадает с наградами заданий). */
function fillBag(state: GameState, total: number): GameState {
  const inventory = [...state.inventory];
  let n = 0;
  while (inventory.length < total) {
    inventory.push(item('p_antirad', `fill_${n}`));
    n += 1;
  }
  return { ...state, inventory };
}

function accept(state: GameState, questId: string): GameState {
  const res = worldAcceptQuest(state, questId);
  expect(res.ok, res.error).toBe(true);
  return res.state;
}

// ---------- Данные: все 17 заданий ----------

interface QuestExpectation {
  code: string;
  npcId: string;
  type: WorldQuestDef['type'];
  minLevel: number;
  count: number;
  target?: string;
  locationId?: string;
  objects?: [string, string][];
  actionLocationId?: string;
  requiresVisited?: string[];
  grantsPermit?: 'salt' | 'kuznya';
  exp: number;
  gold: number;
  itemId?: string;
}

describe('#21 · задания: данные и общие правила', () => {
  it('17 заданий: коды, выдающие, уровни, типы, цели, объекты, условия и награды', () => {
    const expected: Record<string, QuestExpectation> = {
      qst_raiders: {
        code: 'О1', npcId: 'npc_overseer', type: 'kill', minLevel: 1, count: 3,
        target: 'en_raider', exp: 120, gold: 40, itemId: 'p_small_stim',
      },
      qst_stretcher: {
        code: 'О2', npcId: 'npc_overseer', type: 'inspect', minLevel: 1, count: 1,
        objects: [['obj_stretcher', 'loc_dump']], exp: 90, gold: 24,
      },
      qst_serum: {
        code: 'О3', npcId: 'npc_overseer', type: 'fetch', minLevel: 3, count: 1,
        target: 'q_serum', exp: 80, gold: 35, itemId: 'h_dust_helmet',
      },
      qst_filters: {
        code: 'О4', npcId: 'npc_scavenger', type: 'inspect', minLevel: 5, count: 2,
        objects: [['obj_ruins_vent', 'loc_old_city_ruins'], ['obj_ruins_basement', 'loc_old_city_ruins']],
        exp: 130, gold: 40,
      },
      qst_visit_medic: {
        code: 'О5', npcId: 'npc_overseer', type: 'visit', minLevel: 7, count: 1,
        target: 'npc_medic', locationId: 'loc_dead_forest', exp: 60, gold: 25, itemId: 'p_antirad',
      },
      qst_water_seal: {
        code: 'О6', npcId: 'npc_overseer', type: 'post', minLevel: 10, count: 1,
        actionLocationId: 'loc_dead_forest',
        requiresVisited: ['loc_dump', 'loc_old_city_ruins', 'loc_dead_forest'],
        grantsPermit: 'salt', exp: 270, gold: 90,
      },
      qst_salt_price: {
        code: 'С1', npcId: 'npc_rada', type: 'inspect', minLevel: 10, count: 1,
        objects: [['obj_salt_tract_seal', 'loc_salt_tract']], exp: 180, gold: 60,
      },
      qst_false_signal: {
        code: 'С2', npcId: 'npc_levko', type: 'kill', minLevel: 12, count: 2,
        target: 'en_drone_guard', locationId: 'loc_salt_tract', exp: 200, gold: 68,
      },
      qst_dead_water: {
        code: 'С3', npcId: 'npc_nira', type: 'inspect', minLevel: 14, count: 2,
        objects: [['obj_chem_pipe', 'loc_chem_floodplain'], ['obj_chem_backwater', 'loc_chem_floodplain']],
        exp: 220, gold: 76,
      },
      qst_night_graze: {
        code: 'С4', npcId: 'npc_nira', type: 'kill', minLevel: 16, count: 3,
        target: 'en_scavenger', locationId: 'loc_chem_floodplain', exp: 240, gold: 84,
      },
      qst_reflection: {
        code: 'С5', npcId: 'npc_rada', type: 'inspect', minLevel: 18, count: 2,
        objects: [['obj_glass_beacon', 'loc_glass_waste'], ['obj_glass_signal', 'loc_glass_waste']],
        exp: 260, gold: 92,
      },
      qst_cargo: {
        code: 'С6', npcId: 'npc_rada', type: 'post', minLevel: 20, count: 1,
        actionLocationId: 'loc_glass_waste',
        requiresVisited: ['loc_salt_tract', 'loc_chem_floodplain', 'loc_glass_waste'],
        grantsPermit: 'kuznya', exp: 420, gold: 150,
      },
      qst_cold_caravan: {
        code: 'К1', npcId: 'npc_klim', type: 'inspect', minLevel: 20, count: 1,
        objects: [['obj_slag_cart', 'loc_slag_hills']], exp: 280, gold: 100,
      },
      qst_three_rivets: {
        code: 'К2', npcId: 'npc_iva', type: 'inspect', minLevel: 22, count: 3,
        objects: [
          ['obj_slag_skeleton_1', 'loc_slag_hills'],
          ['obj_slag_skeleton_2', 'loc_slag_hills'],
          ['obj_slag_skeleton_3', 'loc_slag_hills'],
        ],
        exp: 300, gold: 108,
      },
      qst_blind_spot: {
        code: 'К3', npcId: 'npc_klim', type: 'kill', minLevel: 24, count: 2,
        target: 'en_sec_turret', locationId: 'loc_rust_field', exp: 320, gold: 116,
      },
      qst_last_shift: {
        code: 'К4', npcId: 'npc_iva', type: 'inspect', minLevel: 26, count: 1,
        objects: [['obj_rust_journal', 'loc_rust_field']], exp: 340, gold: 124,
      },
      qst_helios_frequency: {
        code: 'К5', npcId: 'npc_klim', type: 'inspect', minLevel: 28, count: 2,
        objects: [['obj_pit_receiver', 'loc_pit'], ['obj_pit_entrance', 'loc_pit']],
        exp: 360, gold: 132,
      },
    };

    expect(WORLD21_QUESTS).toHaveLength(17);
    expect(Object.keys(expected)).toHaveLength(17);
    expect(WORLD21_QUESTS.map((q) => q.code)).toEqual([
      'О1', 'О2', 'О3', 'О4', 'О5', 'О6',
      'С1', 'С2', 'С3', 'С4', 'С5', 'С6',
      'К1', 'К2', 'К3', 'К4', 'К5',
    ]);
    expect(WORLD21_QUESTS.reduce((sum, q) => sum + q.rewards.exp, 0)).toBe(3870);
    expect(WORLD21_QUESTS.reduce((sum, q) => sum + q.rewards.gold, 0)).toBe(1364);

    for (const [id, e] of Object.entries(expected)) {
      const def = WORLD21_QUEST_BY_ID[id];
      expect(def, id).toBeTruthy();
      expect(def.id, id).toBe(id);
      expect(def.code, id).toBe(e.code);
      expect(def.npcId, id).toBe(e.npcId);
      expect(def.type, id).toBe(e.type);
      expect(def.minLevel, id).toBe(e.minLevel);
      expect(def.count, id).toBe(e.count);
      expect(def.target, id).toBe(e.target);
      expect(def.locationId, id).toBe(e.locationId);
      expect(def.objects?.map((o) => [o.id, o.locationId]), id).toEqual(e.objects);
      expect(def.actionLocationId, id).toBe(e.actionLocationId);
      expect(def.requiresVisited, id).toEqual(e.requiresVisited);
      expect(def.grantsPermit, id).toBe(e.grantsPermit);
      expect(def.rewards, id).toEqual({
        exp: e.exp,
        gold: e.gold,
        ...(e.itemId ? { itemId: e.itemId } : {}),
      });
      expect(def.dialogue.length, id).toBeGreaterThanOrEqual(2);

      // Выдающий NPC и его локация существуют; герой может до них дойти по миру.
      const giver = WORLD21_NPC_BY_ID[def.npcId];
      expect(giver, `${id}: NPC`).toBeTruthy();
      expect(WORLD21_LOCATION_BY_ID[giver.locationId], `${id}: локация NPC`).toBeTruthy();
      // Цели и предметы наград ссылаются на существующие записи каталога мира.
      if (def.type === 'kill') {
        expect(WORLD21_ENEMIES.some((enemy) => enemy.id === def.target), `${id}: вид`).toBe(true);
      }
      if (def.type === 'visit') expect(WORLD21_NPC_BY_ID[def.target!], `${id}: цель`).toBeTruthy();
      if (e.itemId) expect(getWorldItemDef(e.itemId), `${id}: награда`).toBeTruthy();
      for (const alt of def.rewardAlternatives ?? []) {
        expect(getWorldItemDef(alt.itemId), `${id}: альтернатива ${alt.itemId}`).toBeTruthy();
        expect(Math.max(1, alt.count ?? 1), `${id}: ${alt.itemId}`).toBeGreaterThanOrEqual(1);
      }
    }

    // inspect: объектов ровно count, каждому объекту своя локация; ID объектов уникальны по миру.
    const inspectQuests = WORLD21_QUESTS.filter((q) => q.type === 'inspect');
    for (const quest of inspectQuests) {
      expect(quest.objects?.length, quest.id).toBe(quest.count);
      for (const object of quest.objects ?? []) {
        expect(WORLD21_LOCATION_BY_ID[object.locationId], `${quest.id}: ${object.id}`).toBeTruthy();
        expect(object.label.length, `${quest.id}: ${object.id}`).toBeGreaterThan(0);
      }
    }
    const objectIds = WORLD21_QUESTS.flatMap((q) => (q.objects ?? []).map((o) => o.id));
    expect(new Set(objectIds).size).toBe(objectIds.length);

    // Посты: actionLocation входит в обязательные посещения, допуск — постоянный.
    for (const quest of WORLD21_QUESTS.filter((q) => q.type === 'post')) {
      expect(quest.requiresVisited, quest.id).toContain(quest.actionLocationId);
      expect(quest.grantsPermit, quest.id).toBeTruthy();
    }
    expect(WORLD21_QUEST_BY_ID['qst_water_seal']).toMatchObject({
      grantsPermit: 'salt', actionLocationId: 'loc_dead_forest', actionLabel: 'Предъявить водяную печать',
    });
    expect(WORLD21_QUEST_BY_ID['qst_cargo']).toMatchObject({
      grantsPermit: 'kuznya', actionLocationId: 'loc_glass_waste', actionLabel: 'Сверить груз',
    });

    // О3: основной шлем и три прежние альтернативы (щит, пояс, аптечка).
    expect(WORLD21_QUEST_BY_ID['qst_serum'].rewardAlternatives).toEqual([
      { itemId: 's_scrap_shield', hint: 'в пустой слот «Щит»' },
      { itemId: 'b_scrap_belt', hint: 'в пустой слот «Живот»' },
      { itemId: 'p_field_medkit', count: 1, hint: 'расходник' },
    ]);
  });

  it('все 17 заданий принимаются в своей локации на своём уровне', () => {
    for (const def of WORLD21_QUESTS) {
      const giver = WORLD21_NPC_BY_ID[def.npcId];
      const state = atLevel(at(base(), giver.locationId), def.minLevel);
      expect(worldQuestBlockReason(state, def.id), def.id).toBeNull();
      const res = worldAcceptQuest(state, def.id);
      expect(res.ok, `${def.id}: ${res.error}`).toBe(true);
      expect(res.state.quests.some((q) => q.id === def.id), def.id).toBe(true);
      expect(res.state.world!.permits, def.id).toEqual([]);
    }
  });

  it('worldQuestsForNpc: все задания NPC, включая взятые и сданные; порядок данных; чужой NPC — пусто', () => {
    const state = atLevel(base(), 1);
    const ids = (s: GameState, npcId: string) => worldQuestsForNpc(s, npcId).map((q) => q.id);
    expect(ids(state, 'npc_overseer')).toEqual([
      'qst_raiders', 'qst_stretcher', 'qst_serum', 'qst_visit_medic', 'qst_water_seal',
    ]);
    expect(ids(state, 'npc_scavenger')).toEqual(['qst_filters']);
    expect(ids(state, 'npc_rada')).toEqual(['qst_salt_price', 'qst_reflection', 'qst_cargo']);
    expect(ids(state, 'npc_levko')).toEqual(['qst_false_signal']);
    expect(ids(state, 'npc_nira')).toEqual(['qst_dead_water', 'qst_night_graze']);
    expect(ids(state, 'npc_klim')).toEqual(['qst_cold_caravan', 'qst_blind_spot', 'qst_helios_frequency']);
    expect(ids(state, 'npc_iva')).toEqual(['qst_three_rivets', 'qst_last_shift']);
    expect(ids(state, 'npc_medic')).toEqual([]);
    expect(ids(state, 'npc_rep_kontur')).toEqual([]);
    // Взятое и сданное задание остаётся в списке для карточки NPC.
    let taken = accept(state, 'qst_raiders');
    taken = {
      ...taken,
      quests: taken.quests.map((q) => (q.id === 'qst_raiders' ? { ...q, status: 'rewarded' as const, progress: 3 } : q)),
    };
    expect(ids(taken, 'npc_overseer')).toHaveLength(5);
    expect(ids(taken, 'npc_overseer')).toContain('qst_raiders');
    // Все 17 распределены по выдающим без потерь.
    const givers = [...new Set(WORLD21_QUESTS.map((q) => q.npcId))];
    expect(givers).toHaveLength(7);
    const total = givers.reduce((sum, npcId) => sum + worldQuestsForNpc(state, npcId).length, 0);
    expect(total).toBe(17);
  });
});

// ---------- Доступность и принятие ----------

describe('#21 · доступность и принятие', () => {
  it('доступность: существование, уровень, место выдачи, повтор; проверка без побочных эффектов', () => {
    const state = atLevel(base(), 1);
    const snapshot = structuredClone(state);
    expect(worldQuestAvailable(state, 'qst_raiders')).toBe(true);
    expect(worldQuestBlockReason(state, 'qst_raiders')).toBeNull();
    expect(worldQuestAvailable(state, 'unknown')).toBe(false);
    expect(worldQuestBlockReason(state, 'unknown')).toContain('не найдено');
    // Уровень: О3 с 3-го, а не раньше.
    expect(worldQuestAvailable(state, 'qst_serum')).toBe(false);
    expect(worldQuestBlockReason(state, 'qst_serum')).toMatch(/уровень 3/i);
    expect(worldQuestAvailable(atLevel(state, 2), 'qst_serum')).toBe(false);
    expect(worldQuestAvailable(atLevel(state, 3), 'qst_serum')).toBe(true);
    // Место: Левко выдаёт С2 в Соли, а герой в Убежище.
    const lvl12 = atLevel(state, 12);
    expect(worldQuestBlockReason(lvl12, 'qst_false_signal')).toMatch(/Левко/);
    expect(worldQuestBlockReason(lvl12, 'qst_false_signal')).toMatch(/Соль/);
    expect(worldQuestAvailable(lvl12, 'qst_false_signal')).toBe(false);
    expect(worldQuestAvailable(at(lvl12, 'loc_salt'), 'qst_false_signal')).toBe(true);
    // Место: Рада в Соли; у Мирона её задания не взять.
    const lvl10 = atLevel(state, 10);
    expect(worldQuestAvailable(lvl10, 'qst_salt_price')).toBe(false);
    expect(worldQuestBlockReason(lvl10, 'qst_salt_price')).toMatch(/Рада/);
    expect(worldQuestAvailable(at(lvl10, 'loc_salt'), 'qst_salt_price')).toBe(true);
    // Повтор.
    const taken = accept(state, 'qst_raiders');
    expect(worldQuestAvailable(taken, 'qst_raiders')).toBe(false);
    expect(worldQuestBlockReason(taken, 'qst_raiders')).toContain('уже взято');
    // Проверки не изменили исходное состояние.
    expect(state).toEqual(snapshot);
  });

  it('принятие: запись active/0/marks []; отказы без изменений; О3 с ампулой сразу completed; пост не даёт допуск', () => {
    const state = base();
    const unknown = worldAcceptQuest(state, 'unknown');
    expect(unknown.ok).toBe(false);
    expect(unknown.error).toContain('не найдено');
    expect(unknown.state).toBe(state);
    // Низкий уровень.
    const low = worldAcceptQuest(state, 'qst_serum');
    expect(low.ok).toBe(false);
    expect(low.error).toMatch(/уровень 3/i);
    expect(low.state).toBe(state);
    expect(low.state.quests).toEqual([]);
    // Не в локации выдающего: Левко в Соли, герой в Убежище.
    const remote = worldAcceptQuest(atLevel(state, 12), 'qst_false_signal');
    expect(remote.ok).toBe(false);
    expect(remote.error).toMatch(/Левко/);
    expect(remote.state.quests).toEqual([]);
    // Успешное принятие: запись ровно по правилам.
    const accepted = worldAcceptQuest(state, 'qst_raiders');
    expect(accepted.ok).toBe(true);
    expect(accepted.error).toBeUndefined();
    expect(worldGetQuestState(accepted.state, 'qst_raiders')).toEqual({
      id: 'qst_raiders', status: 'active', progress: 0, marks: [],
    });
    // Повторное принятие.
    const again = worldAcceptQuest(accepted.state, 'qst_raiders');
    expect(again.ok).toBe(false);
    expect(again.error).toContain('уже взято');
    expect(again.state).toBe(accepted.state);
    // inspect тоже получает marks: [].
    const filters = worldAcceptQuest(atLevel(state, 5), 'qst_filters');
    expect(filters.ok).toBe(true);
    expect(worldGetQuestState(filters.state, 'qst_filters')).toEqual({
      id: 'qst_filters', status: 'active', progress: 0, marks: [],
    });
    // О3: ампула была в сумке до принятия — учитывается, задание сразу completed.
    const withSerum = addItems(atLevel(state, 3), [{ id: 'q_serum', uid: 'pre_serum' }]);
    const serumAccepted = worldAcceptQuest(withSerum, 'qst_serum');
    expect(serumAccepted.ok).toBe(true);
    expect(worldGetQuestState(serumAccepted.state, 'qst_serum')).toMatchObject({
      status: 'completed', progress: 1,
    });
    // Пост: принятие «листа» не выдаёт допуск и не закрывает задание.
    const postAccepted = worldAcceptQuest(atLevel(state, 10), 'qst_water_seal');
    expect(postAccepted.ok).toBe(true);
    expect(worldGetQuestState(postAccepted.state, 'qst_water_seal')).toMatchObject({
      status: 'active', progress: 0, marks: [],
    });
    expect(postAccepted.state.world!.permits).toEqual([]);
  });

  it('worldCompleteQuest: неизвестное/невзятое/невыполненное не сдаётся и не начисляет', () => {
    let state = atLevel(base(), 1);
    expect(worldCompleteQuest(state, 'unknown').ok).toBe(false);
    expect(worldCompleteQuest(state, 'qst_raiders').ok).toBe(false);
    state = accept(state, 'qst_raiders');
    const notReady = worldCompleteQuest(state, 'qst_raiders');
    expect(notReady.ok).toBe(false);
    expect(notReady.error).toContain('не выполнены');
    expect(notReady.state).toBe(state); // безопасный refresh ничего не изменил
    state = worldOnEnemyKilled(state, 'en_raider');
    expect(worldCompleteQuest(state, 'qst_raiders').ok).toBe(false);
    state = worldOnEnemyKilled(state, 'en_raider');
    state = worldOnEnemyKilled(state, 'en_raider');
    expect(worldCompleteQuest(state, 'qst_raiders').ok).toBe(true);
  });
});

// ---------- Убийства: О1, С2, С4, К3 ----------

describe('#21 · цели на убийство', () => {
  it('О1: любые рейдеры, каждая победа один раз; после completed и rewarded счётчик не растёт', () => {
    let state = accept(base(), 'qst_raiders');
    expect(worldQuestProgress(state, 'qst_raiders')).toBe(0);
    // Другой вид не считается.
    state = worldOnEnemyKilled(state, 'en_rad_rat');
    expect(worldGetQuestState(state, 'qst_raiders')).toMatchObject({ status: 'active', progress: 0 });
    // Первая победа — в Убежище (локация по умолчанию).
    state = worldOnEnemyKilled(state, 'en_raider');
    expect(worldGetQuestState(state, 'qst_raiders')).toMatchObject({ status: 'active', progress: 1 });
    // Вторая — на Ржавом поле, третья — в Котловане: О1 не ограничен локацией.
    state = worldOnEnemyKilled(at(state, 'loc_rust_field'), 'en_raider', 'loc_rust_field');
    expect(worldGetQuestState(state, 'qst_raiders')).toMatchObject({ status: 'active', progress: 2 });
    state = worldOnEnemyKilled(state, 'en_raider', 'loc_pit');
    expect(worldGetQuestState(state, 'qst_raiders')).toMatchObject({ status: 'completed', progress: 3 });
    // После completed новые победы счётчик не увеличивают.
    const extra = worldOnEnemyKilled(state, 'en_raider', 'loc_pit');
    expect(worldGetQuestState(extra, 'qst_raiders')).toMatchObject({ status: 'completed', progress: 3 });
    // Сдача у Мирона; победа после rewarded ничего не меняет.
    const done = worldCompleteQuest(at(extra, 'loc_shelter12'), 'qst_raiders');
    expect(done.ok).toBe(true);
    const rewarded = done.state;
    const after = worldOnEnemyKilled(rewarded, 'en_raider');
    expect(worldGetQuestState(after, 'qst_raiders')).toMatchObject({ status: 'rewarded', progress: 3 });
    expect(after.character.exp).toBe(rewarded.character.exp);
    expect(after.gold).toBe(rewarded.gold);
    expect(countId(after, 'p_small_stim')).toBe(countId(rewarded, 'p_small_stim'));
  });

  it('С2: только дроны на Соляном тракте; чужая локация, подземелье и явный undefined не считаются', () => {
    let state = atLevel(at(base(), 'loc_salt'), 12);
    state = accept(state, 'qst_false_signal'); // Левко в Соли
    // В Соли (локация по умолчанию) и в чужой локации — не считается.
    state = worldOnEnemyKilled(state, 'en_drone_guard');
    state = worldOnEnemyKilled(at(state, 'loc_chem_floodplain'), 'en_drone_guard', 'loc_chem_floodplain');
    expect(worldGetQuestState(state, 'qst_false_signal')).toMatchObject({ status: 'active', progress: 0 });
    // Герой на тракте: подземелье и явный undefined (бой вне узла) не считаются.
    state = at(state, 'loc_salt_tract');
    state = worldOnEnemyKilled(state, 'en_drone_guard', 'dungeon_salt_mines');
    state = worldOnEnemyKilled(state, 'en_drone_guard', undefined);
    expect(worldGetQuestState(state, 'qst_false_signal')).toMatchObject({ status: 'active', progress: 0 });
    // На тракте считается только нужный вид.
    state = worldOnEnemyKilled(state, 'en_scavenger', 'loc_salt_tract');
    expect(worldGetQuestState(state, 'qst_false_signal')).toMatchObject({ status: 'active', progress: 0 });
    state = worldOnEnemyKilled(state, 'en_drone_guard', 'loc_salt_tract');
    expect(worldGetQuestState(state, 'qst_false_signal')).toMatchObject({ status: 'active', progress: 1 });
    // Без третьего аргумента берётся текущая локация героя — тракт, победа засчитывается.
    state = worldOnEnemyKilled(state, 'en_drone_guard');
    expect(worldGetQuestState(state, 'qst_false_signal')).toMatchObject({ status: 'completed', progress: 2 });
    // Повтор после completed не растёт.
    state = worldOnEnemyKilled(state, 'en_drone_guard', 'loc_salt_tract');
    expect(worldGetQuestState(state, 'qst_false_signal')).toMatchObject({ status: 'completed', progress: 2 });
  });

  it('С4 и К3: только свои локации; чужие узлы, подземелья и не тот вид не считаются', () => {
    // С4: падальщики в Химической пойме (Нира в Соли).
    let c4 = atLevel(at(base(), 'loc_salt'), 16);
    c4 = accept(c4, 'qst_night_graze');
    c4 = at(c4, 'loc_chem_floodplain');
    c4 = worldOnEnemyKilled(c4, 'en_scavenger', 'loc_glass_waste');
    c4 = worldOnEnemyKilled(c4, 'en_scavenger', 'dungeon_salt_mines');
    c4 = worldOnEnemyKilled(c4, 'en_scavenger', 'loc_salt');
    c4 = worldOnEnemyKilled(c4, 'en_scavenger', undefined);
    c4 = worldOnEnemyKilled(c4, 'en_chem_zombie', 'loc_chem_floodplain');
    expect(worldGetQuestState(c4, 'qst_night_graze')).toMatchObject({ status: 'active', progress: 0 });
    c4 = worldOnEnemyKilled(c4, 'en_scavenger'); // по умолчанию — пойма
    c4 = worldOnEnemyKilled(c4, 'en_scavenger', 'loc_chem_floodplain');
    c4 = worldOnEnemyKilled(c4, 'en_scavenger', 'loc_chem_floodplain');
    expect(worldGetQuestState(c4, 'qst_night_graze')).toMatchObject({ status: 'completed', progress: 3 });

    // К3: турели на Ржавом поле (Клим в Кузне).
    let k3 = atLevel(at(base(), 'loc_kuznya'), 24);
    k3 = accept(k3, 'qst_blind_spot');
    k3 = at(k3, 'loc_rust_field');
    k3 = worldOnEnemyKilled(k3, 'en_sec_turret', 'loc_pit');
    k3 = worldOnEnemyKilled(k3, 'en_sec_turret', 'loc_slag_hills');
    k3 = worldOnEnemyKilled(k3, 'en_sec_turret', 'dungeon_factory');
    k3 = worldOnEnemyKilled(k3, 'en_raider'); // другой вид даже на Ржавом поле
    expect(worldGetQuestState(k3, 'qst_blind_spot')).toMatchObject({ status: 'active', progress: 0 });
    k3 = worldOnEnemyKilled(k3, 'en_sec_turret'); // по умолчанию — Ржавое поле
    k3 = worldOnEnemyKilled(k3, 'en_sec_turret', 'loc_rust_field');
    expect(worldGetQuestState(k3, 'qst_blind_spot')).toMatchObject({ status: 'completed', progress: 2 });
  });
});

// ---------- Осмотр: О2, О4 и остальные inspect ----------

describe('#21 · осмотр объектов', () => {
  it('О4: marks уникальны, повтор не увеличивает прогресс; чужие/неактивные/неизвестные объекты отклоняются', () => {
    let state = atLevel(base(), 5);
    // До принятия объект не принимается.
    const beforeAccept = worldInspectObject(at(state, 'loc_old_city_ruins'), 'obj_ruins_vent');
    expect(beforeAccept.ok).toBe(false);
    state = accept(state, 'qst_filters'); // Грэм в Убежище
    // Не та локация.
    const wrongLocation = worldInspectObject(state, 'obj_ruins_vent');
    expect(wrongLocation.ok).toBe(false);
    expect(wrongLocation.error).toMatch(/Руины Старого города/);
    expect(wrongLocation.state).toBe(state);
    // Первый объект.
    const atRuins = at(state, 'loc_old_city_ruins');
    const first = worldInspectObject(atRuins, 'obj_ruins_vent');
    expect(first.ok).toBe(true);
    expect(first.alreadyMarked).toBe(false);
    expect(worldGetQuestState(first.state, 'qst_filters')).toMatchObject({
      status: 'active', progress: 1, marks: ['obj_ruins_vent'],
    });
    // Повторное нажатие на тот же объект: ok, alreadyMarked, прогресс и состояние те же.
    const repeat = worldInspectObject(first.state, 'obj_ruins_vent');
    expect(repeat.ok).toBe(true);
    expect(repeat.alreadyMarked).toBe(true);
    expect(repeat.state).toBe(first.state);
    expect(worldQuestProgress(repeat.state, 'qst_filters')).toBe(1);
    // Объект чужого (невзятого) задания и неизвестный объект.
    const stranger = worldInspectObject(first.state, 'obj_chem_pipe');
    expect(stranger.ok).toBe(false);
    const unknown = worldInspectObject(first.state, 'obj_unknown');
    expect(unknown.ok).toBe(false);
    expect(unknown.error).toContain('не найден');
    // Второй объект завершает задание.
    const second = worldInspectObject(first.state, 'obj_ruins_basement');
    expect(second.ok).toBe(true);
    expect(worldGetQuestState(second.state, 'qst_filters')).toMatchObject({
      status: 'completed', progress: 2, marks: ['obj_ruins_vent', 'obj_ruins_basement'],
    });
    // Завершённое задание уже не active: осмотр больше не принимается.
    expect(worldInspectObject(second.state, 'obj_ruins_vent').ok).toBe(false);
  });

  it('О2: носилки на Свалке; сдача только у Мирона в Убежище; повторная сдача невозможна', () => {
    let state = accept(base(), 'qst_stretcher');
    expect(worldQuestProgress(state, 'qst_stretcher')).toBe(0);
    const atDump = at(state, 'loc_dump');
    const examined = worldInspectObject(atDump, 'obj_stretcher');
    expect(examined.ok).toBe(true);
    expect(worldGetQuestState(examined.state, 'qst_stretcher')).toMatchObject({
      status: 'completed', progress: 1, marks: ['obj_stretcher'],
    });
    // О2 — один объект: после завершения задание уже не active, повтор даёт ok: false.
    expect(worldInspectObject(examined.state, 'obj_stretcher').ok).toBe(false);
    // В Свалке не сдать: Мирон в Убежище.
    const notAtGiver = worldCompleteQuest(examined.state, 'qst_stretcher');
    expect(notAtGiver.ok).toBe(false);
    expect(notAtGiver.error).toMatch(/Мирон/);
    expect(notAtGiver.error).toMatch(/Убежище 12/);
    expect(worldGetQuestState(notAtGiver.state, 'qst_stretcher')?.status).toBe('completed');
    // Сдача у Мирона: опыт, крышки, без предмета, уровень не повышен.
    const before = examined.state;
    const done = worldCompleteQuest(at(before, 'loc_shelter12'), 'qst_stretcher');
    expect(done.ok).toBe(true);
    expect(worldGetQuestState(done.state, 'qst_stretcher')?.status).toBe('rewarded');
    expect(done.state.gold).toBe(before.gold + 24);
    expect(done.state.character.exp).toBe(before.character.exp + 90);
    expect(done.leveledUp).toEqual([]);
    expect(done.state.inventory).toHaveLength(before.inventory.length);
    // Повтор.
    const again = worldCompleteQuest(done.state, 'qst_stretcher');
    expect(again.ok).toBe(false);
    expect(again.error).toContain('уже получена');
    expect(again.state).toBe(done.state);
  });

  it('progress: fetch по сумке, inspect по уникальным marks, kill/visit по qs.progress с ограничением count', () => {
    let state = atLevel(base(), 3);
    expect(worldQuestProgress(state, 'qst_serum')).toBe(0); // не взято
    expect(worldQuestProgress(state, 'unknown')).toBe(0);
    state = withQuests(state, [
      { id: 'qst_serum', status: 'active', progress: 0 },
      { id: 'qst_filters', status: 'active', progress: 0, marks: ['obj_ruins_vent', 'obj_ruins_vent', 'obj_ruins_basement', 'obj_extra'] },
      { id: 'qst_night_graze', status: 'active', progress: 9 },
      { id: 'qst_water_seal', status: 'active', progress: 0 },
      { id: 'qst_raiders', status: 'completed', progress: 3 },
    ]);
    expect(worldQuestProgress(state, 'qst_serum')).toBe(0);
    state = addItems(state, [{ id: 'q_serum', uid: 'progress_1' }, { id: 'q_serum', uid: 'progress_2' }]);
    expect(worldQuestProgress(state, 'qst_serum')).toBe(1); // count = 1
    expect(worldQuestProgress(state, 'qst_filters')).toBe(2); // 3 уникальных marks, count = 2
    expect(worldQuestProgress(state, 'qst_night_graze')).toBe(3); // 9 ограничено count = 3
    expect(worldQuestProgress(state, 'qst_water_seal')).toBe(0);
    expect(worldQuestProgress(state, 'qst_raiders')).toBe(3);
    expect(worldQuestProgress(state, 'qst_visit_medic')).toBe(0); // не взято
  });
});

// ---------- Визит: О5 ----------

describe('#21 · визит О5', () => {
  it('О5: разговор с Ведой только в Мёртвом лесу; Мирон и чужая локация цель не отмечают; сдача у Мирона', () => {
    let state = atLevel(base(), 7);
    state = accept(state, 'qst_visit_medic');
    // Разговор с Мироном (выдающим) цель не отмечает.
    state = worldOnTalkNpc(state, 'npc_overseer');
    expect(worldGetQuestState(state, 'qst_visit_medic')).toMatchObject({ status: 'active', progress: 0 });
    // Веда, но герой не в её локации.
    const wrongLocation = worldOnTalkNpc(state, 'npc_medic');
    expect(wrongLocation).toBe(state);
    expect(worldGetQuestState(wrongLocation, 'qst_visit_medic')).toMatchObject({ status: 'active', progress: 0 });
    // В Мёртвом лесу разговор отмечает визит.
    state = worldOnTalkNpc(at(state, 'loc_dead_forest'), 'npc_medic');
    expect(worldGetQuestState(state, 'qst_visit_medic')).toMatchObject({ status: 'completed', progress: 1 });
    // Повторный разговор ничего не меняет.
    const again = worldOnTalkNpc(state, 'npc_medic');
    expect(again).toBe(state);
    expect(worldGetQuestState(again, 'qst_visit_medic')).toMatchObject({ status: 'completed', progress: 1 });
    // Сдать в лесу нельзя — Мирон в Убежище.
    const early = worldCompleteQuest(state, 'qst_visit_medic');
    expect(early.ok).toBe(false);
    expect(early.error).toMatch(/Мирон/);
    // Возврат к Мирону: награда «Антирад», опыт и крышки.
    const done = worldCompleteQuest(at(state, 'loc_shelter12'), 'qst_visit_medic');
    expect(done.ok).toBe(true);
    expect(worldGetQuestState(done.state, 'qst_visit_medic')?.status).toBe('rewarded');
    expect(countId(done.state, 'p_antirad')).toBe(1);
    expect(done.state.gold).toBe(state.gold + 25);
    expect(done.state.character.exp).toBe(60);
    expect(done.leveledUp).toEqual([]);
  });
});

// ---------- Добыча: О3 ----------

describe('#21 · сыворотка О3', () => {
  it('О3: ампула до принятия учитывается; сдача списывает её из сумки; canDrop и повтор', () => {
    let state = atLevel(base(), 3);
    state = addItems(state, [{ id: 'q_serum', uid: 'serum_1' }]);
    // Активного задания ещё нет — квестовый предмет не может выпасть.
    expect(worldCanDropRewardItem(state, 'q_serum')).toBe(false);
    const accepted = accept(state, 'qst_serum');
    expect(worldGetQuestState(accepted, 'qst_serum')).toMatchObject({ status: 'completed', progress: 1 });
    // 1 из 1 уже в сумке — новый выпадать не должен.
    expect(worldCanDropRewardItem(accepted, 'q_serum')).toBe(false);
    expect(countId(accepted, 'h_dust_helmet')).toBe(0);
    const done = worldCompleteQuest(accepted, 'qst_serum');
    expect(done.ok).toBe(true);
    expect(worldGetQuestState(done.state, 'qst_serum')?.status).toBe('rewarded');
    expect(countId(done.state, 'q_serum')).toBe(0);
    expect(countId(done.state, 'h_dust_helmet')).toBe(1);
    expect(done.state.gold).toBe(accepted.gold + 35);
    expect(done.state.character.exp).toBe(80);
    expect(done.leveledUp).toEqual([]);
    // После сдачи квестовый предмет снова не выпадает; повтор невозможен.
    expect(worldCanDropRewardItem(done.state, 'q_serum')).toBe(false);
    const again = worldCompleteQuest(done.state, 'qst_serum');
    expect(again.ok).toBe(false);
    expect(again.error).toContain('уже получена');
    expect(again.state).toBe(done.state);
  });

  it('О3: из двух ампул списывается одна; надетый предмет задания не считается и не списывается', () => {
    let state = atLevel(base(), 4);
    state = {
      ...state,
      inventory: [...state.inventory, item('q_serum', 'serum_a'), item('q_serum', 'serum_b')],
      equipment: { ...state.equipment, waist: item('q_serum', 'serum_equipped') },
    };
    expect(worldQuestProgress(state, 'qst_serum')).toBe(0); // задание не взято
    const accepted = accept(state, 'qst_serum');
    // Прогресс — только по сумке: 2 ампулы, count = 1.
    expect(worldGetQuestState(accepted, 'qst_serum')).toMatchObject({ status: 'completed', progress: 1 });
    expect(worldQuestProgress(accepted, 'qst_serum')).toBe(1);
    const done = worldCompleteQuest(accepted, 'qst_serum');
    expect(done.ok).toBe(true);
    expect(countId(done.state, 'q_serum')).toBe(1); // одна ампула осталась в сумке
    expect(done.state.equipment.waist).toMatchObject({ id: 'q_serum', uid: 'serum_equipped' });
    expect(countId(done.state, 'h_dust_helmet')).toBe(1);
  });

  it('canDrop: обычные предметы всегда; квестовые — только под активную fetch-цель и пока не набрано count', () => {
    let state = atLevel(base(), 3);
    expect(worldCanDropRewardItem(state, 'p_small_stim')).toBe(true);
    expect(worldCanDropRewardItem(state, 'w_rusty_pistol')).toBe(true);
    expect(worldCanDropRewardItem(state, 'gear_sun_weapon')).toBe(true);
    expect(worldCanDropRewardItem(state, 'q_serum')).toBe(false);
    expect(worldCanDropRewardItem(state, 'q_drone_chip')).toBe(false);
    expect(worldCanDropRewardItem(state, 'no_such_item')).toBe(false);
    // Активное О3: 0 из 1 — ампула может выпасть; чужой квестовый предмет — нет.
    state = accept(state, 'qst_serum');
    expect(worldCanDropRewardItem(state, 'q_serum')).toBe(true);
    expect(worldCanDropRewardItem(state, 'q_drone_chip')).toBe(false);
    // 1 из 1 — добыча больше не нужна.
    state = addItems(state, [{ id: 'q_serum', uid: 'drop_serum' }]);
    expect(worldCanDropRewardItem(state, 'q_serum')).toBe(false);
    // Ампулу убрали — снова можно.
    state = { ...state, inventory: state.inventory.filter((i) => i.id !== 'q_serum') };
    expect(worldCanDropRewardItem(state, 'q_serum')).toBe(true);
    // Сданное задание (rewarded) добычу не разрешает.
    const rewarded = {
      ...state,
      quests: state.quests.map((q) => ({ ...q, status: 'rewarded' as const })),
    };
    expect(worldCanDropRewardItem(rewarded, 'q_serum')).toBe(false);

    // С5/С6/другие задания не делают q_drone_chip добываемым даже при активном fetch-задании.
    const otherFetchLike = accept(atLevel(base(), 3), 'qst_raiders');
    expect(worldCanDropRewardItem(otherFetchLike, 'q_drone_chip')).toBe(false);
  });

  it('О3: награды — основной шлем всегда; альтернативы при наличии шлема (в т.ч. стартового «Дозора»); чужие варианты отклоняются', () => {
    let state = atLevel(base(), 3);
    state = addItems(state, [{ id: 'q_serum', uid: 'serum_opt' }]);
    state = accept(state, 'qst_serum');
    // task-30: стартовый «Дозор» уже включает шлем, поэтому альтернативы доступны сразу.
    expect(state.equipment.head?.id).toBe('h_dust_helmet');
    expect(worldQuestRewardOptions(state, 'qst_serum')).toHaveLength(4);
    // Без шлема (снимаем стартовый) — только основной вариант.
    const bare: GameState = { ...state, equipment: { ...state.equipment } };
    delete bare.equipment.head;
    expect(worldQuestRewardOptions(bare, 'qst_serum')).toEqual([
      { itemId: 'h_dust_helmet', name: 'Пылевой шлем', count: 1, isMain: true },
    ]);
    // О1 — только стимулятор; без предметной награды — пусто; чужое задание — пусто.
    expect(worldQuestRewardOptions(state, 'qst_raiders')).toEqual([
      { itemId: 'p_small_stim', name: 'Малый стимулятор', count: 1, isMain: true },
    ]);
    expect(worldQuestRewardOptions(state, 'qst_stretcher')).toEqual([]);
    expect(worldQuestRewardOptions(state, 'unknown')).toEqual([]);
    // Альтернатива недоступна без шлема: отказ, ничего не списано и не начислено.
    const denied = worldCompleteQuest(bare, 'qst_serum', 's_scrap_shield');
    expect(denied.ok).toBe(false);
    expect(denied.error).toContain('недоступен');
    expect(worldGetQuestState(denied.state, 'qst_serum')?.status).toBe('completed');
    expect(countId(denied.state, 'q_serum')).toBe(1);
    expect(countId(denied.state, 's_scrap_shield')).toBe(0);
    expect(denied.state.character.exp).toBe(0);
    expect(denied.state.gold).toBe(bare.gold);
    // Шлем в сумке — открываются три альтернативы.
    const withHelmet = addItems(state, [{ id: 'h_dust_helmet', uid: 'helmet_bag' }]);
    const options = worldQuestRewardOptions(withHelmet, 'qst_serum');
    expect(options).toEqual([
      { itemId: 'h_dust_helmet', name: 'Пылевой шлем', count: 1, isMain: true },
      { itemId: 's_scrap_shield', name: 'Самодельный бронещит', count: 1, isMain: false, hint: 'в пустой слот «Щит»' },
      { itemId: 'b_scrap_belt', name: 'Бронепояс', count: 1, isMain: false, hint: 'в пустой слот «Живот»' },
      { itemId: 'p_field_medkit', name: 'Армейская аптечка', count: 1, isMain: false, hint: 'расходник' },
    ]);
    // Надетый шлем тоже считается имеющимся.
    const equipped = { ...state, equipment: { ...state.equipment, head: item('h_dust_helmet', 'helmet_head') } };
    expect(worldQuestRewardOptions(equipped, 'qst_serum')).toHaveLength(4);
    // Несуществующий/чужой вариант отклоняется, ампула и шлем целы.
    const bad = worldCompleteQuest(withHelmet, 'qst_serum', 'w_assault_rifle');
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain('недоступен');
    expect(countId(bad.state, 'q_serum')).toBe(1);
    expect(countId(bad.state, 'w_assault_rifle')).toBe(0);

    // Выбор щита: шлем остаётся, ампула уходит, щит добавлен.
    const shieldRes = worldCompleteQuest(withHelmet, 'qst_serum', 's_scrap_shield');
    expect(shieldRes.ok).toBe(true);
    expect(countId(shieldRes.state, 's_scrap_shield')).toBe(1);
    expect(countId(shieldRes.state, 'h_dust_helmet')).toBe(1);
    expect(countId(shieldRes.state, 'q_serum')).toBe(0);
    expect(shieldRes.state.gold).toBe(withHelmet.gold + 35);
    expect(worldGetQuestState(shieldRes.state, 'qst_serum')?.status).toBe('rewarded');

    // Аптечка.
    const medkitRes = worldCompleteQuest(withHelmet, 'qst_serum', 'p_field_medkit');
    expect(medkitRes.ok).toBe(true);
    expect(countId(medkitRes.state, 'p_field_medkit')).toBe(1);
    expect(countId(medkitRes.state, 'h_dust_helmet')).toBe(1);
    // Пояс.
    const beltRes = worldCompleteQuest(withHelmet, 'qst_serum', 'b_scrap_belt');
    expect(beltRes.ok).toBe(true);
    expect(countId(beltRes.state, 'b_scrap_belt')).toBe(1);
    // Явный выбор основного предмета — ещё один шлем, без альтернатив.
    const mainRes = worldCompleteQuest(withHelmet, 'qst_serum', 'h_dust_helmet');
    expect(mainRes.ok).toBe(true);
    expect(countId(mainRes.state, 'h_dust_helmet')).toBe(2);
    expect(countId(mainRes.state, 's_scrap_shield')).toBe(0);
    expect(countId(mainRes.state, 'q_serum')).toBe(0);
    // Без rewardChoice — тоже основной.
    const defaultRes = worldCompleteQuest(withHelmet, 'qst_serum');
    expect(defaultRes.ok).toBe(true);
    expect(countId(defaultRes.state, 'h_dust_helmet')).toBe(2);
    expect(countId(defaultRes.state, 's_scrap_shield')).toBe(0);
  });

  it('О3 при сумке 24/24 сдаётся: ампула освобождает слот, награда не теряется', () => {
    let state = atLevel(base(), 3);
    state = fillBag(state, capacity - 1);
    state = addItems(state, [{ id: 'q_serum', uid: 'serum_full' }]);
    expect(state.inventory).toHaveLength(capacity);
    state = accept(state, 'qst_serum');
    const res = worldCompleteQuest(state, 'qst_serum');
    expect(res.ok).toBe(true);
    expect(res.state.inventory).toHaveLength(capacity);
    expect(countId(res.state, 'q_serum')).toBe(0);
    expect(countId(res.state, 'h_dust_helmet')).toBe(1);
    expect(worldGetQuestState(res.state, 'qst_serum')?.status).toBe('rewarded');
    // Все прежние предметы, кроме списанной ампулы, на месте.
    expect(res.state.inventory.filter((i) => i.id !== 'h_dust_helmet').map((i) => i.uid))
      .toEqual(state.inventory.filter((i) => i.id !== 'q_serum').map((i) => i.uid));
  });
});

// ---------- Полная сумка ----------

describe('#21 · полная сумка при сдаче', () => {
  it('О1 при 24/24 не сдаётся и ничего не списывает; О2 без предметной награды сдаётся; после освобождения слота О1 сдаётся', () => {
    let state = atLevel(base(), 1);
    state = accept(state, 'qst_raiders');
    state = accept(state, 'qst_stretcher');
    for (let i = 0; i < 3; i += 1) state = worldOnEnemyKilled(state, 'en_raider');
    state = worldInspectObject(at(state, 'loc_dump'), 'obj_stretcher').state;
    state = at(state, 'loc_shelter12');
    state = fillBag(state, capacity);
    expect(state.inventory).toHaveLength(capacity);
    const snapshot = structuredClone(state);

    // О1: награда — стимулятор, свободного слота нет. Отказ, прогресс и ресурсы целы.
    const denied = worldCompleteQuest(state, 'qst_raiders');
    expect(denied.ok).toBe(false);
    expect(denied.error).toContain('Сумка полна');
    expect(denied.state).toEqual(snapshot);
    expect(worldGetQuestState(denied.state, 'qst_raiders')).toMatchObject({ status: 'completed', progress: 3 });
    expect(countId(denied.state, 'p_small_stim')).toBe(1);
    expect(denied.state.character.exp).toBe(0);
    expect(denied.state.gold).toBe(state.gold);
    expect(worldGetQuestState(denied.state, 'qst_stretcher')?.status).toBe('completed');

    // О2: предметной награды нет — полная сумка не мешает.
    const o2 = worldCompleteQuest(state, 'qst_stretcher');
    expect(o2.ok).toBe(true);
    expect(worldGetQuestState(o2.state, 'qst_stretcher')?.status).toBe('rewarded');
    expect(o2.state.inventory).toHaveLength(capacity);
    expect(o2.state.gold).toBe(state.gold + 24);
    expect(o2.state.character.exp).toBe(90);
    expect(countId(o2.state, 'p_small_stim')).toBe(1);

    // Освободили слот — О1 сдаётся, награда выдана, прогресс не потерян.
    const freed = { ...o2.state, inventory: o2.state.inventory.slice(0, -1) };
    const retry = worldCompleteQuest(freed, 'qst_raiders');
    expect(retry.ok).toBe(true);
    expect(worldGetQuestState(retry.state, 'qst_raiders')?.status).toBe('rewarded');
    expect(retry.state.inventory).toHaveLength(capacity);
    expect(countId(retry.state, 'p_small_stim')).toBe(2);
    expect(retry.state.gold).toBe(freed.gold + 40);
    expect(retry.leveledUp).toEqual([2]);
    expect(retry.state.character).toMatchObject({ level: 2, exp: 30 }); // 90 + 120 − 180
    // Повторная сдача О1 невозможна.
    expect(worldCompleteQuest(retry.state, 'qst_raiders').ok).toBe(false);
  });
});

// ---------- refresh ----------

describe('#21 · worldRefreshQuestStatuses', () => {
  it('fetch пересчитывается в обе стороны, inspect по marks, kill/visit только вперёд, post не закрывается, rewarded не трогается', () => {
    let state = base();
    state = withQuests(state, [
      { id: 'qst_raiders', status: 'active', progress: 3 },
      { id: 'qst_visit_medic', status: 'active', progress: 1 },
      { id: 'qst_night_graze', status: 'active', progress: 2 },
      { id: 'qst_filters', status: 'active', progress: 0, marks: ['obj_ruins_vent', 'obj_ruins_vent'] },
      { id: 'qst_serum', status: 'active', progress: 0 },
      { id: 'qst_water_seal', status: 'active', progress: 0 },
      { id: 'qst_stretcher', status: 'rewarded', progress: 0, marks: [] },
    ]);
    const refreshed = worldRefreshQuestStatuses(state);
    expect(worldGetQuestState(refreshed, 'qst_raiders')).toMatchObject({ status: 'completed', progress: 3 });
    expect(worldGetQuestState(refreshed, 'qst_visit_medic')).toMatchObject({ status: 'completed', progress: 1 });
    expect(worldGetQuestState(refreshed, 'qst_night_graze')).toMatchObject({ status: 'active', progress: 2 });
    // Дубли marks не считаются: прогресс по уникальным (1 из 2), статус ещё active.
    expect(worldGetQuestState(refreshed, 'qst_filters')).toMatchObject({
      status: 'active', progress: 1, marks: ['obj_ruins_vent', 'obj_ruins_vent'],
    });
    expect(worldGetQuestState(refreshed, 'qst_serum')).toMatchObject({ status: 'active', progress: 0 });
    expect(worldGetQuestState(refreshed, 'qst_water_seal')).toMatchObject({ status: 'active', progress: 0 });
    expect(worldGetQuestState(refreshed, 'qst_stretcher')).toMatchObject({ status: 'rewarded', progress: 0 });
    // Повтор без изменений возвращает тот же объект состояния.
    expect(worldRefreshQuestStatuses(refreshed)).toBe(refreshed);

    // fetch: ампула появилась → completed; убрали → снова active.
    const withSerum = addItems(refreshed, [{ id: 'q_serum', uid: 'refresh_serum' }]);
    const withSerumDone = worldRefreshQuestStatuses(withSerum);
    expect(worldGetQuestState(withSerumDone, 'qst_serum')).toMatchObject({ status: 'completed', progress: 1 });
    const withoutSerum = { ...withSerumDone, inventory: withSerumDone.inventory.filter((i) => i.id !== 'q_serum') };
    const back = worldRefreshQuestStatuses(withoutSerum);
    expect(worldGetQuestState(back, 'qst_serum')).toMatchObject({ status: 'active', progress: 0 });

    // inspect: второй уникальный mark завершает задание.
    const filtersDone = {
      ...back,
      quests: back.quests.map((q) =>
        q.id === 'qst_filters'
          ? { ...q, marks: ['obj_ruins_vent', 'obj_ruins_basement'] }
          : q,
      ),
    };
    const secondRefresh = worldRefreshQuestStatuses(filtersDone);
    expect(worldGetQuestState(secondRefresh, 'qst_filters')).toMatchObject({ status: 'completed', progress: 2 });
    // completed у inspect/kill/visit назад в active не откатывается.
    expect(worldGetQuestState(secondRefresh, 'qst_raiders')?.status).toBe('completed');
    expect(worldGetQuestState(secondRefresh, 'qst_visit_medic')?.status).toBe('completed');

    // rewarded fetch не трогаем, даже если ампулы в сумке нет.
    const rewardedFetch = withQuests(back, [{ id: 'qst_serum', status: 'rewarded', progress: 1 }]);
    expect(worldRefreshQuestStatuses(rewardedFetch)).toBe(rewardedFetch);

    // post с полной историей посещений не автозавершается.
    const postReady = withVisited(back, ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest']);
    const postRefresh = worldRefreshQuestStatuses(postReady);
    expect(postRefresh).toBe(postReady);
    expect(worldGetQuestState(postRefresh, 'qst_water_seal')).toMatchObject({ status: 'active', progress: 0 });
  });
});

// ---------- Посты: О6 и С6 ----------

describe('#21 · посты О6/С6', () => {
  it('О6: лист не даёт допуск; готовность поста — по истории посещений с начала мира; сдача в лесу одной операцией', () => {
    let state = atLevel(base(), 10);
    // Свалка, Руины и лес уже посещены ДО принятия — история с начала мира учитывается.
    state = withVisited(state, ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest']);
    const accepted = accept(state, 'qst_water_seal'); // Мирон в Убежище
    expect(worldGetQuestState(accepted, 'qst_water_seal')).toMatchObject({ status: 'active', progress: 0, marks: [] });
    // Лист/накладная — условные: ни предмета, ни допуска.
    expect(accepted.world!.permits).toEqual([]);
    expect(worldGetQuestState(accepted, 'qst_water_seal')?.status).toBe('active');
    // В Убежище поста нет.
    expect(worldPostActions(accepted, 'loc_shelter12')).toEqual([]);
    // На посту в лесу — действие готово сразу: все узлы уже в истории.
    const actions = worldPostActions(accepted, 'loc_dead_forest');
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      questId: 'qst_water_seal', code: 'О6', label: 'Предъявить водяную печать', ready: true,
    });
    expect(actions[0].reason).toBeUndefined();

    // Герой у Мирона в Убежище: ни пост, ни сдача у гейвера не проходят.
    const atShelter = worldUsePost(accepted, 'qst_water_seal');
    expect(atShelter.ok).toBe(false);
    expect(atShelter.error).toMatch(/Мёртвый лес/);
    expect(atShelter.state).toBe(accepted);
    expect(worldGetQuestState(atShelter.state, 'qst_water_seal')?.status).toBe('active');
    const viaCompleteAtGiver = worldCompleteQuest(accepted, 'qst_water_seal');
    expect(viaCompleteAtGiver.ok).toBe(false);
    expect(viaCompleteAtGiver.state.world!.permits).toEqual([]);
    expect(viaCompleteAtGiver.state.gold).toBe(accepted.gold);

    // Сдача в лесу: опыт, крышки, допуск и статус — одной операцией.
    const atForest = at(accepted, 'loc_dead_forest');
    const done = worldUsePost(atForest, 'qst_water_seal');
    expect(done.ok).toBe(true);
    expect(done.permitGranted).toBe('salt');
    expect(done.state.world!.permits).toEqual(['salt']);
    expect(worldGetQuestState(done.state, 'qst_water_seal')?.status).toBe('rewarded');
    expect(done.state.gold).toBe(atForest.gold + 90);
    expect(done.state.character.exp).toBe(270);
    expect(done.leveledUp).toEqual([]);
    expect(done.state.inventory).toHaveLength(atForest.inventory.length);
    // Пост больше не активен; повтор невозможен, второй выплаты и второго допуска нет.
    expect(worldPostActions(done.state, 'loc_dead_forest')).toEqual([]);
    const again = worldUsePost(done.state, 'qst_water_seal');
    expect(again.ok).toBe(false);
    expect(again.error).toContain('уже получена');
    expect(again.state).toBe(done.state);
    expect(worldCompleteQuest(done.state, 'qst_water_seal').ok).toBe(false);
    expect(done.state.world!.permits).toEqual(['salt']);
    expect(done.state.gold).toBe(atForest.gold + 90);
  });

  it('О6: без всех посещений пост не готов и не сдаётся; текущая локация без истории не считается', () => {
    let state = atLevel(base(), 10);
    state = accept(state, 'qst_water_seal');
    // Герой физически в лесу, но в истории прибытий леса нет — пост не готов.
    const physicallyAtForest = at(
      withVisited(state, ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins']),
      'loc_dead_forest',
    );
    const actions = worldPostActions(physicallyAtForest, 'loc_dead_forest');
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ ready: false });
    expect(actions[0].reason).toMatch(/Мёртвый лес/);
    expect(actions[0].reason).not.toMatch(/Свалка|Руины/);
    const denied = worldUsePost(physicallyAtForest, 'qst_water_seal');
    expect(denied.ok).toBe(false);
    expect(denied.error).toMatch(/Мёртвый лес/);
    expect(denied.state).toBe(physicallyAtForest); // ни опыта, ни допуска, ни смены статуса
    expect(denied.state.world!.permits).toEqual([]);
    expect(denied.state.character.exp).toBe(0);
    expect(denied.state.gold).toBe(physicallyAtForest.gold);
    expect(worldGetQuestState(denied.state, 'qst_water_seal')?.status).toBe('active');

    // Не хватает только Руин.
    const withoutRuins = at(withVisited(state, ['loc_shelter12', 'loc_dump', 'loc_dead_forest']), 'loc_dead_forest');
    const partial = worldPostActions(withoutRuins, 'loc_dead_forest');
    expect(partial[0]).toMatchObject({ ready: false });
    expect(partial[0].reason).toMatch(/Руины Старого города/);
    expect(partial[0].reason).not.toMatch(/Свалка/);
    expect(worldUsePost(withoutRuins, 'qst_water_seal').ok).toBe(false);

    // Все узлы в истории — готово и сдаётся.
    const ready = at(
      withVisited(state, ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest']),
      'loc_dead_forest',
    );
    expect(worldPostActions(ready, 'loc_dead_forest')[0]).toMatchObject({ ready: true });
    const done = worldUsePost(ready, 'qst_water_seal');
    expect(done.ok).toBe(true);
    expect(done.permitGranted).toBe('salt');
    expect(done.state.world!.permits).toEqual(['salt']);
  });

  it('worldPostActions: только активные post-задания нужного поста; причина неготовности; по умолчанию — текущая локация', () => {
    let state = atLevel(base(), 10);
    // До принятия — пусто.
    expect(worldPostActions(state, 'loc_dead_forest')).toEqual([]);
    state = accept(state, 'qst_water_seal');
    // В истории только Убежище — не готово, причина перечисляет все недостающие узлы.
    const notReady = worldPostActions(at(state, 'loc_dead_forest'), 'loc_dead_forest');
    expect(notReady).toHaveLength(1);
    expect(notReady[0]).toMatchObject({
      questId: 'qst_water_seal', code: 'О6', label: 'Предъявить водяную печать', ready: false,
    });
    expect(notReady[0].reason).toContain('Свалка');
    expect(notReady[0].reason).toContain('Руины Старого города');
    expect(notReady[0].reason).toContain('Мёртвый лес');
    // В Убежище и в чужих локациях поста О6 нет; по умолчанию берётся state.locationId.
    expect(worldPostActions(state, 'loc_shelter12')).toEqual([]);
    expect(worldPostActions(state, 'loc_salt')).toEqual([]);
    expect(worldPostActions(at(state, 'loc_shelter12'))).toEqual([]);
    // Все посещены — по умолчанию (герой в лесу) действие готово, reason отсутствует.
    const readyState = at(
      withVisited(state, ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest']),
      'loc_dead_forest',
    );
    const readyActions = worldPostActions(readyState);
    expect(readyActions).toHaveLength(1);
    expect(readyActions[0]).toMatchObject({ ready: true });
    expect(readyActions[0].reason).toBeUndefined();
    // После сдачи — пусто.
    const done = worldUsePost(readyState, 'qst_water_seal');
    expect(done.ok).toBe(true);
    expect(worldPostActions(done.state)).toEqual([]);
  });

  it('С6: накладная у Рады в Соли; пост в Стеклянной пустоши; допуск kuznya и награда одной операцией', () => {
    let state = atLevel(at(base(), 'loc_salt'), 20);
    state = withVisited(state, ['loc_shelter12', 'loc_salt_tract', 'loc_salt', 'loc_chem_floodplain', 'loc_glass_waste']);
    state = accept(state, 'qst_cargo'); // Рада в Соли
    expect(state.world!.permits).toEqual([]);
    // Накладная сама по себе прохода не даёт; у Рады в Соли пост не сдать.
    expect(worldGetQuestState(state, 'qst_cargo')).toMatchObject({ status: 'active', progress: 0 });
    const atSalt = worldCompleteQuest(state, 'qst_cargo');
    expect(atSalt.ok).toBe(false);
    expect(atSalt.error).toMatch(/Стеклянная пустошь/);
    expect(atSalt.state).toBe(state);
    expect(worldPostActions(state, 'loc_salt')).toEqual([]);
    expect(worldPostActions(state, 'loc_glass_waste')).toEqual([
      { questId: 'qst_cargo', code: 'С6', label: 'Сверить груз', ready: true },
    ]);
    // В пустоши worldCompleteQuest делегирует посту.
    const atGlass = at(state, 'loc_glass_waste');
    const done = worldCompleteQuest(atGlass, 'qst_cargo');
    expect(done.ok).toBe(true);
    expect(done.permitGranted).toBe('kuznya');
    expect(done.state.world!.permits).toEqual(['kuznya']);
    expect(worldGetQuestState(done.state, 'qst_cargo')?.status).toBe('rewarded');
    expect(done.state.gold).toBe(atGlass.gold + 150);
    expect(done.state.character.exp).toBe(420);
    expect(done.leveledUp).toEqual([]);
    // Повтор невозможен; статус и допуски не дублируются.
    expect(worldCompleteQuest(done.state, 'qst_cargo').ok).toBe(false);
    expect(worldUsePost(done.state, 'qst_cargo').ok).toBe(false);
    expect(done.state.world!.permits).toEqual(['kuznya']);
    expect(done.state.gold).toBe(atGlass.gold + 150);
  });

  it('О6/С6: уже имеющийся допуск не дублируется, но задание сдаётся и платит один раз', () => {
    // О6, допуск Соли уже есть (например, после переноса).
    let o6 = atLevel(base(), 10);
    o6 = withPermits(o6, ['salt']);
    o6 = withVisited(o6, ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest']);
    o6 = accept(o6, 'qst_water_seal');
    const forest = at(o6, 'loc_dead_forest');
    const o6done = worldUsePost(forest, 'qst_water_seal');
    expect(o6done.ok).toBe(true);
    expect(o6done.permitGranted).toBeUndefined(); // нового допуска не добавлено
    expect(o6done.state.world!.permits).toEqual(['salt']);
    expect(worldGetQuestState(o6done.state, 'qst_water_seal')?.status).toBe('rewarded');
    expect(o6done.state.gold).toBe(forest.gold + 90);
    expect(o6done.state.character.exp).toBe(270);

    // С6, оба допуска уже есть.
    let c6 = atLevel(at(base(), 'loc_salt'), 20);
    c6 = withPermits(c6, ['salt', 'kuznya']);
    c6 = withVisited(c6, ['loc_shelter12', 'loc_salt_tract', 'loc_chem_floodplain', 'loc_glass_waste']);
    c6 = accept(c6, 'qst_cargo');
    const glass = at(c6, 'loc_glass_waste');
    const c6done = worldUsePost(glass, 'qst_cargo');
    expect(c6done.ok).toBe(true);
    expect(c6done.permitGranted).toBeUndefined();
    expect(c6done.state.world!.permits).toEqual(['salt', 'kuznya']);
    expect(worldGetQuestState(c6done.state, 'qst_cargo')?.status).toBe('rewarded');
    expect(c6done.state.gold).toBe(glass.gold + 150);
    expect(c6done.state.character.exp).toBe(420);
  });

  it('worldUsePost: неизвестное, невзятое и не-post задание — отказ без изменений', () => {
    const state = atLevel(base(), 10);
    for (const questId of ['unknown', 'qst_raiders', 'qst_water_seal']) {
      const res = worldUsePost(state, questId);
      expect(res.ok, questId).toBe(false);
      expect(res.state).toBe(state);
    }
    expect(worldGetQuestState(state, 'qst_water_seal')).toBeUndefined();
    expect(state.world!.permits).toEqual([]);
  });
});

// ---------- Опыт, цели-подсказки и реплика К5 ----------

describe('#21 · опыт, подсказки и диалоги', () => {
  it('сдача начисляет опыт по шкале v4 и возвращает leveledUp; на 30-м опыт не копится', () => {
    // 170 + 120 = 290: по v4 порог 1-го уровня 180, поэтому 2-й уровень и остаток 110
    // (по старой шкале порог был бы 100 и получился бы другой результат).
    let state = atLevel(base(), 1, 170);
    state = accept(state, 'qst_raiders');
    for (let i = 0; i < 3; i += 1) state = worldOnEnemyKilled(state, 'en_raider');
    const res = worldCompleteQuest(state, 'qst_raiders');
    expect(res.ok).toBe(true);
    expect(res.leveledUp).toEqual([2]);
    expect(res.state.character).toMatchObject({ level: 2, exp: 110, freePoints: 5 });
    expect(res.state.gold).toBe(state.gold + 40);

    // Максимум: порог 29-го — 2960; 2900 + 120 → 30-й уровень, остаток и опыт обнуляются.
    let maxed = atLevel(base(), 29, 2900);
    maxed = accept(maxed, 'qst_raiders');
    for (let i = 0; i < 3; i += 1) maxed = worldOnEnemyKilled(maxed, 'en_raider');
    const top = worldCompleteQuest(maxed, 'qst_raiders');
    expect(top.ok).toBe(true);
    expect(top.leveledUp).toEqual([30]);
    expect(top.state.character).toMatchObject({ level: 30, exp: 0 });
  });

  it('worldQuestTargetLocations: kill по локации, kill без ограничения + пулы подземелий, fetch по дропу, visit/inspect/post', () => {
    const state = base();
    expect(worldQuestTargetLocations(state, 'unknown')).toEqual([]);
    // О1: рейдеры в таблицах встреч; плюс Кузня — вход в Завод, где рейдер есть в пуле подземелья.
    expect(WORLD21_DUNGEONS.find((d) => d.id === 'dungeon_factory')?.enemyPool).toContain('en_raider');
    expect(worldQuestTargetLocations(state, 'qst_raiders')).toEqual([
      'loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest',
      'loc_slag_hills', 'loc_rust_field', 'loc_kuznya',
    ]);
    // Kill с ограничением — ровно одна локация.
    expect(worldQuestTargetLocations(state, 'qst_false_signal')).toEqual(['loc_salt_tract']);
    expect(worldQuestTargetLocations(state, 'qst_night_graze')).toEqual(['loc_chem_floodplain']);
    expect(worldQuestTargetLocations(state, 'qst_blind_spot')).toEqual(['loc_rust_field']);
    // Fetch: только виды с нужным дропом (сыворотка — Дрон-страж) и узлы, где они встречаются.
    expect(WORLD21_ENEMIES.filter((e) => e.rewards.itemId === 'q_serum').map((e) => e.id)).toEqual(['en_drone_guard']);
    expect(worldQuestTargetLocations(state, 'qst_serum')).toEqual([
      'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest', 'loc_salt_tract', 'loc_salt', 'loc_chem_floodplain',
    ]);
    // Visit — локация целевого NPC; inspect — локации объектов; post — действие и обязательные визиты.
    expect(worldQuestTargetLocations(state, 'qst_visit_medic')).toEqual(['loc_dead_forest']);
    expect(worldQuestTargetLocations(state, 'qst_stretcher')).toEqual(['loc_dump']);
    expect(worldQuestTargetLocations(state, 'qst_filters')).toEqual(['loc_old_city_ruins']);
    expect(worldQuestTargetLocations(state, 'qst_water_seal')).toEqual([
      'loc_dead_forest', 'loc_dump', 'loc_old_city_ruins',
    ]);
    expect(worldQuestTargetLocations(state, 'qst_cargo')).toEqual([
      'loc_glass_waste', 'loc_salt_tract', 'loc_chem_floodplain',
    ]);
    // Для всех 17: непусто, без повторов, только существующие узлы.
    for (const quest of WORLD21_QUESTS) {
      const ids = worldQuestTargetLocations(state, quest.id);
      expect(ids.length, quest.id).toBeGreaterThan(0);
      expect(new Set(ids).size, quest.id).toBe(ids.length);
      for (const id of ids) expect(WORLD21_LOCATION_BY_ID[id], `${quest.id}: ${id}`).toBeTruthy();
    }
  });

  it('К5: базовая реплика; после сданного «Отражения» добавляется реплика Клима о маяке; данные не меняются и К5 не блокируется', () => {
    const state = atLevel(at(base(), 'loc_kuznya'), 28);
    const k5 = WORLD21_QUEST_BY_ID['qst_helios_frequency'];
    const baseDialogue = [...k5.dialogue];
    expect(worldQuestDialogue(state, 'qst_helios_frequency')).toEqual(baseDialogue);
    expect(worldQuestDialogue(state, 'qst_raiders')).toEqual(WORLD21_QUEST_BY_ID['qst_raiders'].dialogue);
    expect(worldQuestDialogue(state, 'unknown')).toEqual([]);
    // К5 доступно и без «Отражения».
    expect(worldQuestAvailable(state, 'qst_helios_frequency')).toBe(true);

    // «Отражение» (С5) сдано — появляется дополнительная реплика Клима про маяк.
    const withReflection: GameState = {
      ...state,
      quests: [{
        id: 'qst_reflection', status: 'rewarded', progress: 2,
        marks: ['obj_glass_beacon', 'obj_glass_signal'],
      }],
    };
    const dialogue = worldQuestDialogue(withReflection, 'qst_helios_frequency');
    expect(dialogue).toHaveLength(baseDialogue.length + 1);
    expect(dialogue.slice(0, baseDialogue.length)).toEqual(baseDialogue);
    const last = dialogue.at(-1)!;
    expect(last).toMatch(/Клим/);
    expect(last).toMatch(/Маяк/i);
    expect(last).toMatch(/слышал/i);
    expect(k5.dialogue).toEqual(baseDialogue); // данные не изменены
    // К5 не блокируется сданным «Отражением» и принимается как обычно.
    expect(worldQuestAvailable(withReflection, 'qst_helios_frequency')).toBe(true);
    const accepted = worldAcceptQuest(withReflection, 'qst_helios_frequency');
    expect(accepted.ok).toBe(true);
    expect(worldGetQuestState(accepted.state, 'qst_helios_frequency')?.status).toBe('active');

    // «Отражение» ещё не сдано (active) — реплика базовая.
    const activeReflection: GameState = {
      ...state,
      quests: [{ id: 'qst_reflection', status: 'active', progress: 0, marks: [] }],
    };
    expect(worldQuestDialogue(activeReflection, 'qst_helios_frequency')).toEqual(baseDialogue);
  });
});
