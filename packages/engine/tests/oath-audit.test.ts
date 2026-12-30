// #12, аудит PR #26. Присяга: запрет в подземелье, привязка подтверждения к цене
// и состоянию членства, таймер восстановления HP при повышении максимума.
import { describe, expect, it } from 'vitest';
import {
  FACTION_REPS,
  type FactionId,
  type GameState,
} from '@urba/shared';
import {
  applyOath,
  applyRecovery,
  createStageAInitialState,
  quoteOathForGame,
  recalcDerived,
  type OathIntent,
} from '@urba/engine';

const NOW = 1234;

function repOf(factionId: FactionId) {
  const rep = FACTION_REPS.find((r) => r.factionId === factionId);
  if (!rep) throw new Error(`Нет представителя фракции ${factionId}`);
  return rep;
}

function fullState(faction: FactionId | null, gold = 0): GameState {
  const base = createStageAInitialState('Маяк', 2, NOW);
  // Член фракции уже приносил присягу (hasSworn=true): иначе это несогласованное состояние.
  const character = { ...base.character, level: 11, faction, hasSworn: faction !== null };
  const derived = recalcDerived(character, base.equipment);
  return {
    ...base,
    gold,
    locationId: repOf(faction ?? 'ustav').locationId,
    character: { ...character, hp: derived.maxHp, spirit: derived.maxSpirit },
  };
}

const BUNKER = { dungeonId: 'dungeon_bunker', seed: 1, floor: 0, roomIndex: 0, resolved: [] };

describe('#12 · присяга в подземелье запрещена', () => {
  it('quote и apply отказывают с кодом dungeon, герой и крышки не меняются', () => {
    const rep = repOf('ustav');
    const neutral = fullState(null, 1000);
    const inDungeon: GameState = { ...neutral, dungeon: BUNKER };
    expect(quoteOathForGame(inDungeon, rep.npcId)).toEqual({ ok: false, reason: 'dungeon' });
    const intent: OathIntent = { action: 'enter', factionId: 'ustav', cost: 0, hasSworn: false };
    const refused = applyOath(inDungeon, rep.npcId, intent);
    expect(refused).toEqual({ ok: false, state: inDungeon, error: 'dungeon' });
    expect(refused.state).toBe(inDungeon);
    expect(refused.state.gold).toBe(1000);
    expect(refused.state.character.faction).toBeNull();
    expect(refused.state.character.hasSworn).toBe(false);
    // Исходный объект не мутирован.
    expect(inDungeon.character.faction).toBeNull();
    expect(inDungeon.gold).toBe(1000);
  });

  it('выход из фракции в подземелье тоже запрещён', () => {
    const rep = repOf('ustav');
    const member = fullState('ustav', 1000);
    const inDungeon: GameState = { ...member, dungeon: BUNKER };
    expect(quoteOathForGame(inDungeon, rep.npcId)).toEqual({ ok: false, reason: 'dungeon' });
    const refused = applyOath(inDungeon, rep.npcId, {
      action: 'exit',
      factionId: 'ustav',
      cost: 500,
      hasSworn: true,
    });
    expect(refused.ok).toBe(false);
    expect(refused.error).toBe('dungeon');
    expect(refused.state.character.faction).toBe('ustav');
    expect(refused.state.gold).toBe(1000);
  });

  it('после выхода из подземелья присяга снова доступна', () => {
    const rep = repOf('ustav');
    const neutral = fullState(null, 1000);
    const inDungeon: GameState = { ...neutral, dungeon: BUNKER };
    const outside: GameState = { ...inDungeon, dungeon: null };
    expect(quoteOathForGame(outside, rep.npcId)).toMatchObject({ ok: true, action: 'enter', cost: 0 });
    const entered = applyOath(outside, rep.npcId, {
      action: 'enter',
      factionId: 'ustav',
      cost: 0,
      hasSworn: false,
    });
    expect(entered.ok).toBe(true);
    expect(entered.state.character.faction).toBe('ustav');
  });
});

