import { describe, expect, it } from 'vitest';
import { getItemDef } from '@urba/shared';
import type { GameState } from '@urba/shared';
import {
  acceptQuest,
  addItemById,
  canDropRewardItem,
  completeQuest,
  createInitialState,
  onEnemyKilled,
} from '@urba/engine';

function base(): GameState {
  return createInitialState('ark', 'Сталкер', 0);
}

describe('выдача наград за бой: квестовые предметы только под задание', () => {
  it('нормальный: без взятого задания ампула сыворотки не выпадает', () => {
    const state = base();
    // Задание «Сыворотка» не взято — предмет-награда Дрона-стража недоступен.
    expect(canDropRewardItem(state, 'q_serum')).toBe(false);
  });

  it('нормальный: после взятия задания «Сыворотка» ампула выпадает', () => {
    const acc = acceptQuest(base(), 'qst_serum');
    expect(acc.ok).toBe(true);
    expect(canDropRewardItem(acc.state, 'q_serum')).toBe(true);
  });

  it('граничный: если ампула уже есть в сумке, повторно она не падает', () => {
    const acc = acceptQuest(base(), 'qst_serum');
    const state = acc.state;
    const inventory = [...state.inventory];
    const withSerum: GameState = { ...state, inventory };
    expect(addItemById(withSerum, getItemDef('q_serum')!, 'serum_1')).toBe(true);
    expect(canDropRewardItem(withSerum, 'q_serum')).toBe(false);
  });

  it('граничный: после сдачи задания ампула больше не падает', () => {
    const acc = acceptQuest(base(), 'qst_serum');
    const state = acc.state;
    const inventory = [...state.inventory];
    const withSerum: GameState = { ...state, inventory };
    addItemById(withSerum, getItemDef('q_serum')!, 'serum_2');
    const done = completeQuest(withSerum, 'qst_serum');
    expect(done.ok).toBe(true);
    expect(canDropRewardItem(done.state, 'q_serum')).toBe(false);
  });

  it('граничный: чужие квестовые предметы под это задание не падают (чип без задания — никогда)', () => {
    const acc = acceptQuest(base(), 'qst_serum');
    expect(canDropRewardItem(acc.state, 'q_drone_chip')).toBe(false);
    expect(canDropRewardItem(base(), 'q_drone_chip')).toBe(false);
  });

  it('нормальный: обычные предметы (не квестовые) падают всегда', () => {
    const state = base();
    expect(canDropRewardItem(state, 'h_dust_helmet')).toBe(true);
    expect(canDropRewardItem(state, 'p_small_stim')).toBe(true);
    expect(canDropRewardItem(state, 'w_psionic_mg')).toBe(true);
  });

  it('ошибка/граничный: неизвестный предмет не выдаётся; задание на убийство не открывает дроп квестового предмета', () => {
    expect(canDropRewardItem(base(), 'item_does_not_exist')).toBe(false);
    const raiders = acceptQuest(base(), 'qst_raiders').state;
    expect(canDropRewardItem(raiders, 'q_serum')).toBe(false);
  });

  it('нормальный: прогресс задания на убийство по-прежнему считается только при активном задании', () => {
    const start = base();
    const killingBefore = onEnemyKilled(start, 'en_raider');
    expect(killingBefore.quests).toHaveLength(0);
    const acc = acceptQuest(start, 'qst_raiders');
    const after = onEnemyKilled(acc.state, 'en_raider');
    expect(after.quests[0].progress).toBe(1);
  });
});
