// #21: Контур в новом мире принимает только с 20-го уровня; выход не блокируется.
import { describe, expect, it } from 'vitest';
import type { GameState } from '@urba/shared';
import { applyOath, createWorldInitialState, quoteOathForGame } from '@urba/engine';

function atKuznya(level: number): GameState {
  const base = createWorldInitialState('Контур', 0, 1_000, 55);
  return {
    ...base,
    locationId: 'loc_kuznya',
    gold: 500,
    world: base.world ? { ...base.world, visited: ['loc_kuznya'], permits: ['salt', 'kuznya'] } : base.world,
    character: { ...base.character, level, exp: 0 },
  };
}

describe('#21 · присяга Контуру', () => {
  it('19-й уровень: вход запрещён, Кузня и правила не обходятся', () => {
    const state = atKuznya(19);
    const quote = quoteOathForGame(state, 'npc_rep_kontur');
    expect(quote).toEqual({ ok: false, reason: 'level' });
    const applied = applyOath(state, 'npc_rep_kontur', { action: 'enter', factionId: 'kontur' });
    expect(applied.ok).toBe(false);
    expect(applied.error).toBe('level');
    expect(applied.state.character.faction).toBeNull();
    expect(applied.state.gold).toBe(500);
  });

  it('20-й уровень: вход разрешён, первый вход бесплатный', () => {
    const state = atKuznya(20);
    const quote = quoteOathForGame(state, 'npc_rep_kontur');
    expect(quote.ok).toBe(true);
    if (!quote.ok) return;
    expect(quote.action).toBe('enter');
    expect(quote.cost).toBe(0);
    const applied = applyOath(state, 'npc_rep_kontur', { action: 'enter', factionId: 'kontur' });
    expect(applied.ok).toBe(true);
    expect(applied.state.character.faction).toBe('kontur');
    expect(applied.state.character.hasSworn).toBe(true);
    expect(applied.state.gold).toBe(500);
  });

  it('выход из Контура ниже 20-го не блокируется (защита от застревания)', () => {
    const base = atKuznya(19);
    const state: GameState = {
      ...base,
      character: { ...base.character, faction: 'kontur', hasSworn: true },
    };
    const quote = quoteOathForGame(state, 'npc_rep_kontur');
    expect(quote.ok).toBe(true);
    if (!quote.ok) return;
    expect(quote.action).toBe('exit');
    expect(quote.cost).toBe(500);
  });
});
