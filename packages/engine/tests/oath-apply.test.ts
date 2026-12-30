// #12, PR5. Присяга: пять представителей, расчёт по состоянию игры и применение.
// Проверяем не только счастливый путь, но и запреты, повторный клик и неизменность героя.
import { describe, expect, it } from 'vitest';
import {
  FACTION_IDS,
  FACTION_REPS,
  LOCATION_BY_ID,
  NPC_BY_ID,
  NPC_ROLE_NAMES,
  NPCS,
  OATH_RULES,
  STAGE_A_FACTIONS,
  type FactionId,
  type GameState,
} from '@urba/shared';
import {
  applyOath,
  createBattle,
  createInitialState,
  createStageAInitialState,
  quoteOathForGame,
  recalcDerived,
  spendStatPoint,
  startTravel,
  type OathIntent,
} from '@urba/engine';

const NOW = 1234;

interface ExpectedRep {
  factionId: FactionId;
  npcId: string;
  name: string;
  locationId: string;
}

const EXPECTED_REPS: readonly ExpectedRep[] = [
  { factionId: 'ustav', npcId: 'npc_rep_ustav', name: 'Капитан Грань', locationId: 'loc_shelter12' },
  { factionId: 'pepel', npcId: 'npc_rep_pepel', name: 'Маклер Сажа', locationId: 'loc_salt' },
  { factionId: 'anarhiya', npcId: 'npc_rep_anarhiya', name: 'Вольная Искра', locationId: 'loc_salt_tract' },
  { factionId: 'kontur', npcId: 'npc_rep_kontur', name: 'Мастер Реле', locationId: 'loc_kuznya' },
  { factionId: 'oskolki', npcId: 'npc_rep_oskolki', name: 'Собиратель Кремень', locationId: 'loc_old_city_ruins' },
];

function repOf(factionId: FactionId) {
  const rep = FACTION_REPS.find(r => r.factionId === factionId);
  if (!rep) throw new Error(`Нет представителя фракции ${factionId}`);
  return rep;
}

interface StateOptions {
  level?: number;
  locationId?: string;
  gold?: number;
  hasSworn?: boolean;
}

/** v3-герой нужного уровня и членства, полный hp/spirit (как после отдыха). */
function fullState(faction: FactionId | null, options: StateOptions = {}): GameState {
  const base = createStageAInitialState(' Маяк ', 2, NOW);
  const character = {
    ...base.character,
    level: options.level ?? 11,
    faction,
    hasSworn: options.hasSworn ?? false,
  };
  const derived = recalcDerived(character, base.equipment);
  return {
    ...base,
    gold: options.gold ?? 0,
    locationId: options.locationId ?? repOf(faction ?? 'ustav').locationId,
    character: { ...character, hp: derived.maxHp, spirit: derived.maxSpirit },
  };
}

