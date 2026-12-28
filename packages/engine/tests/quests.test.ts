import { describe, expect, it } from 'vitest';
import { ENEMY_BY_ID, getItemDef } from '@urba/shared';
import {
  acceptQuest,
  addItemById,
  completeQuest,
  createInitialState,
  getQuestState,
  onEnemyKilled,
  onTalkToNpc,
  questProgress,
} from '@urba/engine';

describe('задания', () => {
  it('нормальный: задание на убийство — прогресс по победам и сдача с наградой', () => {
    const start = createInitialState('ark', 'Страж', 0);
    const acc = acceptQuest(start, 'qst_raiders');
    expect(acc.ok).toBe(true);
    expect(getQuestState(acc.state, 'qst_raiders')?.status).toBe('active');

    let state = acc.state;
    // Убийство другого противника прогресс не меняет.
    const other = onEnemyKilled(state, 'en_drone_guard');
    expect(questProgress(other, 'qst_raiders')).toBe(0);

    state = onEnemyKilled(state, 'en_raider');
    state = onEnemyKilled(state, 'en_raider');
    expect(questProgress(state, 'qst_raiders')).toBe(2);
    expect(getQuestState(state, 'qst_raiders')?.status).toBe('active');

    state = onEnemyKilled(state, 'en_raider');
    expect(getQuestState(state, 'qst_raiders')?.status).toBe('completed');

    const goldBefore = state.gold;
    const done = completeQuest(state, 'qst_raiders');
    expect(done.ok).toBe(true);
    expect(done.state.gold).toBe(goldBefore + 40);
    expect(done.state.character.exp).toBeGreaterThan(0);
    expect(getQuestState(done.state, 'qst_raiders')?.status).toBe('rewarded');

    // Повторная сдача невозможна.
    const again = completeQuest(done.state, 'qst_raiders');
    expect(again.ok).toBe(false);
  });

  it('нормальный: задание «принести» — ампула сыворотки выдаётся Дроном-стражем', () => {
    // Сыворотку в игре выдаёт за победу Дрон-страж — задание проходимо без подстановки предмета извне.
    expect(ENEMY_BY_ID['en_drone_guard']?.rewards.itemId).toBe('q_serum');
    const start = createInitialState('ark', 'Страж', 0);
    const acc = acceptQuest(start, 'qst_serum');
    expect(acc.ok).toBe(true);

    const early = completeQuest(acc.state, 'qst_serum');
    expect(early.ok).toBe(false);

    const def = getItemDef('q_serum');
    expect(def).toBeTruthy();
    const state = acc.state;
    const inventory = [...state.inventory];
    const withSerum = { ...state, inventory };
    expect(addItemById(withSerum, def!, 'serum_test_1')).toBe(true);
    expect(questProgress(withSerum, 'qst_serum')).toBe(1);

    const done = completeQuest(withSerum, 'qst_serum');
    expect(done.ok).toBe(true);
    expect(done.state.inventory.some((i) => i.id === 'q_serum')).toBe(false);
    expect(getQuestState(done.state, 'qst_serum')?.status).toBe('rewarded');
  });

  it('нормальный: задание «навестить» закрывается разговором с нужным NPC', () => {
    const start = createInitialState('ark', 'Страж', 0);
    const acc = acceptQuest(start, 'qst_visit_medic');
    expect(acc.ok).toBe(true);
    const talkedOther = onTalkToNpc(acc.state, 'npc_scavenger');
    expect(getQuestState(talkedOther, 'qst_visit_medic')?.status).toBe('active');
    const talked = onTalkToNpc(acc.state, 'npc_medic');
    expect(getQuestState(talked, 'qst_visit_medic')?.status).toBe('completed');
    const done = completeQuest(talked, 'qst_visit_medic');
    expect(done.ok).toBe(true);
    expect(done.state.gold).toBe(talked.gold + 25);
  });

  it('ошибка: нельзя взять одно задание дважды и сдать неизвестное/невыполненное', () => {
    const start = createInitialState('ark', 'Страж', 0);
    const acc = acceptQuest(start, 'qst_raiders');
    expect(acceptQuest(acc.state, 'qst_raiders').ok).toBe(false);
    expect(acceptQuest(start, 'qst_nope').ok).toBe(false);
    expect(completeQuest(start, 'qst_raiders').ok).toBe(false);
    // Взято, но не выполнено — сдать нельзя.
    expect(completeQuest(acc.state, 'qst_raiders').ok).toBe(false);
  });
});