describe('#12 · OathIntent привязан к цене и состоянию членства', () => {
  it('старый бесплатный intent после выхода отклоняется и не списывает 500', () => {
    const rep = repOf('ustav');
    const neutral = fullState(null, 1000);
    const freeEntry: OathIntent = { action: 'enter', factionId: 'ustav', cost: 0, hasSworn: false };
    const entered = applyOath(neutral, rep.npcId, freeEntry, NOW);
    expect(entered.ok).toBe(true);
    expect(entered.state.character.faction).toBe('ustav');
    expect(entered.state.character.hasSworn).toBe(true);
    expect(entered.state.gold).toBe(1000);

    const exited = applyOath(entered.state, rep.npcId, {
      action: 'exit',
      factionId: 'ustav',
      cost: 500,
      hasSworn: true,
    }, NOW);
    expect(exited.ok).toBe(true);
    expect(exited.state.character.faction).toBeNull();
    expect(exited.state.character.hasSworn).toBe(true);
    expect(exited.state.gold).toBe(500);
    const exitedSnapshot = structuredClone(exited.state);

    // Повтор исходного бесплатного подтверждения: цена уже 500, членство hasSworn=true.
    const replay = applyOath(exited.state, rep.npcId, freeEntry, NOW);
    expect(replay.ok).toBe(false);
    expect(replay.error).toBe('intent');
    expect(replay.state).toBe(exited.state);
    expect(replay.state.gold).toBe(500);
    expect(replay.state.character.faction).toBeNull();
    expect(replay.state).toEqual(exitedSnapshot);
    // Снимок подтверждения: старое «бесплатно» действительно не совпадает с новым quote.
    expect(quoteOathForGame(exited.state, rep.npcId)).toMatchObject({ ok: true, action: 'enter', cost: 500 });

    // Актуальное подтверждение с ценой 500 и hasSworn=true проходит.
    const reentered = applyOath(exited.state, rep.npcId, {
      action: 'enter',
      factionId: 'ustav',
      cost: 500,
      hasSworn: true,
    }, NOW);
    expect(reentered.ok).toBe(true);
    expect(reentered.state.gold).toBe(0);
    expect(reentered.state.character.faction).toBe('ustav');
  });

  it('несовпадение цены отклоняется даже при достатке крышек', () => {
    const rep = repOf('ustav');
    const neutral = fullState(null, 1000);
    const stalePaid: OathIntent = { action: 'enter', factionId: 'ustav', cost: 500, hasSworn: false };
    const refused = applyOath(neutral, rep.npcId, stalePaid, NOW);
    expect(refused).toEqual({ ok: false, state: neutral, error: 'intent' });
    expect(refused.state.gold).toBe(1000);
    expect(refused.state.character.faction).toBeNull();
    expect(refused.state.character.hasSworn).toBe(false);
  });

  it('несовпадение hasSworn отклоняется, даже если цена совпала', () => {
    const rep = repOf('ustav');
    const neutral = fullState(null, 1000);
    const entered = applyOath(neutral, rep.npcId, { action: 'enter', factionId: 'ustav', cost: 0, hasSworn: false }, NOW);
    const exited = applyOath(entered.state, rep.npcId, { action: 'exit', factionId: 'ustav', cost: 500, hasSworn: true }, NOW);
    const neutralAgain = { ...exited.state, gold: 600 };
    // Цена 500 совпадает, но hasSworn в старом подтверждении — false.
    const wrongMembership: OathIntent = { action: 'enter', factionId: 'ustav', cost: 500, hasSworn: false };
    const refused = applyOath(neutralAgain, rep.npcId, wrongMembership, NOW);
    expect(refused).toEqual({ ok: false, state: neutralAgain, error: 'intent' });
    expect(refused.state.gold).toBe(600);
    expect(refused.state.character.faction).toBeNull();
  });

  it('intent без cost/hasSworn остаётся совместимым (старые вызовы движка)', () => {
    const rep = repOf('ustav');
    const neutral = fullState(null, 0);
    const entered = applyOath(neutral, rep.npcId, { action: 'enter', factionId: 'ustav' }, NOW);
    expect(entered.ok).toBe(true);
    const exited = applyOath({ ...entered.state, gold: 500 }, rep.npcId, { action: 'exit', factionId: null }, NOW);
    expect(exited.ok).toBe(true);
    expect(exited.state.character.faction).toBeNull();
  });
});