/** Заморозить состояние: любая попытка мутации внутри applyOath упадёт прямо в тесте. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const nested of Object.values(value as unknown as Record<string, unknown>)) deepFreeze(nested);
  }
  return value;
}

describe('данные пяти представителей', () => {
  it('имена, локации, роль representative и пустой ассортимент заданы по #12', () => {
    expect(FACTION_REPS).toHaveLength(5);
    expect(EXPECTED_REPS.map(r => r.factionId)).toEqual([...FACTION_IDS]);
    expect(OATH_RULES).toEqual({ minLevel: 11, exitCost: 500, reentryCost: 500 });
    expect(NPC_ROLE_NAMES.representative).toBe('Представитель');
    for (const expected of EXPECTED_REPS) {
      const rep = repOf(expected.factionId);
      expect(rep).toEqual({
        factionId: expected.factionId, npcId: expected.npcId, locationId: expected.locationId,
      });
      expect(STAGE_A_FACTIONS[expected.factionId].baseLocationId).toBe(expected.locationId);
      const npc = NPC_BY_ID[expected.npcId];
      expect(npc, expected.npcId).toBeTruthy();
      expect(npc).toMatchObject({
        id: expected.npcId,
        name: expected.name,
        locationId: expected.locationId,
        role: 'representative',
        items: [],
      });
      expect(npc.greeting.trim().length).toBeGreaterThan(0);
      expect(npc.farewell?.trim().length).toBeGreaterThan(0);
      expect(LOCATION_BY_ID[expected.locationId].npcs).toContain(expected.npcId);
    }
  });

  it('ID уникальны, а NPC, FACTION_REPS и списки локаций согласованы', () => {
    const npcIds = NPCS.map(n => n.id);
    expect(new Set(npcIds).size).toBe(npcIds.length);
    expect(NPCS.filter(n => n.role === 'representative')).toHaveLength(5);
    const repIds = new Set(FACTION_REPS.map(r => r.npcId));
    for (const npc of NPCS.filter(n => n.role === 'representative')) {
      expect(repIds.has(npc.id), npc.id).toBe(true);
      expect(LOCATION_BY_ID[npc.locationId].npcs).toContain(npc.id);
    }
    for (const rep of FACTION_REPS) {
      expect(NPCS.filter(n => n.id === rep.npcId)).toHaveLength(1);
      expect(NPC_BY_ID[rep.npcId].locationId).toBe(rep.locationId);
    }
    expect(LOCATION_BY_ID['loc_shelter12'].npcs).toEqual(['npc_scavenger', 'npc_overseer', 'npc_rep_ustav']);
    for (const factionId of ['pepel', 'anarhiya', 'kontur', 'oskolki'] as const) {
      const rep = repOf(factionId);
      expect(LOCATION_BY_ID[rep.locationId].npcs).toEqual([rep.npcId]);
    }
  });

  it('размещение представителей не меняет врагов, уровни и соседей локаций', () => {
    const placement = [
      {
        id: 'loc_shelter12', levelRange: [1, 8], enemies: ['en_raider'],
        neighbors: ['loc_old_city_ruins', 'loc_dump', 'loc_rust_field'],
      },
      {
        id: 'loc_old_city_ruins', levelRange: [1, 5], enemies: ['en_psionic'],
        neighbors: ['loc_shelter12'],
      },
      {
        id: 'loc_salt', levelRange: [8, 15], enemies: ['en_psionic', 'en_sec_turret'],
        neighbors: ['loc_salt_tract', 'loc_chem_floodplain'],
      },
      {
        id: 'loc_salt_tract', levelRange: [7, 9], enemies: ['en_drone_guard', 'en_psionic'],
        neighbors: ['loc_ashfield', 'loc_salt'],
      },
      {
        id: 'loc_kuznya', levelRange: [8, 15], enemies: ['en_sec_turret', 'en_psionic'],
        neighbors: ['loc_pit', 'loc_slag_hills'],
      },
    ] as const;
    for (const row of placement) {
      const location = LOCATION_BY_ID[row.id];
      expect(location.levelRange).toEqual(row.levelRange);
      expect(location.enemies).toEqual(row.enemies);
      expect(location.neighbors.map(n => n.id)).toEqual(row.neighbors);
    }
  });

  it('если NPC разошёлся с FACTION_REPS, присяга через него недоступна; без NPC в контенте работает FACTION_REPS', () => {
    const rep = repOf('ustav');
    const state = fullState(null, { locationId: rep.locationId, gold: 0 });
    const original = NPC_BY_ID[rep.npcId];
    try {
      NPC_BY_ID[rep.npcId] = { ...original, locationId: 'loc_salt' };
      expect(quoteOathForGame(state, rep.npcId)).toEqual({ ok: false, reason: 'representative' });
      NPC_BY_ID[rep.npcId] = { ...original, role: 'trader' };
      expect(quoteOathForGame(state, rep.npcId)).toEqual({ ok: false, reason: 'representative' });
      NPC_BY_ID[rep.npcId] = original;
      delete NPC_BY_ID[rep.npcId];
      // NPC ещё не заведён в данных — достаточно FACTION_REPS («если NPC существует»).
      expect(quoteOathForGame(state, rep.npcId)).toMatchObject({ ok: true, action: 'enter', cost: 0 });
    } finally {
      NPC_BY_ID[rep.npcId] = original;
    }
  });
});

describe('расчёт присяги по состоянию игры', () => {
  it('10 уровень — отказ level, 11 — вход доступен', () => {
    for (const expected of EXPECTED_REPS) {
      const rep = repOf(expected.factionId);
      const low = fullState(null, { level: 10, locationId: rep.locationId, gold: 0 });
      expect(quoteOathForGame(low, rep.npcId)).toEqual({ ok: false, reason: 'level' });
      const refused = applyOath(low, rep.npcId, { action: 'enter', factionId: expected.factionId });
      expect(refused).toEqual({ ok: false, state: low, error: 'level' });
      expect(low.character.faction).toBeNull();

      const high = fullState(null, { level: 11, locationId: rep.locationId, gold: 0 });
      expect(quoteOathForGame(high, rep.npcId)).toEqual({
        ok: true, action: 'enter', cost: 0, next: { factionId: expected.factionId, hasSworn: true },
      });
    }
  });

  it('первый вход бесплатный даже с 0 крышек; 499 не хватает на выход и повторный вход', () => {
    const rep = repOf('ustav');
    expect(quoteOathForGame(fullState(null, { locationId: rep.locationId, gold: 0 }), rep.npcId)).toEqual({
      ok: true, action: 'enter', cost: 0, next: { factionId: 'ustav', hasSworn: true },
    });
    expect(quoteOathForGame(fullState(null, { locationId: rep.locationId, gold: 499 }), rep.npcId)).toEqual({
      ok: true, action: 'enter', cost: 0, next: { factionId: 'ustav', hasSworn: true },
    });

    const member = fullState('ustav', { locationId: rep.locationId, gold: 499 });
    expect(quoteOathForGame(member, rep.npcId)).toEqual({ ok: false, reason: 'gold' });
    const exitRefused = applyOath(member, rep.npcId, { action: 'exit' });
    expect(exitRefused).toEqual({ ok: false, state: member, error: 'gold' });
    expect(exitRefused.state.character.faction).toBe('ustav');
    expect(exitRefused.state.gold).toBe(499);

    const swornNeutral = fullState(null, { hasSworn: true, locationId: rep.locationId, gold: 499 });
    expect(quoteOathForGame(swornNeutral, rep.npcId)).toEqual({ ok: false, reason: 'gold' });
    const reentryRefused = applyOath(swornNeutral, rep.npcId, { action: 'enter', factionId: 'ustav' });
    expect(reentryRefused).toEqual({ ok: false, state: swornNeutral, error: 'gold' });
    expect(reentryRefused.state.character.faction).toBeNull();
    expect(reentryRefused.state.character.hasSworn).toBe(true);
  });

  it('прямой переход запрещён: у чужого представителя — leave-first', () => {
    const ustavRep = repOf('ustav');
    const pepelRep = repOf('pepel');
    const member = fullState('ustav', { locationId: pepelRep.locationId, gold: 1000 });
    expect(quoteOathForGame(member, pepelRep.npcId)).toEqual({ ok: false, reason: 'leave-first' });
    const refused = applyOath(member, pepelRep.npcId, { action: 'enter', factionId: 'pepel' });
    expect(refused).toEqual({ ok: false, state: member, error: 'leave-first' });
    expect(refused.state.character.faction).toBe('ustav');
    expect(refused.state.gold).toBe(1000);

    // У своего представителя тот же герой получает только выход.
    const atOwn = { ...member, locationId: ustavRep.locationId };
    expect(quoteOathForGame(atOwn, ustavRep.npcId)).toEqual({
      ok: true, action: 'exit', cost: 500, next: { factionId: null, hasSworn: true },
    });
  });

  it('представитель вне своей локации и не-представитель недоступны', () => {
    const ustavRep = repOf('ustav');
    const pepelRep = repOf('pepel');
    const atSalt = fullState(null, { locationId: 'loc_salt', gold: 1000 });
    expect(quoteOathForGame(atSalt, ustavRep.npcId)).toEqual({ ok: false, reason: 'representative' });

    const atShelter12 = fullState(null, { locationId: 'loc_shelter12', gold: 1000 });
    expect(quoteOathForGame(atShelter12, pepelRep.npcId)).toEqual({ ok: false, reason: 'representative' });
    for (const npcId of ['npc_scavenger', 'npc_overseer', 'npc_medic', 'npc_rep_unknown']) {
      expect(quoteOathForGame(atShelter12, npcId), npcId).toEqual({ ok: false, reason: 'representative' });
    }
    const refused = applyOath(atShelter12, pepelRep.npcId);
    expect(refused).toEqual({ ok: false, state: atShelter12, error: 'representative' });

    // Участник Устава в Соли: своего представителя здесь нет, а чужой даёт leave-first.
    const memberInSalt = fullState('ustav', { locationId: 'loc_salt', gold: 1000 });
    expect(quoteOathForGame(memberInSalt, ustavRep.npcId)).toEqual({ ok: false, reason: 'representative' });
    expect(quoteOathForGame(memberInSalt, pepelRep.npcId)).toEqual({ ok: false, reason: 'leave-first' });

    // В локации без представителя присяги нет.
    const atDump = fullState(null, { locationId: 'loc_dump', gold: 1000 });
    expect(quoteOathForGame(atDump, ustavRep.npcId)).toEqual({ ok: false, reason: 'representative' });

    // Сначала проверяется уровень, затем представитель (как в quoteOath).
    const lowWrongPlace = fullState(null, { level: 10, locationId: 'loc_salt', gold: 1000 });
    expect(quoteOathForGame(lowWrongPlace, ustavRep.npcId)).toEqual({ ok: false, reason: 'level' });
  });

  it('v2-герой и старые ID фракций не могут присягать: legacy', () => {
    const rep = repOf('ustav');
    const baseV2 = createInitialState('ark', 'Маяк', 2, NOW);
    const v2: GameState = {
      ...baseV2,
      gold: 1000,
      locationId: rep.locationId,
      character: { ...baseV2.character, level: 11 },
    };
    expect(v2.version).toBe(2);
    expect(quoteOathForGame(v2, rep.npcId)).toEqual({ ok: false, reason: 'legacy' });
    const refusedV2 = applyOath(v2, rep.npcId, { action: 'enter', factionId: 'ustav' });
    expect(refusedV2).toEqual({ ok: false, state: v2, error: 'legacy' });
    expect(refusedV2.state.character.faction).toBe('ark');
    expect(v2.character.faction).toBe('ark');
    expect(v2.gold).toBe(1000);

    // Даже низкий уровень v2-героя получает legacy, а не level.
    const lowV2: GameState = { ...v2, character: { ...v2.character, level: 1 } };
    expect(quoteOathForGame(lowV2, rep.npcId)).toEqual({ ok: false, reason: 'legacy' });
    // v1 и прочие не-v3 форматы — тоже legacy.
    expect(quoteOathForGame({ ...v2, version: 1 }, rep.npcId)).toEqual({ ok: false, reason: 'legacy' });

    // v3-состояние со старым ID фракции (например, после ручной правки) — legacy.
    const v3Base = fullState(null, { locationId: rep.locationId, gold: 1000 });
    for (const oldFaction of ['ark', 'ash', 'rusted', 'anarchy', 'circuit'] as const) {
      const oldIdState: GameState = {
        ...v3Base,
        character: { ...v3Base.character, faction: oldFaction },
      };
      expect(quoteOathForGame(oldIdState, rep.npcId), oldFaction).toEqual({ ok: false, reason: 'legacy' });
      expect(applyOath(oldIdState, rep.npcId), oldFaction).toMatchObject({ ok: false, error: 'legacy' });
      expect(oldIdState.character.faction).toBe(oldFaction);
    }
  });

  it('незавершённый переход и бой блокируют применение, но не предварительный расчёт', () => {
    const rep = repOf('ustav');
    const neutral = fullState(null, { locationId: rep.locationId, gold: 0 });

    const traveling = startTravel(neutral, 'loc_old_city_ruins', NOW);
    expect(traveling.travel).not.toBeNull();
    expect(quoteOathForGame(traveling, rep.npcId)).toMatchObject({ ok: true, action: 'enter', cost: 0 });
    const travelRefused = applyOath(traveling, rep.npcId, { action: 'enter', factionId: 'ustav' });
    expect(travelRefused.ok).toBe(false);
    expect(travelRefused.error).toBe('travel');
    expect(travelRefused.state).toBe(traveling);
    expect(traveling.character.faction).toBeNull();

    const battle = createBattle(neutral, 'en_raider', 1);
    expect(battle.status).toBe('ongoing');
    const fighting: GameState = { ...neutral, battle, battleSource: 'location' };
    expect(quoteOathForGame(fighting, rep.npcId)).toMatchObject({ ok: true, action: 'enter', cost: 0 });
    const battleRefused = applyOath(fighting, rep.npcId, { action: 'enter', factionId: 'ustav' });
    expect(battleRefused.ok).toBe(false);
    expect(battleRefused.error).toBe('battle');
    expect(battleRefused.state).toBe(fighting);
    expect(fighting.character.faction).toBeNull();

    // Завершённый бой (не ongoing) присягу не блокирует: правило только про незавершённый.
    const finished: GameState = { ...neutral, battle: { ...battle, status: 'victory' } };
    const afterVictory = applyOath(finished, rep.npcId, { action: 'enter', factionId: 'ustav' });
    expect(afterVictory.ok).toBe(true);
    expect(afterVictory.state.character.faction).toBe('ustav');
  });
});

describe('применение присяги: вход, выход и повторный вход', () => {
  it('все пять фракций: первый вход 0, выход 500, повторный вход 500', () => {
    for (const expected of EXPECTED_REPS) {
      const rep = repOf(expected.factionId);
      const neutral = fullState(null, { locationId: rep.locationId, gold: 0 });
      const neutralSnapshot = structuredClone(neutral);
      const frozenNeutral = deepFreeze(structuredClone(neutral));

      expect(quoteOathForGame(frozenNeutral, rep.npcId)).toEqual({
        ok: true, action: 'enter', cost: 0, next: { factionId: expected.factionId, hasSworn: true },
      });
      const entered = applyOath(frozenNeutral, rep.npcId, { action: 'enter', factionId: expected.factionId });
      expect(entered.ok).toBe(true);
      expect(entered).not.toHaveProperty('error');
      expect(entered.state).not.toBe(frozenNeutral);
      expect(entered.state.gold).toBe(0);
      expect(entered.state.character.faction).toBe(expected.factionId);
      expect(entered.state.character.hasSworn).toBe(true);
      // Вход не мутирует исходное состояние.
      expect(neutral).toEqual(neutralSnapshot);
      expect(frozenNeutral.character.faction).toBeNull();

      const member: GameState = { ...entered.state, gold: 500 };
      expect(quoteOathForGame(member, rep.npcId)).toEqual({
        ok: true, action: 'exit', cost: 500, next: { factionId: null, hasSworn: true },
      });
      const exited = applyOath(member, rep.npcId, { action: 'exit', factionId: null });
      expect(exited.ok).toBe(true);
      expect(exited.state.gold).toBe(0);
      expect(exited.state.character.faction).toBeNull();
      // Факт прежней присяги сохраняется у нейтрала.
      expect(exited.state.character.hasSworn).toBe(true);
      expect(member.gold).toBe(500);
      expect(member.character.faction).toBe(expected.factionId);

      const again: GameState = { ...exited.state, gold: 500 };
      expect(quoteOathForGame(again, rep.npcId)).toEqual({
        ok: true, action: 'enter', cost: 500, next: { factionId: expected.factionId, hasSworn: true },
      });
      const reentered = applyOath(again, rep.npcId, { action: 'enter', factionId: expected.factionId });
      expect(reentered.ok).toBe(true);
      expect(reentered.state.gold).toBe(0);
      expect(reentered.state.character.faction).toBe(expected.factionId);
      expect(reentered.state.character.hasSworn).toBe(true);
      expect(again.gold).toBe(500);
      expect(again.character.faction).toBeNull();
    }
  });

  it('после выхода можно вступить в другую фракцию, но повторный вход тоже стоит 500', () => {
    const ustavRep = repOf('ustav');
    const pepelRep = repOf('pepel');
    const joinedUstav = applyOath(
      fullState(null, { locationId: ustavRep.locationId, gold: 0 }), ustavRep.npcId,
    );
    expect(joinedUstav.ok).toBe(true);
    const leftUstav = applyOath({ ...joinedUstav.state, gold: 500 }, ustavRep.npcId, { action: 'exit' });
    expect(leftUstav.ok).toBe(true);
    expect(leftUstav.state.character.faction).toBeNull();
    expect(leftUstav.state.character.hasSworn).toBe(true);

    const poorInSalt: GameState = { ...leftUstav.state, locationId: pepelRep.locationId, gold: 499 };
    expect(quoteOathForGame(poorInSalt, pepelRep.npcId)).toEqual({ ok: false, reason: 'gold' });
    expect(applyOath(poorInSalt, pepelRep.npcId, { action: 'enter', factionId: 'pepel' }))
      .toEqual({ ok: false, state: poorInSalt, error: 'gold' });

    const richInSalt: GameState = { ...leftUstav.state, locationId: pepelRep.locationId, gold: 500 };
    expect(quoteOathForGame(richInSalt, pepelRep.npcId)).toEqual({
      ok: true, action: 'enter', cost: 500, next: { factionId: 'pepel', hasSworn: true },
    });
    const joinedPepel = applyOath(richInSalt, pepelRep.npcId, { action: 'enter', factionId: 'pepel' });
    expect(joinedPepel.ok).toBe(true);
    expect(joinedPepel.state.gold).toBe(0);
    expect(joinedPepel.state.character.faction).toBe('pepel');
    expect(joinedPepel.state.character.hasSworn).toBe(true);
  });

  it('hasSworn сохраняется после выхода и делает повторный вход платным', () => {
    const rep = repOf('ustav');
    const member = fullState('ustav', { locationId: rep.locationId, gold: 500 });
    const left = applyOath(member, rep.npcId, { action: 'exit' });
    expect(left.ok).toBe(true);
    expect(left.state.character.hasSworn).toBe(true);
    expect(left.state.character.faction).toBeNull();
    // Нейтрал со стажем: вход уже платный.
    expect(quoteOathForGame({ ...left.state, gold: 0 }, rep.npcId)).toEqual({ ok: false, reason: 'gold' });
    expect(quoteOathForGame({ ...left.state, gold: 500 }, rep.npcId)).toEqual({
      ok: true, action: 'enter', cost: 500, next: { factionId: 'ustav', hasSworn: true },
    });
  });
});

describe('защита от повторного клика и устаревшего подтверждения', () => {
  it('старое подтверждение входа после вступления не превращается в выход', () => {
    const rep = repOf('ustav');
    const neutral = fullState(null, { locationId: rep.locationId, gold: 1000 });
    const enterIntent: OathIntent = { action: 'enter', factionId: 'ustav' };
    const entered = applyOath(neutral, rep.npcId, enterIntent);
    expect(entered.ok).toBe(true);
    expect(entered.state.character.faction).toBe('ustav');
    expect(entered.state.gold).toBe(1000);

    const repeated = applyOath(entered.state, rep.npcId, enterIntent);
    expect(repeated.ok).toBe(false);
    expect(repeated.error).toBe('intent');
    expect(repeated.state).toBe(entered.state);
    expect(repeated.state.character.faction).toBe('ustav');
    expect(repeated.state.character.hasSworn).toBe(true);
    expect(repeated.state.gold).toBe(1000);

    // Без intent действие определяется текущим состоянием — это уже осознанный выход.
    const explicitExit = applyOath(entered.state, rep.npcId);
    expect(explicitExit.ok).toBe(true);
    expect(explicitExit.state.character.faction).toBeNull();
    expect(explicitExit.state.gold).toBe(500);
    expect(entered.state.character.faction).toBe('ustav');
  });

  it('повторный клик входа при нехватке 500 крышек тоже не меняет героя', () => {
    const rep = repOf('ustav');
    // У нового героя 0 крышек: на выход их заведомо не хватает.
    const neutral = fullState(null, { locationId: rep.locationId, gold: 0 });
    const enterIntent: OathIntent = { action: 'enter', factionId: 'ustav' };
    const entered = applyOath(neutral, rep.npcId, enterIntent);
    expect(entered.ok).toBe(true);
    const repeated = applyOath(entered.state, rep.npcId, enterIntent);
    expect(repeated.ok).toBe(false);
    // Действие уже другое (выход), поэтому отказ — intent, а не gold.
    expect(repeated.error).toBe('intent');
    expect(repeated.state).toBe(entered.state);
    expect(repeated.state.character.faction).toBe('ustav');
    expect(repeated.state.gold).toBe(0);
  });

  it('старое подтверждение выхода после выхода не списывает крышки повторно', () => {
    const rep = repOf('ustav');
    const member = fullState('ustav', { locationId: rep.locationId, gold: 1000 });
    const exitIntent: OathIntent = { action: 'exit', factionId: 'ustav' };
    const left = applyOath(member, rep.npcId, exitIntent);
    expect(left.ok).toBe(true);
    expect(left.state.character.faction).toBeNull();
    expect(left.state.character.hasSworn).toBe(true);
    expect(left.state.gold).toBe(500);

    const repeated = applyOath(left.state, rep.npcId, exitIntent);
    expect(repeated.ok).toBe(false);
    expect(repeated.error).toBe('intent');
    expect(repeated.state).toBe(left.state);
    expect(repeated.state.character.faction).toBeNull();
    expect(repeated.state.gold).toBe(500);
  });

  it('intent с чужой фракцией или чужим действием отклоняется без изменений', () => {
    const rep = repOf('ustav');
    const neutral = fullState(null, { locationId: rep.locationId, gold: 1000 });
    const wrongTarget = applyOath(neutral, rep.npcId, { action: 'enter', factionId: 'pepel' });
    expect(wrongTarget.ok).toBe(false);
    expect(wrongTarget.error).toBe('intent');
    expect(wrongTarget.state).toBe(neutral);
    expect(wrongTarget.state.character.faction).toBeNull();
    expect(wrongTarget.state.gold).toBe(1000);

    // У своего представителя «вступить в другую фракцию» нельзя: доступен только выход.
    const member = fullState('ustav', { locationId: rep.locationId, gold: 1000 });
    const wrongAction = applyOath(member, rep.npcId, { action: 'enter', factionId: 'pepel' });
    expect(wrongAction.ok).toBe(false);
    expect(wrongAction.error).toBe('intent');
    expect(wrongAction.state).toBe(member);
    expect(wrongAction.state.character.faction).toBe('ustav');
    expect(wrongAction.state.gold).toBe(1000);
  });

  it('intent без factionId разрешён; выход принимает и текущую фракцию, и null', () => {
    const rep = repOf('ustav');
    const neutral = fullState(null, { locationId: rep.locationId, gold: 0 });
    const entered = applyOath(neutral, rep.npcId, { action: 'enter' });
    expect(entered.ok).toBe(true);
    expect(entered.state.character.faction).toBe('ustav');

    const left = applyOath({ ...entered.state, gold: 500 }, rep.npcId, { action: 'exit', factionId: 'ustav' });
    expect(left.ok).toBe(true);
    expect(left.state.character.faction).toBeNull();
    expect(left.state.gold).toBe(0);

    const leftNull = applyOath({ ...entered.state, gold: 500 }, rep.npcId, { action: 'exit', factionId: null });
    expect(leftNull.ok).toBe(true);
    expect(leftNull.state.character.faction).toBeNull();
    expect(leftNull.state.gold).toBe(0);
  });

  it('отказ по intent не списывает крышки даже при достатке', () => {
    const rep = repOf('ustav');
    const member = fullState('ustav', { locationId: rep.locationId, gold: 1000 });
    const staleEnter: OathIntent = { action: 'enter', factionId: 'ustav' };
    const refused = applyOath(member, rep.npcId, staleEnter);
    expect(refused).toEqual({ ok: false, state: member, error: 'intent' });
    expect(member.character.faction).toBe('ustav');
    expect(member.gold).toBe(1000);
  });
});

describe('бонусы, hp/spirit и неизменность героя', () => {
  it('stats и freePoints не меняются ни при входе, ни при выходе', () => {
    const rep = repOf('ustav');
    const start = spendStatPoint(fullState(null, { locationId: rep.locationId, gold: 500 }), 'strength');
    const spentStats = { ...start.character.stats };
    expect(start.character.stats.strength).toBe(6);
    expect(start.character.freePoints).toBe(2);
    const startSnapshot = structuredClone(start);
    const frozenStart = deepFreeze(structuredClone(start));

    const entered = applyOath(frozenStart, rep.npcId, { action: 'enter', factionId: 'ustav' });
    expect(entered.ok).toBe(true);
    expect(entered.state.character.stats).toEqual(spentStats);
    expect(entered.state.character.freePoints).toBe(2);
    // Вложенное очко и база не тронуты; бонус Устава был только в производных.
    expect(entered.state.character.stats).toEqual(frozenStart.character.stats);
    // 6 (база) + 1 (пистолет) + 1 (Устав) = 8 силы → 40 + 32 + 132 + 10 = 214 HP.
    expect(recalcDerived(entered.state.character, entered.state.equipment).maxHp).toBe(214);
    // Без Устава: 6 (база) + 1 (пистолет) = 7 силы → 40 + 28 + 132 = 200 HP.
    expect(recalcDerived(frozenStart.character, frozenStart.equipment).maxHp).toBe(200);
    expect(start).toEqual(startSnapshot);

    const enteredSnapshot = structuredClone(entered.state);
    const exited = applyOath(entered.state, rep.npcId, { action: 'exit', factionId: null });
    expect(exited.ok).toBe(true);
    expect(exited.state.character.stats).toEqual(spentStats);
    expect(exited.state.character.freePoints).toBe(2);
    expect(exited.state.character.faction).toBeNull();
    expect(exited.state.character.hasSworn).toBe(true);
    // После выхода — в точности нейтральный расчёт: 7 силы → 40 + 28 + 132 = 200 HP.
    expect(recalcDerived(exited.state.character, exited.state.equipment).maxHp).toBe(200);
    expect(entered.state).toEqual(enteredSnapshot);
  });

  it('recalcDerived: бонусы входят при входе, снимаются при выходе и не накапливаются', () => {
    for (const expected of EXPECTED_REPS) {
      const rep = repOf(expected.factionId);
      const neutral = fullState(null, { locationId: rep.locationId, gold: 0 });
      const neutralDerived = recalcDerived(neutral.character, neutral.equipment);
      const neutralStats = { ...neutral.character.stats };

      const entered = applyOath(neutral, rep.npcId, { action: 'enter', factionId: expected.factionId });
      expect(entered.ok).toBe(true);
      const memberDerived = recalcDerived(entered.state.character, entered.state.equipment);
      // Расчёт совпадает с эталонным героем этой фракции.
      const reference = fullState(expected.factionId, { locationId: rep.locationId, gold: 0 });
      expect(memberDerived).toEqual(recalcDerived(reference.character, reference.equipment));
      // Членство в каждой из пяти фракций реально меняет производные характеристики.
      expect(memberDerived).not.toEqual(neutralDerived);
      expect(entered.state.character.stats).toEqual(neutralStats);

      const exited = applyOath({ ...entered.state, gold: 500 }, rep.npcId, { action: 'exit', factionId: null });
      expect(exited.ok).toBe(true);
      // Бонус не остался и не удвоился: после выхода расчёт равен нейтральному.
      expect(recalcDerived(exited.state.character, exited.state.equipment)).toEqual(neutralDerived);
      expect(exited.state.character.stats).toEqual(neutralStats);

      const reentered = applyOath({ ...exited.state, gold: 500 }, rep.npcId, { action: 'enter', factionId: expected.factionId });
      expect(reentered.ok).toBe(true);
      // Повторный вход даёт тот же расчёт, что и первый (без накопления).
      expect(recalcDerived(reentered.state.character, reentered.state.equipment)).toEqual(memberDerived);
    }
  });

  it('явные максимумы 11 уровня: нейтрал 196/30, Устав 210/30, Контур 196/34', () => {
    const neutral = fullState(null);
    expect(recalcDerived(neutral.character, neutral.equipment)).toMatchObject({ maxHp: 196, maxSpirit: 30 });
    const ustavMember = fullState('ustav');
    expect(recalcDerived(ustavMember.character, ustavMember.equipment)).toMatchObject({ maxHp: 210, maxSpirit: 30 });
    const konturMember = fullState('kontur');
    expect(recalcDerived(konturMember.character, konturMember.equipment)).toMatchObject({ maxHp: 196, maxSpirit: 34 });
  });

  it('выход ограничивает hp/spirit новыми максимумами, вход — не увеличивает', () => {
    const ustavRep = repOf('ustav');
    const ustavMember = fullState('ustav', { locationId: ustavRep.locationId, gold: 500 });
    expect(ustavMember.character.hp).toBe(210);
    expect(ustavMember.character.spirit).toBe(30);
    const leftUstav = applyOath(ustavMember, ustavRep.npcId, { action: 'exit' });
    expect(leftUstav.ok).toBe(true);
    expect(leftUstav.state.character.faction).toBeNull();
    expect(leftUstav.state.character.hp).toBe(196);
    expect(leftUstav.state.character.hp)
      .toBe(recalcDerived(leftUstav.state.character, leftUstav.state.equipment).maxHp);
    expect(leftUstav.state.character.spirit).toBe(30);

    // Анархия: +1 сила даёт 200 HP; после выхода — 196.
    const anarhiyaRep = repOf('anarhiya');
    const anarhiyaMember = fullState('anarhiya', { locationId: anarhiyaRep.locationId, gold: 500 });
    expect(anarhiyaMember.character.hp).toBe(200);
    const leftAnarhiya = applyOath(anarhiyaMember, anarhiyaRep.npcId, { action: 'exit' });
    expect(leftAnarhiya.ok).toBe(true);
    expect(leftAnarhiya.state.character.hp).toBe(196);

    // Контур: +2 заряда дают максимум 34; после выхода заряд ограничен 30.
    const konturRep = repOf('kontur');
    const konturMember = fullState('kontur', { locationId: konturRep.locationId, gold: 500 });
    expect(konturMember.character.spirit).toBe(34);
    const leftKontur = applyOath(konturMember, konturRep.npcId, { action: 'exit' });
    expect(leftKontur.ok).toBe(true);
    expect(leftKontur.state.character.spirit).toBe(30);
    expect(leftKontur.state.character.hp).toBe(196);

    // Раненый герой не «лечится» выходом: значение ниже нового максимума сохраняется.
    const hurt: GameState = {
      ...ustavMember,
      character: { ...ustavMember.character, hp: 150, spirit: 12 },
    };
    const leftHurt = applyOath(hurt, ustavRep.npcId, { action: 'exit' });
    expect(leftHurt.ok).toBe(true);
    expect(leftHurt.state.character.hp).toBe(150);
    expect(leftHurt.state.character.spirit).toBe(12);

    // Вход не увеличивает текущие hp/spirit, хотя максимум растёт.
    const neutralAtUstav = fullState(null, { locationId: ustavRep.locationId, gold: 0 });
    expect(neutralAtUstav.character.hp).toBe(196);
    const enteredUstav = applyOath(neutralAtUstav, ustavRep.npcId, { action: 'enter', factionId: 'ustav' });
    expect(enteredUstav.ok).toBe(true);
    expect(enteredUstav.state.character.hp).toBe(196); // максимум стал 210, но текущее HP не выросло
    expect(enteredUstav.state.character.spirit).toBe(30);
    expect(recalcDerived(enteredUstav.state.character, enteredUstav.state.equipment).maxHp).toBe(210);

    const neutralAtKontur = fullState(null, { locationId: konturRep.locationId, gold: 0 });
    const enteredKontur = applyOath(neutralAtKontur, konturRep.npcId, { action: 'enter', factionId: 'kontur' });
    expect(enteredKontur.ok).toBe(true);
    expect(enteredKontur.state.character.spirit).toBe(30); // максимум стал 34, но заряд не вырос
    expect(enteredKontur.state.character.hp).toBe(196);

    // Раненый герой при входе сохраняет свои текущие hp/spirit.
    const baseNeutral = fullState(null, { locationId: ustavRep.locationId, gold: 0 });
    const wounded: GameState = {
      ...baseNeutral,
      character: { ...baseNeutral.character, hp: 100, spirit: 10 },
    };
    const enteredWounded = applyOath(wounded, ustavRep.npcId, { action: 'enter', factionId: 'ustav' });
    expect(enteredWounded.ok).toBe(true);
    expect(enteredWounded.state.character.hp).toBe(100);
    expect(enteredWounded.state.character.spirit).toBe(10);
  });

  it('после выхода герой нейтрален без бонусов; нейтрал может не присягать вовсе', () => {
    const pepelRep = repOf('pepel');
    const neutral = fullState(null, { locationId: pepelRep.locationId });
    expect(neutral.character.faction).toBeNull();
    expect(recalcDerived(neutral.character, neutral.equipment).critChance).toBeCloseTo(0.07);

    const member = fullState('pepel', { locationId: pepelRep.locationId, gold: 500 });
    expect(recalcDerived(member.character, member.equipment).critChance).toBeCloseTo(0.22);
    const left = applyOath(member, pepelRep.npcId, { action: 'exit' });
    expect(left.ok).toBe(true);
    expect(left.state.character.faction).toBeNull();
    expect(left.state.character.hasSworn).toBe(true);
    // Бонус Пепла снят: крит снова 7%, а расчёт совпадает с нейтральным эталоном.
    expect(recalcDerived(left.state.character, left.state.equipment).critChance).toBeCloseTo(0.07);
    expect(recalcDerived(left.state.character, left.state.equipment))
      .toEqual(recalcDerived(neutral.character, neutral.equipment));
    // Нейтрал у представителя снова получает предложение входа (уже платное).
    expect(quoteOathForGame({ ...left.state, gold: 500 }, pepelRep.npcId)).toEqual({
      ok: true, action: 'enter', cost: 500, next: { factionId: 'pepel', hasSworn: true },
    });
  });
});
