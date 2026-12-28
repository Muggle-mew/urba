import { describe, expect, it } from 'vitest';
import { BALANCE, getItemDef } from '@urba/shared';
import { acceptQuest, addItemById, completeQuest, createInitialState, getQuestState, onEnemyKilled } from '@urba/engine';

const capacity = BALANCE.inventory.maxSlots;

function ready(quest: 'qst_raiders' | 'qst_serum', slots: number) {
  let state = acceptQuest(createInitialState('ark', 'Дозор', 0), quest).state;
  if (quest === 'qst_raiders') {
    for (let i = 0; i < 3; i++) state = onEnemyKilled(state, 'en_raider');
  } else {
    expect(addItemById(state, getItemDef('q_serum')!, 'ampoule')).toBe(true);
  }
  for (let i = state.inventory.length; i < slots; i++) {
    expect(addItemById(state, getItemDef('h_dust_helmet')!, 'slot-' + i)).toBe(true);
  }
  expect(state.inventory).toHaveLength(slots);
  return state;
}

describe('URBA-19 · вместимость сумки при сдаче задания Мирону', () => {
  it('24/24 — отказ сохраняет прогресс и все ресурсы до освобождения места', () => {
    const full = ready('qst_raiders', capacity);
    const before = structuredClone(full);
    const denied = completeQuest(full, 'qst_raiders');
    expect(denied.ok).toBe(false);
    expect(denied.error).toContain('Сумка полна');
    expect(denied.state).toEqual(before);
    expect(getQuestState(denied.state, 'qst_raiders')?.status).toBe('completed');
    const freed = { ...denied.state, inventory: denied.state.inventory.slice(0, -1) };
    const retry = completeQuest(freed, 'qst_raiders');
    expect(retry.ok).toBe(true);
    expect(retry.state.inventory.at(-1)?.id).toBe('p_small_stim');
    expect(completeQuest(retry.state, 'qst_raiders').ok).toBe(false);
  });

  it('23/24 — последний слот занимает один стимулятор, награда выдаётся один раз', () => {
    const start = ready('qst_raiders', capacity - 1);
    const result = completeQuest(start, 'qst_raiders');
    expect(result.ok).toBe(true);
    expect(result.state.inventory).toHaveLength(capacity);
    expect(result.state.inventory.slice(0, -1)).toEqual(start.inventory);
    expect(result.state.inventory.at(-1)?.id).toBe('p_small_stim');
    expect(result.state.gold).toBe(start.gold + 40);
    expect(result.state.character).toMatchObject({ level: 2, exp: 20 });
    expect(completeQuest(result.state, 'qst_raiders').ok).toBe(false);
  });

  it('24/24 с ампулой — сдача освобождает место под Пылевой шлем', () => {
    const start = ready('qst_serum', capacity);
    const result = completeQuest(start, 'qst_serum', 'h_dust_helmet');
    expect(result.ok).toBe(true);
    expect(result.state.inventory).toHaveLength(capacity);
    expect(result.state.inventory.slice(0, -1)).toEqual(start.inventory.filter(i => i.id !== 'q_serum'));
    expect(result.state.inventory.at(-1)?.id).toBe('h_dust_helmet');
    expect(result.state.gold).toBe(start.gold + 35);
    expect(result.state.character.exp).toBe(80);
    expect(completeQuest(result.state, 'qst_serum').ok).toBe(false);
  });
});