describe('#12 · таймер восстановления HP при присяге', () => {
  it('полный герой 196/196: после входа в Устав тики идут с момента присяги, а не с hpUpdatedAt=0', () => {
    const rep = repOf('ustav');
    const base = fullState(null, 0);
    const neutral: GameState = { ...base, character: { ...base.character, hpUpdatedAt: 0 } };
    expect(neutral.character.hp).toBe(196);
    expect(recalcDerived(neutral.character, neutral.equipment).maxHp).toBe(196);

    const entered = applyOath(neutral, rep.npcId, { action: 'enter', factionId: 'ustav', cost: 0, hasSworn: false }, 75000);
    expect(entered.ok).toBe(true);
    expect(entered.state.character.hp).toBe(196); // вход не лечит
    expect(recalcDerived(entered.state.character, entered.state.equipment).maxHp).toBe(210);
    expect(entered.state.character.hpUpdatedAt).toBe(75000);

    // Тик через секунду после присяги: ни одного тика за время «полного» HP не начислено.
    const at76 = applyRecovery(entered.state, 76000);
    expect(at76.character.hp).toBe(196);
    // 80 000 − 75 000 = 5 000 мс → ровно один тик.
    expect(applyRecovery(entered.state, 80000).character.hp).toBe(197);
    // 125 000 − 75 000 = 50 000 мс → 10 тиков.
    const at125 = applyRecovery(entered.state, 125000);
    expect(at125.character.hp).toBe(206);
    expect(at125.character.hpUpdatedAt).toBe(125000);
  });

  it('раненый герой сохраняет прежнюю метку и накопленные тики', () => {
    const rep = repOf('ustav');
    const base = fullState(null, 0);
    const wounded: GameState = {
      ...base,
      character: { ...base.character, hp: 100, spirit: 10, hpUpdatedAt: 0 },
    };
    const entered = applyOath(wounded, rep.npcId, { action: 'enter', factionId: 'ustav', cost: 0, hasSworn: false }, 75000);
    expect(entered.ok).toBe(true);
    expect(entered.state.character.hp).toBe(100);
    expect(entered.state.character.hpUpdatedAt).toBe(0);
    // 76 000 / 5 000 = 15 тиков, накопленных до присяги, не потеряны.
    const after = applyRecovery(entered.state, 76000);
    expect(after.character.hp).toBe(115);
    expect(after.character.hpUpdatedAt).toBe(75000);
    expect(applyRecovery(after, 80000).character.hp).toBe(116);
  });

  it('раненый герой, восстановившийся до присяги, не получает лишних тиков после неё', () => {
    const rep = repOf('ustav');
    const base = fullState(null, 0);
    const wounded: GameState = {
      ...base,
      character: { ...base.character, hp: 100, spirit: 10, hpUpdatedAt: 0 },
    };
    const recovered = applyRecovery(wounded, 75000);
    expect(recovered.character.hp).toBe(115);
    expect(recovered.character.hpUpdatedAt).toBe(75000);
    const entered = applyOath(recovered, rep.npcId, { action: 'enter', factionId: 'ustav', cost: 0, hasSworn: false }, 75000);
    expect(entered.state.character.hp).toBe(115);
    // Раненый (115 < 196 старых максимумов) — метка не сбрасывается, но и тика за 1 000 мс нет.
    expect(entered.state.character.hpUpdatedAt).toBe(75000);
    expect(applyRecovery(entered.state, 76000).character.hp).toBe(115);
  });

  it('выход из Устава ограничивает HP новым максимумом и запускает отсчёт с момента выхода', () => {
    const rep = repOf('ustav');
    const member = fullState('ustav', 1000);
    const fullMember: GameState = { ...member, character: { ...member.character, hpUpdatedAt: 0 } };
    expect(fullMember.character.hp).toBe(210);
    const exited = applyOath(fullMember, rep.npcId, { action: 'exit', factionId: 'ustav', cost: 500, hasSworn: true }, 75000);
    expect(exited.ok).toBe(true);
    expect(exited.state.character.hp).toBe(196);
    expect(exited.state.character.hpUpdatedAt).toBe(75000);
    expect(applyRecovery(exited.state, 76000).character.hp).toBe(196);
    expect(applyRecovery(exited.state, 125000).character.hp).toBe(196); // уже полный максимум

    // Повторный вход: снова был полон на старом максимуме 196 → отсчёт с момента входа.
    const reentered = applyOath({ ...exited.state, gold: 500 }, rep.npcId, {
      action: 'enter',
      factionId: 'ustav',
      cost: 500,
      hasSworn: true,
    }, 80000);
    expect(reentered.ok).toBe(true);
    expect(reentered.state.character.hp).toBe(196);
    expect(reentered.state.character.hpUpdatedAt).toBe(80000);
    expect(applyRecovery(reentered.state, 81000).character.hp).toBe(196);
    expect(applyRecovery(reentered.state, 85000).character.hp).toBe(197);
  });

  it('раненый при выходе герой не «лечится» и не теряет таймер', () => {
    const rep = repOf('ustav');
    const member = fullState('ustav', 1000);
    const hurt: GameState = { ...member, character: { ...member.character, hp: 150, spirit: 12, hpUpdatedAt: 0 } };
    const exited = applyOath(hurt, rep.npcId, { action: 'exit', factionId: 'ustav', cost: 500, hasSworn: true }, 75000);
    expect(exited.ok).toBe(true);
    expect(exited.state.character.hp).toBe(150);
    expect(exited.state.character.hpUpdatedAt).toBe(0);
    // 76 000 / 5 000 = 15 тиков → 165, не выше нового максимума 196.
    const after = applyRecovery(exited.state, 76000);
    expect(after.character.hp).toBe(165);
    expect(after.character.hpUpdatedAt).toBe(75000);
  });
});
