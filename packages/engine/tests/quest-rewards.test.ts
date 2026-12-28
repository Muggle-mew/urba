import { describe, expect, it } from 'vitest';
import { BALANCE, getItemDef } from '@urba/shared';
import type { GameState, InventoryItem } from '@urba/shared';
import {
  acceptQuest,
  addItemById,
  completeQuest,
  createInitialState,
  getQuestState,
  onEnemyKilled,
  ownsItem,
  questProgress,
  questRewardOptions,
  refreshQuestStatuses,
} from '@urba/engine';

function base(): GameState {
  return createInitialState('ark', 'Проверка', 0);
}

function withQuest(state: GameState, questId: string): GameState {
  const res = acceptQuest(state, questId);
  expect(res.ok).toBe(true);
  return res.state;
}

function addSerum(state: GameState): GameState {
  const next: GameState = { ...state, inventory: [...state.inventory] };
  expect(addItemById(next, getItemDef('q_serum')!, 'serum_test')).toBe(true);
  return next;
}

function addHelmetToBag(state: GameState): GameState {
  const next: GameState = { ...state, inventory: [...state.inventory] };
  expect(addItemById(next, getItemDef('h_dust_helmet')!, 'helmet_bag')).toBe(true);
  return next;
}

function equipHelmet(state: GameState): GameState {
  const def = getItemDef('h_dust_helmet')!;
  return { ...state, equipment: { ...state.equipment, head: { ...def, uid: 'helmet_equipped' } } };
}

function countId(state: GameState, itemId: string): number {
  return state.inventory.filter((i) => i.id === itemId).length;
}

describe('URBA-05: выбор награды у Мирона, если Пылевой шлем уже есть', () => {
  it('нормальный: без шлема доступна только основная награда', () => {
    const state = withQuest(withQuest(addSerum(base()), 'qst_serum'), 'qst_raiders');
    const options = questRewardOptions(state, 'qst_serum');
    expect(options.map((o) => o.itemId)).toEqual(['h_dust_helmet']);
    expect(options[0].isMain).toBe(true);
  });

  it('нормальный: со шлемом в сумке появляются альтернативы (щит, пояс, аптечка)', () => {
    const state = addHelmetToBag(withQuest(addSerum(base()), 'qst_serum'));
    const options = questRewardOptions(state, 'qst_serum');
    expect(options.map((o) => o.itemId)).toEqual([
      'h_dust_helmet',
      's_scrap_shield',
      'b_scrap_belt',
      'p_field_medkit',
    ]);
    expect(options.slice(1).every((o) => !o.isMain && Boolean(o.hint))).toBe(true);
  });

  it('граничный: надетый шлем тоже считается имеющимся — альтернативы доступны', () => {
    const state = equipHelmet(withQuest(addSerum(base()), 'qst_serum'));
    expect(ownsItem(state, 'h_dust_helmet')).toBe(true);
    expect(questRewardOptions(state, 'qst_serum').length).toBe(4);
  });

  it('ошибка: без шлема выбрать альтернативу нельзя — задание не сдаётся и предмет не теряется', () => {
    const state = withQuest(addSerum(base()), 'qst_serum');
    const res = completeQuest(state, 'qst_serum', 's_scrap_shield');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('недоступен');
    expect(getQuestState(res.state, 'qst_serum')?.status).toBe('completed');
    expect(countId(res.state, 'q_serum')).toBe(1);
    expect(countId(res.state, 's_scrap_shield')).toBe(0);
  });

  it('нормальный: со шлемом выбираем щит — шлем остаётся, ампула забирается, награда одна', () => {
    const state = addHelmetToBag(withQuest(addSerum(base()), 'qst_serum'));
    const beforeGold = state.gold;
    const res = completeQuest(state, 'qst_serum', 's_scrap_shield');
    expect(res.ok).toBe(true);
    expect(getQuestState(res.state, 'qst_serum')?.status).toBe('rewarded');
    expect(countId(res.state, 'q_serum')).toBe(0);
    expect(countId(res.state, 's_scrap_shield')).toBe(1);
    expect(countId(res.state, 'h_dust_helmet')).toBe(1); // второй шлем не выдан
    expect(res.state.gold).toBe(beforeGold + 35);
    expect(res.state.character.exp).toBe(80);
    // Повторная сдача невозможна.
    const again = completeQuest(res.state, 'qst_serum', 's_scrap_shield');
    expect(again.ok).toBe(false);
    expect(again.error).toContain('уже получена');
    expect(countId(again.state, 's_scrap_shield')).toBe(1);
  });

  it('нормальный: со шлемом можно взять расходник (полевая аптечка)', () => {
    const state = addHelmetToBag(withQuest(addSerum(base()), 'qst_serum'));
    const res = completeQuest(state, 'qst_serum', 'p_field_medkit');
    expect(res.ok).toBe(true);
    expect(countId(res.state, 'p_field_medkit')).toBe(1);
    expect(countId(res.state, 's_scrap_shield')).toBe(0);
  });

  it('нормальный: со шлемом можно сознательно взять ещё один шлем (основная награда)', () => {
    const state = addHelmetToBag(withQuest(addSerum(base()), 'qst_serum'));
    const res = completeQuest(state, 'qst_serum');
    expect(res.ok).toBe(true);
    expect(countId(res.state, 'h_dust_helmet')).toBe(2);
    expect(countId(res.state, 's_scrap_shield')).toBe(0);
  });

  it('граничный: надетый шлем не дублируется при выборе альтернативы', () => {
    const state = equipHelmet(withQuest(addSerum(base()), 'qst_serum'));
    const res = completeQuest(state, 'qst_serum', 'b_scrap_belt');
    expect(res.ok).toBe(true);
    expect(res.state.equipment.head?.id).toBe('h_dust_helmet');
    expect(countId(res.state, 'h_dust_helmet')).toBe(0);
    expect(countId(res.state, 'b_scrap_belt')).toBe(1);
  });

  it('граничный: чужие/несуществующие варианты награды отклоняются', () => {
    const state = addHelmetToBag(withQuest(addSerum(base()), 'qst_serum'));
    const res = completeQuest(state, 'qst_serum', 'w_assault_rifle');
    expect(res.ok).toBe(false);
    expect(countId(res.state, 'w_assault_rifle')).toBe(0);
    expect(countId(res.state, 'q_serum')).toBe(1);
  });

  it('нормальный: у задания на убийство без альтернатив доступна только основная награда; неизвестное задание — пусто', () => {
    expect(questRewardOptions(base(), 'qst_raiders').map((o) => o.itemId)).toEqual(['p_small_stim']);
    expect(questRewardOptions(base(), 'unknown_quest')).toEqual([]);
    expect(completeQuest(base(), 'unknown_quest').ok).toBe(false);
  });

  it('нормальный: данные альтернатив ссылаются на существующие предметы', () => {
    const state = addHelmetToBag(withQuest(addSerum(base()), 'qst_serum'));
    for (const opt of questRewardOptions(state, 'qst_serum')) {
      expect(getItemDef(opt.itemId)).toBeDefined();
    }
  });
});

