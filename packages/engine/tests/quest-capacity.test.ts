import { describe, expect, it } from 'vitest';
import { BALANCE, getItemDef } from '@urba/shared';
import { acceptQuest, addItemById, completeQuest, createInitialState, getQuestState, onEnemyKilled } from '@urba/engine';

const quest = 'qst_raiders';
const reward = 'p_small_stim';

function ready(free: number) {
  let state = acceptQuest(createInitialState('ark', 'Дозор', 0), quest).state;
  for (let i = 0; i < 3; i++) state = onEnemyKilled(state, 'en_raider');
  const filler = getItemDef('h_dust_helmet');
  if (!filler) throw new Error('Нет предмета для заполнения сумки');
  for (let i = state.inventory.length; i < BALANCE.inventory.maxSlots - free; i++) {
    if (!addItemById(state, filler, 'slot-' + i)) throw new Error('Не удалось заполнить сумку');
  }
  return state;
}

describe('Награда Мирона на границе вместимости', () => {
  const full = ready(0);
  it('проверяет условия воспроизведения и выдачу в последний свободный слот', () => {
    expect(getQuestState(full, quest)?.status).toBe('completed');
    expect(full.inventory).toHaveLength(BALANCE.inventory.maxSlots);
    const start = ready(1);
    const result = completeQuest(start, quest);
    expect(result.ok).toBe(true);
    expect(result.state.inventory).toHaveLength(BALANCE.inventory.maxSlots);
    expect(result.state.inventory.at(-1)?.id).toBe(reward);
    expect(result.state.gold).toBe(start.gold + 40);
    expect(completeQuest(result.state, quest).ok).toBe(false);
  });

  // URBA-19. Удалить .fails при исправлении. Успех не должен скрывать потерю предмета.
  it.fails('при успешной сдаче с полной сумкой герой получает обещанный стимулятор', () => {
    const before = full.inventory.filter(i => i.id === reward).length;
    const result = completeQuest(full, quest);
    const after = result.state.inventory.filter(i => i.id === reward).length;
    expect({ ok: result.ok, added: after - before }).not.toEqual({ ok: true, added: 0 });
  });
});