describe('URBA-05 / регрессия: сдача с полной сумкой не теряет предмет и награду', () => {
  function bagOf(count: number): InventoryItem[] {
    // Наполнитель — «Антирад» (не совпадает с наградой p_small_stim, чтобы легко считать выдачу).
    const def = getItemDef('p_antirad')!;
    return Array.from({ length: count }, (_, i) => ({ ...def, uid: `bag_${i}` }));
  }

  it('граничный: задание-добыча при сумке 24/24 сдаётся — ампула освобождает слот под награду', () => {
    const state0 = withQuest(base(), 'qst_serum');
    const state1: GameState = { ...state0, inventory: bagOf(BALANCE.inventory.maxSlots - 1) };
    const state = addSerum(state1);
    expect(state.inventory.length).toBe(BALANCE.inventory.maxSlots);
    expect(questProgress(state, 'qst_serum')).toBe(1);
    const res = completeQuest(state, 'qst_serum');
    expect(res.ok).toBe(true);
    expect(countId(res.state, 'q_serum')).toBe(0);
    expect(countId(res.state, 'h_dust_helmet')).toBe(1);
    expect(res.state.inventory.length).toBe(BALANCE.inventory.maxSlots);
    expect(getQuestState(res.state, 'qst_serum')?.status).toBe('rewarded');
  });

  it('ошибка: при полной сумке задание без расходуемого предмета не сдаётся и награда не теряется', () => {
    const state0 = withQuest(withQuest(base(), 'qst_raiders'), 'qst_serum');
    const state1: GameState = { ...state0, inventory: bagOf(BALANCE.inventory.maxSlots) };
    const state2: GameState = { ...state1, quests: [{ id: 'qst_raiders', status: 'completed', progress: 3 }] };
    const res = completeQuest(state2, 'qst_raiders');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('Сумка полна');
    expect(getQuestState(res.state, 'qst_raiders')?.status).toBe('completed');
    expect(countId(res.state, 'p_small_stim')).toBe(0);
    expect(res.state.character.exp).toBe(0);
    expect(res.state.gold).toBe(state2.gold);
    // Освободили слот — сдача проходит, награда на месте.
    const freed: GameState = { ...state2, inventory: state2.inventory.slice(0, -1) };
    const ok = completeQuest(freed, 'qst_raiders');
    expect(ok.ok).toBe(true);
    expect(countId(ok.state, 'p_small_stim')).toBe(1);
    expect(getQuestState(ok.state, 'qst_raiders')?.status).toBe('rewarded');
  });
});

describe('связка «добыча → статус → сдача»', () => {
  it('нормальный: ампула с Дрона-стража сразу закрывает задание «Сыворотка»', () => {
    let state = withQuest(base(), 'qst_serum');
    state = addSerum(state);
    state = onEnemyKilled(state, 'en_drone_guard');
    expect(getQuestState(state, 'qst_serum')?.status).toBe('completed');
    expect(questProgress(state, 'qst_serum')).toBe(1);
    const res = completeQuest(state, 'qst_serum');
    expect(res.ok).toBe(true);
    expect(countId(res.state, 'q_serum')).toBe(0);
  });

  it('граничный: без ампулы refresh возвращает задание в active', () => {
    let state = withQuest(addSerum(base()), 'qst_serum');
    state = refreshQuestStatuses(state);
    expect(getQuestState(state, 'qst_serum')?.status).toBe('completed');
    const withoutSerum: GameState = { ...state, inventory: state.inventory.filter((i) => i.id !== 'q_serum') };
    const refreshed = refreshQuestStatuses(withoutSerum);
    expect(getQuestState(refreshed, 'qst_serum')?.status).toBe('active');
    const res = completeQuest(refreshed, 'qst_serum');
    expect(res.ok).toBe(false);
  });

  it('граничный: задание на убийство закрывается третьим рейдером и сдаётся один раз', () => {
    let state = withQuest(base(), 'qst_raiders');
    for (let i = 0; i < 3; i++) state = onEnemyKilled(state, 'en_raider');
    expect(getQuestState(state, 'qst_raiders')).toMatchObject({ status: 'completed', progress: 3 });
    const res = completeQuest(state, 'qst_raiders');
    expect(res.ok).toBe(true);
    expect(getQuestState(res.state, 'qst_raiders')?.status).toBe('rewarded');
    expect(completeQuest(res.state, 'qst_raiders').ok).toBe(false);
  });
});
