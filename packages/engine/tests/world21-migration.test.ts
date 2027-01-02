// #21: тесты движка переноса v3→v4 (опыт, Контур, места/допуски, старый переход, отложенное
// переселение при активном старом бое/походе, смерть, validateWorldSave).
// Миграция импортируется напрямую из src, как и остальные world21-тесты; публичный экспорт — в world21/index.ts.
import { describe, expect, it, vi } from 'vitest';
import {
  DUNGEON_BY_ID,
  LOCATIONS as LEGACY_LOCATIONS,
  WORLD21_LOCATION_BY_ID,
  worldExpForLevel,
  type BattleState,
  type GameState,
  type InventoryItem,
  type WorldPermit,
} from '@urba/shared';
import {
  applyDefeatWithXp,
  createBattle,
  createInitialState,
  createStageAInitialState,
  createWorldInitialState,
  enterDungeon,
  expForLevel,
  startTravel,
} from '@urba/engine';
import {
  migrateV3ToV4,
  validateWorldSave,
  worldCompleteLegacyActivity,
  worldLegacyTravelDestination,
  worldMigrationPlace,
  type WorldMigrationReport,
} from '../src/world21/migration';

// ---------- Общие помощники ----------

const NOW = 1_700_000_000_000;
const OLD_MAX_LEVEL = 20;
const expectedSeed = (NOW ^ 0x51ed270b) >>> 0;

type Faction = GameState['character']['faction'];

const OSTROG = ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest'];
const SALT = ['loc_salt_tract', 'loc_salt', 'loc_chem_floodplain', 'loc_glass_waste'];
const KUZNYA = ['loc_slag_hills', 'loc_kuznya', 'loc_rust_field', 'loc_pit'];
/** 13 старых локаций: 4 Острога + Пепелище + 4 Соли + 4 Кузни. */
const ALL_OLD = [...OSTROG, 'loc_ashfield', ...SALT, ...KUZNYA];

/** Подтверждённое v3-сохранение через createStageAInitialState с заданными полями. */
function makeV3(
  locationId: string,
  level: number,
  exp = 0,
  faction: Faction = null,
  hasSworn = false,
): GameState {
  const base = createStageAInitialState('Мигрант', 2, NOW);
  return {
    ...base,
    locationId,
    travel: null,
    dungeon: null,
    battle: null,
    character: { ...base.character, level, exp, faction, hasSworn },
  };
}

/** Независимая модель таблицы «место + уровень» из решения автора. */
function expectedPlace(locationId: string, level: number): { locationId: string; permits: WorldPermit[] } {
  if (locationId === 'loc_ashfield') return { locationId: 'loc_dump', permits: [] };
  if (OSTROG.includes(locationId)) return { locationId, permits: [] };
  if (SALT.includes(locationId)) {
    return level >= 10
      ? { locationId, permits: ['salt'] }
      : { locationId: 'loc_shelter12', permits: [] };
  }
  if (KUZNYA.includes(locationId)) {
    return level >= 20
      ? { locationId, permits: ['salt', 'kuznya'] }
      : { locationId: 'loc_shelter12', permits: [] };
  }
  throw new Error(`Неизвестная старая локация в тесте: ${locationId}`);
}

/** Независимая модель поправок старого перехода до проверки уровня. */
function expectedTravelTarget(fromId: string, toId: string): string {
  if (toId === 'loc_ashfield' && fromId === 'loc_dump') return 'loc_dump';
  if (toId === 'loc_ashfield' && fromId === 'loc_salt_tract') return 'loc_salt_tract';
  return toId;
}

/** Уровень, при котором цель перехода остаётся в своём регионе. */
function suitableLevel(target: string): number {
  if (SALT.includes(target)) return 10;
  if (KUZNYA.includes(target)) return 20;
  return 15;
}

/** Уровень ниже минимума региона цели (для Острога минимум 1 — остаётся 9). */
function belowMinLevel(target: string): number {
  if (SALT.includes(target)) return 9;
  if (KUZNYA.includes(target)) return 19;
  return 9;
}

/** Все 26 ориентированных рёбер старого графа (13 дорог × 2). */
function legacyDirections(): { fromId: string; toId: string }[] {
  const directions: { fromId: string; toId: string }[] = [];
  for (const location of LEGACY_LOCATIONS) {
    for (const neighbor of location.neighbors) {
      directions.push({ fromId: location.id, toId: neighbor.id });
    }
  }
  return directions;
}

/** Успешная миграция с проверкой контракта результата. */
function migrated(raw: GameState, now = NOW): { state: GameState; report: WorldMigrationReport } {
  const result = migrateV3ToV4(raw, now);
  expect(result.error).toBeUndefined();
  expect(result.state).not.toBeNull();
  expect(result.report).toBeDefined();
  return {
    state: result.state as GameState,
    report: result.report as WorldMigrationReport,
  };
}

/** Неуспешная миграция: state null, report нет, ошибка — строка; исключений быть не должно. */
function failed(raw: unknown, now = NOW): string {
  const result = migrateV3ToV4(raw, now);
  expect(result.state).toBeNull();
  expect(result.report).toBeUndefined();
  expect(typeof result.error).toBe('string');
  const error = result.error ?? '';
  expect(error.length).toBeGreaterThan(0);
  return error;
}

/** Старый полевой бой с «Псиоником-Владыкой» (старый en_boss_psionic уровня 4), с фазой/HP/логом. */
function seasonedFieldBattle(state: GameState): GameState {
  const base = createBattle(state, 'en_boss_psionic', 42);
  const battle: BattleState = {
    ...base,
    turn: 6,
    bossPhase: 2,
    player: { ...base.player, hp: 33, spirit: 7 },
    enemy: { ...base.enemy, hp: 77 },
    log: [...base.log, { id: base.log.length + 1, turn: 6, text: 'Проверочная запись боя.', tone: 'damage' }],
    history: [
      {
        playerAttackZones: [1, 2],
        playerDefenseZones: [3, 4],
        enemyAttackZones: [2, 2],
        enemyDefenseZones: [1, 4],
      },
    ],
  };
  return { ...state, battle, battleSource: 'location' };
}

/** Старый поход с сохранённой позицией; при необходимости — с боем внутри. */
function addDungeon(state: GameState, dungeonId: string, battleEnemyId?: string): GameState {
  let next = enterDungeon(state, dungeonId, 4242, NOW);
  next = {
    ...next,
    dungeon: {
      ...next.dungeon!,
      floor: 1,
      roomIndex: 2,
      resolved: ['f0r0', 'f0r1', 'f0r2', 'f0r3', 'f1r0', 'f1r1'],
    },
  };
  if (battleEnemyId) {
    const battle = createBattle(next, battleEnemyId, 77);
    next = { ...next, battle, battleSource: 'dungeon' };
  }
  return next;
}

function withRawTravel(state: GameState, travel: unknown): GameState {
  return { ...state, travel: travel as GameState['travel'] };
}

/** Копия сохранения (JSON) с мутацией для проверки validateWorldSave. */
function brokenSave(base: GameState, mutate: (raw: Record<string, unknown>) => void): unknown {
  const raw = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
  mutate(raw);
  return raw;
}

/** Копия отложенного сохранения с мутацией pendingRelocation. */
function corruptPending(state: GameState, mutate: (pending: Record<string, unknown>) => void): GameState {
  const raw = JSON.parse(JSON.stringify(state)) as GameState;
  mutate(raw.migration!.pendingRelocation as unknown as Record<string, unknown>);
  return raw;
}

/** Богатое v3-сохранение для проверки сохранности всех полей. */
function richV3(): GameState {
  const base = makeV3('loc_salt', 15, 300, 'pepel', true);
  const weapon = base.equipment.weapon!;
  const potion = base.inventory[0];
  const upgraded: InventoryItem = { ...weapon, id: `${weapon.id}_plus`, uid: 'it_upg_7', durability: 2 };
  const counted = { ...potion, uid: 'it_count_3', count: 3 } as InventoryItem & { count: number };
  return {
    ...base,
    character: {
      ...base.character,
      name: 'Хранительница',
      avatarIndex: 4,
      level: 15,
      exp: 300,
      stats: { strength: 11, dexterity: 7, intuition: 5, intelligence: 4 },
      freePoints: 6,
      hp: 57,
      spirit: 19,
      hpUpdatedAt: 5555,
      faction: 'pepel',
      hasSworn: true,
    },
    gold: 1234,
    inventory: [upgraded, counted],
    equipment: {
      weapon: { ...weapon, uid: 'it_wpn_1', durability: 3 },
      chest: { ...base.equipment.chest!, uid: 'it_chest_2' },
    },
    quests: [
      { id: 'qst_raiders', status: 'active', progress: 2 },
      { id: 'qst_serum', status: 'completed', progress: 1 },
      { id: 'qst_visit_medic', status: 'rewarded', progress: 1 },
      { id: 'qst_cargo', status: 'active', progress: 0, marks: ['obj_glass_post'] },
      { id: 'qst_water_seal', status: 'completed', progress: 1 },
    ],
    settings: { sound: false, battleTutorialDone: true },
    battleSource: 'location',
  };
}

// ---------- Таблица мест и поправки перехода ----------

describe('#21 · миграция: таблица мест и старый переход', () => {
  it('13 старых локаций при уровнях 1, 9, 10, 19, 20: итоговая локация, допуски, visited', () => {
    expect(ALL_OLD).toHaveLength(13);
    expect(new Set(ALL_OLD).size).toBe(13);
    const levels = [1, 9, 10, 19, 20];
    for (const locationId of ALL_OLD) {
      for (const level of levels) {
        const raw = makeV3(locationId, level, 0);
        const before = JSON.stringify(raw);
        const { state, report } = migrated(raw);
        const expected = expectedPlace(locationId, level);
        expect(report, `${locationId} L${level}`).toMatchObject({
          fromLocationId: locationId,
          toLocationId: expected.locationId,
          deferred: false,
          travelCompleted: false,
          permits: expected.permits,
          level,
          expBefore: 0,
          expAfter: 0,
          factionBefore: null,
          factionAfter: null,
          konturRemoved: false,
        });
        expect(report.travelToId, `${locationId} L${level}`).toBeUndefined();
        expect(state.locationId, `${locationId} L${level}`).toBe(expected.locationId);
        expect(state.travel).toBeNull();
        expect(state.dungeon).toBeNull();
        expect(state.battle).toBeNull();
        expect(state.world, `${locationId} L${level}`).toEqual({
          schema: 1,
          seed: expectedSeed,
          serial: 0,
          rewardSerial: 0,
          visited: [expected.locationId],
          permits: expected.permits,
          encounters: {},
        });
        expect(state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
        expect(state.pendingRewards).toEqual([]);
        expect(state.version).toBe(4);
        expect(state.savedAt).toBe(NOW);
        expect(validateWorldSave(state), `${locationId} L${level}`).toBe(true);
        expect(JSON.stringify(raw), `${locationId} L${level}: вход не мутирован`).toBe(before);
      }
    }
  });

  it('Пепелище: ashfield → dump без допусков; визит в Пепелище и старые 12 локаций не засчитываются', () => {
    const { state, report } = migrated(makeV3('loc_ashfield', 20, 0));
    expect(report).toMatchObject({ fromLocationId: 'loc_ashfield', toLocationId: 'loc_dump', permits: [], deferred: false });
    expect(state.locationId).toBe('loc_dump');
    expect(state.world!.visited).toEqual(['loc_dump']);
    expect(state.world!.visited).not.toContain('loc_ashfield');
    expect(state.world!.permits).toEqual([]);
    expect(notesOf(report).join(' ')).toMatch(/Пепелище не засчитано/);

    // Историю визитов не выдумываем: в visited только фактическая итоговая точка.
    const salt = migrated(makeV3('loc_salt', 20, 0)).state;
    expect(salt.world!.visited).toEqual(['loc_salt']);
    expect(salt.world!.visited).not.toContain('loc_dead_forest');
    expect(salt.world!.visited).not.toContain('loc_shelter12');
    const kuz = migrated(makeV3('loc_kuznya', 20, 0)).state;
    expect(kuz.world!.visited).toEqual(['loc_kuznya']);
    expect(kuz.world!.permits).toEqual(['salt', 'kuznya']);
  });

  it('границы минимумов: Соль 9/10, Кузня 19/20, уровень выше диапазона не мешает; helper таблицы', () => {
    const cases: [string, number, string, WorldPermit[]][] = [
      ['loc_ashfield', 1, 'loc_dump', []],
      ['loc_shelter12', 20, 'loc_shelter12', []],
      ['loc_dump', 20, 'loc_dump', []],
      ['loc_old_city_ruins', 20, 'loc_old_city_ruins', []],
      ['loc_dead_forest', 20, 'loc_dead_forest', []],
      ['loc_salt_tract', 9, 'loc_shelter12', []],
      ['loc_salt_tract', 10, 'loc_salt_tract', ['salt']],
      ['loc_salt', 9, 'loc_shelter12', []],
      ['loc_salt', 10, 'loc_salt', ['salt']],
      ['loc_chem_floodplain', 9, 'loc_shelter12', []],
      ['loc_chem_floodplain', 10, 'loc_chem_floodplain', ['salt']],
      ['loc_glass_waste', 9, 'loc_shelter12', []],
      ['loc_glass_waste', 10, 'loc_glass_waste', ['salt']],
      ['loc_slag_hills', 19, 'loc_shelter12', []],
      ['loc_slag_hills', 20, 'loc_slag_hills', ['salt', 'kuznya']],
      ['loc_kuznya', 19, 'loc_shelter12', []],
      ['loc_kuznya', 20, 'loc_kuznya', ['salt', 'kuznya']],
      ['loc_rust_field', 19, 'loc_shelter12', []],
      ['loc_rust_field', 20, 'loc_rust_field', ['salt', 'kuznya']],
      ['loc_pit', 19, 'loc_shelter12', []],
      ['loc_pit', 20, 'loc_pit', ['salt', 'kuznya']],
      // Выше диапазона региона: остаётся/возвращается, допуски — только по месту.
      ['loc_salt', 30, 'loc_salt', ['salt']],
      ['loc_glass_waste', 30, 'loc_glass_waste', ['salt']],
      ['loc_kuznya', 30, 'loc_kuznya', ['salt', 'kuznya']],
      ['loc_pit', 30, 'loc_pit', ['salt', 'kuznya']],
    ];
    for (const [locationId, level, target, permits] of cases) {
      expect(worldMigrationPlace(locationId, level), `${locationId} L${level}`).toEqual({ locationId: target, permits });
    }
    expect(worldMigrationPlace('loc_unknown', 10)).toBeNull();
    expect(worldMigrationPlace('loc_salt_new', 10)).toBeNull();
  });

  it('поправки старого перехода на Пепелище (helper): только dump и salt_tract остаются на месте', () => {
    expect(worldLegacyTravelDestination('loc_dump', 'loc_ashfield')).toBe('loc_dump');
    expect(worldLegacyTravelDestination('loc_salt_tract', 'loc_ashfield')).toBe('loc_salt_tract');
    expect(worldLegacyTravelDestination('loc_shelter12', 'loc_ashfield')).toBeNull();
    expect(worldLegacyTravelDestination('loc_salt', 'loc_ashfield')).toBeNull();
    expect(worldLegacyTravelDestination('loc_dump', 'loc_salt')).toBe('loc_salt');
    expect(worldLegacyTravelDestination('loc_ashfield', 'loc_dump')).toBe('loc_dump');
    expect(worldLegacyTravelDestination('loc_ashfield', 'loc_salt_tract')).toBe('loc_salt_tract');
  });

  it('все 26 старых направлений при подходящем уровне: переход завершён, цель и допуски верные', () => {
    const directions = legacyDirections();
    expect(directions).toHaveLength(26);
    expect(new Set(directions.map((d) => [d.fromId, d.toId].sort().join(' ↔ '))).size).toBe(13);
    for (const { fromId, toId } of directions) {
      const mappedTarget = expectedTravelTarget(fromId, toId);
      const level = suitableLevel(mappedTarget);
      const raw = startTravel(makeV3(fromId, level, 0), toId, NOW);
      const before = JSON.stringify(raw);
      const { state, report } = migrated(raw);
      const expected = expectedPlace(mappedTarget, level);
      const label = `${fromId} → ${toId} (L${level})`;
      expect(report, label).toMatchObject({
        fromLocationId: fromId,
        toLocationId: expected.locationId,
        deferred: false,
        travelCompleted: true,
        travelToId: toId,
        permits: expected.permits,
        level,
      });
      expect(state.locationId, label).toBe(expected.locationId);
      expect(WORLD21_LOCATION_BY_ID[expected.locationId], label).toBeTruthy();
      expect(state.travel, label).toBeNull();
      expect(state.world!.visited, label).toEqual([expected.locationId]);
      expect(state.world!.permits, label).toEqual(expected.permits);
      expect(state.migration, label).toEqual({ sourceVersion: 3, migratedAt: NOW });
      expect(validateWorldSave(state), label).toBe(true);
      expect(JSON.stringify(raw), `${label}: вход не мутирован`).toBe(before);
    }
  });

  it('все 26 старых направлений при уровне ниже минимума: Соль/Кузня → Убежище без допусков', () => {
    const directions = legacyDirections();
    expect(directions).toHaveLength(26);
    for (const { fromId, toId } of directions) {
      const mappedTarget = expectedTravelTarget(fromId, toId);
      const level = belowMinLevel(mappedTarget);
      const raw = startTravel(makeV3(fromId, level, 0), toId, NOW);
      const { state, report } = migrated(raw);
      const expected = expectedPlace(mappedTarget, level);
      const label = `${fromId} → ${toId} (L${level})`;
      expect(report, label).toMatchObject({
        fromLocationId: fromId,
        toLocationId: expected.locationId,
        deferred: false,
        travelCompleted: true,
        travelToId: toId,
        permits: expected.permits,
      });
      expect(state.locationId, label).toBe(expected.locationId);
      expect(state.world!.visited, label).toEqual([expected.locationId]);
      expect(state.world!.permits, label).toEqual(expected.permits);
      expect(state.travel, label).toBeNull();
      expect(validateWorldSave(state), label).toBe(true);
    }
    // Явно: Соль и Кузня ниже минимума дают Убежище, а не старую локацию.
    expect(migrated(startTravel(makeV3('loc_salt', 9, 0), 'loc_salt_tract', NOW)).report).toMatchObject({
      toLocationId: 'loc_shelter12',
      permits: [],
    });
    expect(migrated(startTravel(makeV3('loc_kuznya', 19, 0), 'loc_slag_hills', NOW)).report).toMatchObject({
      toLocationId: 'loc_shelter12',
      permits: [],
    });
  });

  it('поправка автора: dump → ashfield остаётся на Свалке', () => {
    const raw = startTravel(makeV3('loc_dump', 15, 0), 'loc_ashfield', NOW);
    const { state, report } = migrated(raw);
    expect(report).toMatchObject({
      fromLocationId: 'loc_dump',
      toLocationId: 'loc_dump',
      travelCompleted: true,
      travelToId: 'loc_ashfield',
      permits: [],
    });
    expect(state.locationId).toBe('loc_dump');
    expect(state.world!.visited).toEqual(['loc_dump']);
    expect(state.world!.permits).toEqual([]);
    expect(state.travel).toBeNull();
    expect(notesOf(report).join(' ')).toMatch(/остаётся на Свалке/);
  });

  it('поправка автора: salt_tract → ashfield остаётся на Соляном тракте с допуском Соли', () => {
    for (const level of [10, 15, 20]) {
      const raw = startTravel(makeV3('loc_salt_tract', level, 0), 'loc_ashfield', NOW);
      const { state, report } = migrated(raw);
      expect(report, `L${level}`).toMatchObject({
        fromLocationId: 'loc_salt_tract',
        toLocationId: 'loc_salt_tract',
        travelCompleted: true,
        travelToId: 'loc_ashfield',
        permits: ['salt'],
      });
      expect(state.locationId, `L${level}`).toBe('loc_salt_tract');
      expect(state.world!.visited, `L${level}`).toEqual(['loc_salt_tract']);
      expect(state.world!.permits, `L${level}`).toEqual(['salt']);
      expect(state.world!.visited).not.toContain('loc_dump');
      expect(state.world!.visited).not.toContain('loc_ashfield');
      expect(notesOf(report).join(' ')).toMatch(/Соляном тракте/);
    }
    // Ниже минимума Соли: таблица места отправляет в Убежище без допусков.
    const low = migrated(startTravel(makeV3('loc_salt_tract', 9, 0), 'loc_ashfield', NOW));
    expect(low.report).toMatchObject({
      fromLocationId: 'loc_salt_tract',
      toLocationId: 'loc_shelter12',
      travelCompleted: true,
      travelToId: 'loc_ashfield',
      permits: [],
    });
    expect(low.state.locationId).toBe('loc_shelter12');
    expect(low.state.world!.visited).toEqual(['loc_shelter12']);
    expect(low.state.world!.permits).toEqual([]);
  });

  it('ashfield → dump и ashfield → salt_tract: переход в назначение, Пепелище не засчитано', () => {
    const toDump = migrated(startTravel(makeV3('loc_ashfield', 15, 0), 'loc_dump', NOW));
    expect(toDump.report).toMatchObject({ fromLocationId: 'loc_ashfield', toLocationId: 'loc_dump', travelToId: 'loc_dump' });
    expect(toDump.state.locationId).toBe('loc_dump');
    expect(toDump.state.world!.visited).toEqual(['loc_dump']);
    expect(toDump.state.world!.permits).toEqual([]);

    const toSalt = migrated(startTravel(makeV3('loc_ashfield', 10, 0), 'loc_salt_tract', NOW));
    expect(toSalt.report).toMatchObject({
      fromLocationId: 'loc_ashfield',
      toLocationId: 'loc_salt_tract',
      travelToId: 'loc_salt_tract',
      permits: ['salt'],
    });
    expect(toSalt.state.locationId).toBe('loc_salt_tract');
    expect(toSalt.state.world!.visited).toEqual(['loc_salt_tract']);
    expect(toSalt.state.world!.permits).toEqual(['salt']);

    // Уровень 9: цель сама по себе Соль, поэтому таблица отправляет в Убежище без допусков.
    const low = migrated(startTravel(makeV3('loc_ashfield', 9, 0), 'loc_salt_tract', NOW));
    expect(low.report).toMatchObject({
      fromLocationId: 'loc_ashfield',
      toLocationId: 'loc_shelter12',
      travelToId: 'loc_salt_tract',
      permits: [],
    });
    expect(low.state.locationId).toBe('loc_shelter12');
    expect(low.state.world!.visited).toEqual(['loc_shelter12']);
    expect(low.state.world!.permits).toEqual([]);
  });

  it('старый переход: повреждённый fromId, несуществующее ребро, неизвестный узел, нечисловой таймер → ошибка', () => {
    // fromId не совпадает с текущей локацией (ребро при этом есть).
    expect(failed(withRawTravel(makeV3('loc_salt_tract', 12, 0), { fromId: 'loc_salt', toId: 'loc_salt_tract', startedAt: 0, endsAt: 1000 }))).toMatch(/переход/);
    // Несуществующее ребро старого графа.
    expect(failed(withRawTravel(makeV3('loc_shelter12', 12, 0), { fromId: 'loc_shelter12', toId: 'loc_kuznya', startedAt: 0, endsAt: 1000 }))).toMatch(/переход/);
    // Пепелище не сосед Убежища — «→ loc_ashfield из недопустимого источника».
    expect(failed(withRawTravel(makeV3('loc_shelter12', 12, 0), { fromId: 'loc_shelter12', toId: 'loc_ashfield', startedAt: 0, endsAt: 1000 }))).toMatch(/переход/);
    // Неизвестный узел назначения.
    expect(failed(withRawTravel(makeV3('loc_shelter12', 12, 0), { fromId: 'loc_shelter12', toId: 'loc_unknown', startedAt: 0, endsAt: 1000 }))).toMatch(/переход/);
    // Неизвестный узел источника.
    expect(failed(withRawTravel(makeV3('loc_shelter12', 12, 0), { fromId: 'loc_unknown', toId: 'loc_dump', startedAt: 0, endsAt: 1000 }))).toMatch(/переход/);
    // Нечисловые таймеры (строка, NaN, отсутствие).
    expect(failed(withRawTravel(makeV3('loc_shelter12', 12, 0), { fromId: 'loc_shelter12', toId: 'loc_dump', startedAt: '0', endsAt: 1000 }))).toMatch(/переход/);
    expect(failed(withRawTravel(makeV3('loc_shelter12', 12, 0), { fromId: 'loc_shelter12', toId: 'loc_dump', startedAt: 0, endsAt: '1000' }))).toMatch(/переход/);
    expect(failed(withRawTravel(makeV3('loc_shelter12', 12, 0), { fromId: 'loc_shelter12', toId: 'loc_dump', startedAt: 0, endsAt: Number.NaN }))).toMatch(/переход/);
    expect(failed(withRawTravel(makeV3('loc_shelter12', 12, 0), { fromId: 'loc_shelter12', toId: 'loc_dump', startedAt: 0 }))).toMatch(/переход/);
    // Переход не объект.
    expect(failed(withRawTravel(makeV3('loc_shelter12', 12, 0), 'travel'))).toMatch(/переход/);
    expect(failed(withRawTravel(makeV3('loc_shelter12', 12, 0), 42))).toMatch(/переход/);
  });

  it('старый переход вместе с боем или походом → ошибка (две активности)', () => {
    const travelling = startTravel(makeV3('loc_shelter12', 20, 0), 'loc_dump', NOW);
    const withBattle: GameState = {
      ...travelling,
      battle: createBattle(travelling, 'en_raider', 5),
      battleSource: 'location',
    };
    expect(failed(withBattle)).toMatch(/переход/);
    const withDungeon = enterDungeon(travelling, 'dungeon_bunker', 7, NOW);
    expect(failed(withDungeon)).toMatch(/переход/);
    // А по отдельности каждая активность допустима (отложенное переселение).
    expect(migrated(makeV3('loc_shelter12', 20, 0)).report.deferred).toBe(false);
    expect(migrated({ ...makeV3('loc_shelter12', 20, 0), battle: createBattle(makeV3('loc_shelter12', 20, 0), 'en_raider', 5) }).report.deferred).toBe(true);
  });
});

// ---------- Опыт ----------

describe('#21 · миграция: опыт', () => {
  it('каждый уровень 1–20, значения 0, floor(T12/2), T12−1: формула floor(exp×T21/T12), отчёт, инварианты', () => {
    let checked = 0;
    for (let level = 1; level <= OLD_MAX_LEVEL; level++) {
      const t12 = expForLevel(level);
      const t21 = worldExpForLevel(level);
      const values = [0, Math.floor(t12 / 2), t12 - 1];
      for (const exp of values) {
        const base = makeV3('loc_shelter12', level, exp);
        const before = JSON.stringify(base);
        const { state, report } = migrated(base);
        const expected = Math.floor((exp * t21) / t12);
        const label = `L${level} exp ${exp}`;
        expect(Number.isInteger(expected), label).toBe(true);
        expect(expected, label).toBeGreaterThanOrEqual(0);
        expect(expected, label).toBeLessThan(t21);
        expect(report, label).toMatchObject({
          level,
          expBefore: exp,
          expAfter: expected,
          oldThreshold: t12,
          newThreshold: t21,
        });
        expect(state.character.level, label).toBe(level);
        expect(state.character.exp, label).toBe(expected);
        // Никаких applyXp/новых уровней/очков/наград/предметов.
        expect(state.character.freePoints, label).toBe(base.character.freePoints);
        expect(state.character.stats, label).toEqual(base.character.stats);
        expect(state.character.name, label).toBe(base.character.name);
        expect(state.gold, label).toBe(base.gold);
        expect(state.inventory, label).toEqual(base.inventory);
        expect(state.equipment, label).toEqual(base.equipment);
        expect(state.pendingRewards, label).toEqual([]);
        expect(validateWorldSave(state), label).toBe(true);
        expect(JSON.stringify(base), `${label}: вход не мутирован`).toBe(before);
        checked += 1;
      }
    }
    expect(checked).toBe(60);
  });

  it('L20: 3194 → 1679 (старый максимум T12=3195, новый T21=1680), уровень и очки не меняются', () => {
    expect(expForLevel(20)).toBe(3195);
    expect(worldExpForLevel(20)).toBe(1680);
    const base = makeV3('loc_kuznya', 20, 3194, 'kontur', true);
    const { state, report } = migrated(base);
    expect(report).toMatchObject({
      level: 20,
      expBefore: 3194,
      expAfter: 1679,
      oldThreshold: 3195,
      newThreshold: 1680,
      factionBefore: 'kontur',
      factionAfter: 'kontur',
      konturRemoved: false,
    });
    expect(state.character).toMatchObject({
      level: 20,
      exp: 1679,
      freePoints: base.character.freePoints,
      stats: base.character.stats,
      hp: base.character.hp,
      spirit: base.character.spirit,
    });
    expect(state.gold).toBe(base.gold);
    expect(state.inventory).toEqual(base.inventory);
    expect(state.world!.permits).toEqual(['salt', 'kuznya']);
    expect(state.world!.visited).toEqual(['loc_kuznya']);
    expect(validateWorldSave(state)).toBe(true);
  });

  it('20-й уровень: граница хранения exp < T12(20), 3194 допустим, 3195 — ошибка', () => {
    expect(migrated(makeV3('loc_shelter12', 20, 3194)).state.character.exp).toBe(1679);
    expect(failed(makeV3('loc_shelter12', 20, 3195))).toMatch(/опыт/);
    expect(failed(makeV3('loc_shelter12', 20, 3196))).toMatch(/опыт/);
  });

  it('некорректный остаток опыта: отрицательный, нецелый, ≥ T12(L), NaN/Infinity → ошибка', () => {
    const cases: [number, number][] = [
      [1, -1],
      [1, 1.5],
      [1, 0.5],
      [1, expForLevel(1)],
      [1, expForLevel(1) + 1],
      [9, expForLevel(9)],
      [10, -0.5],
      [10, expForLevel(10)],
      [15, expForLevel(15)],
      [19, expForLevel(19)],
      [20, expForLevel(20)],
      [20, expForLevel(20) + 1],
      [20, Number.NaN],
      [20, Number.POSITIVE_INFINITY],
    ];
    for (const [level, exp] of cases) {
      const base = makeV3('loc_shelter12', level, 0);
      const error = failed({ ...base, character: { ...base.character, exp } });
      expect(error, `L${level} exp ${String(exp)}`).toMatch(/опыт/);
    }
  });

  it('некорректный уровень: 0, 21, 30, отрицательный, дробный → ошибка', () => {
    expect(expForLevel(1)).toBe(100);
    for (const level of [0, 21, 30, -1, -20, 1.5, 20.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const base = makeV3('loc_shelter12', 1, 0);
      const error = failed({ ...base, character: { ...base.character, level } });
      expect(error, `L${String(level)}`).toMatch(/уровень/);
    }
    // Уровень 20 — допустимый верх.
    expect(migrated(makeV3('loc_shelter12', 20, 0)).state.character.level).toBe(20);
  });

  it('близко к порогу: старый остаток T19−1 не превращается в 20-й уровень', () => {
    const t12 = expForLevel(19);
    const t21 = worldExpForLevel(19);
    const { state, report } = migrated(makeV3('loc_shelter12', 19, t12 - 1));
    expect(t21).toBe(1620);
    expect(report.expAfter).toBe(Math.floor(((t12 - 1) * t21) / t12));
    expect(report.expAfter).toBe(1619);
    expect(report.expAfter).toBeLessThan(t21);
    expect(state.character.level).toBe(19);
    expect(state.character.exp).toBe(1619);
    expect(state.character.freePoints).toBe(createStageAInitialState('Мигрант', 2, NOW).character.freePoints);
  });
});

// ---------- Контур ----------

describe('#21 · миграция: Контур и фракции', () => {
  it('Контур у героев 1, 9, 10, 19 уровня снимается: нейтрал, hasSworn сохраняется (true и false)', () => {
    for (const level of [1, 9, 10, 19]) {
      for (const hasSworn of [true, false]) {
        const base = makeV3('loc_shelter12', level, 0, 'kontur', hasSworn);
        const { state, report } = migrated(base);
        const label = `L${level} hasSworn=${String(hasSworn)}`;
        expect(state.character.faction, label).toBeNull();
        expect(state.character.hasSworn, label).toBe(hasSworn);
        expect(report, label).toMatchObject({
          factionBefore: 'kontur',
          factionAfter: null,
          konturRemoved: true,
        });
        expect(notesOf(report).join(' '), label).toMatch(/Контур снят/);
        expect(validateWorldSave(state), label).toBe(true);
      }
    }
  });

  it('Контур у героя 20-го уровня сохраняется (hasSworn не важен)', () => {
    for (const hasSworn of [true, false]) {
      const base = makeV3('loc_kuznya', 20, 0, 'kontur', hasSworn);
      const { state, report } = migrated(base);
      expect(state.character.faction).toBe('kontur');
      expect(state.character.hasSworn).toBe(hasSworn);
      expect(report).toMatchObject({ factionBefore: 'kontur', factionAfter: 'kontur', konturRemoved: false });
      expect(notesOf(report).join(' ')).not.toMatch(/Контур снят/);
      expect(validateWorldSave(state)).toBe(true);
    }
  });

  it('остальные фракции (Устав, Пепел, Анархия, Осколки) и нейтрал не меняются', () => {
    for (const faction of ['ustav', 'pepel', 'anarhiya', 'oskolki', null] as Faction[]) {
      for (const level of [1, 10, 20]) {
        for (const hasSworn of [true, false]) {
          const base = makeV3('loc_shelter12', level, 0, faction, hasSworn);
          const { state, report } = migrated(base);
          const label = `${String(faction)} L${level} sworn=${String(hasSworn)}`;
          expect(state.character.faction, label).toBe(faction);
          expect(state.character.hasSworn, label).toBe(hasSworn);
          expect(report.factionBefore, label).toBe(faction);
          expect(report.factionAfter, label).toBe(faction);
          expect(report.konturRemoved, label).toBe(false);
        }
      }
    }
  });
});

// ---------- Сохранность полей и отсутствие наград ----------

describe('#21 · миграция: сохранность и отсутствие наград', () => {
  it('инвентарь (UID, прочность, улучшения, количество), экипировка, крышки, характеристики, HP/дух, настройки, задания, battleSource сохраняются', () => {
    const raw = richV3();
    const before = JSON.stringify(raw);
    const { state, report } = migrated(raw);
    const t12 = expForLevel(15);
    const t21 = worldExpForLevel(15);
    expect(JSON.stringify(raw)).toBe(before);

    expect(state.version).toBe(4);
    expect(state.savedAt).toBe(NOW);
    expect(state.character).toEqual({
      name: 'Хранительница',
      faction: 'pepel',
      hasSworn: true,
      avatarIndex: 4,
      level: 15,
      exp: Math.floor((300 * t21) / t12),
      stats: { strength: 11, dexterity: 7, intuition: 5, intelligence: 4 },
      freePoints: 6,
      hp: 57,
      spirit: 19,
      hpUpdatedAt: 5555,
    });
    expect(state.gold).toBe(1234);
    expect(state.inventory).toEqual(raw.inventory);
    expect(state.equipment).toEqual(raw.equipment);
    expect(state.quests).toEqual(raw.quests);
    expect(state.settings).toEqual({ sound: false, battleTutorialDone: true });
    expect(state.battleSource).toBe('location');
    expect(state.pendingRewards).toEqual([]);
    expect(state.travel).toBeNull();
    expect(state.dungeon).toBeNull();
    expect(state.battle).toBeNull();
    expect(state.world).toEqual({
      schema: 1,
      seed: expectedSeed,
      serial: 0,
      rewardSerial: 0,
      visited: ['loc_salt'],
      permits: ['salt'],
      encounters: {},
    });
    expect(state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(report).toMatchObject({
      fromLocationId: 'loc_salt',
      toLocationId: 'loc_salt',
      deferred: false,
      travelCompleted: false,
      permits: ['salt'],
      level: 15,
      expBefore: 300,
      expAfter: Math.floor((300 * t21) / t12),
      oldThreshold: t12,
      newThreshold: t21,
      factionBefore: 'pepel',
      factionAfter: 'pepel',
      konturRemoved: false,
    });
    expect(report.travelToId).toBeUndefined();

    // Детали предметов на месте: UID, прочность, улучшенный ID, сохранённое «количество».
    expect(state.inventory[0]).toMatchObject({ uid: 'it_upg_7', durability: 2 });
    expect(state.inventory[0]!.id).toMatch(/_plus$/);
    expect((state.inventory[1] as unknown as { count?: number; uid?: string }).count).toBe(3);
    expect(state.inventory[1]!.uid).toBe('it_count_3');
    expect(state.equipment.weapon).toMatchObject({ uid: 'it_wpn_1', durability: 3 });
    expect(state.equipment.chest).toMatchObject({ uid: 'it_chest_2' });

    // Структурные копии: вложенные объекты — новые, вход не разделяет ссылки.
    expect(state.inventory[0]).not.toBe(raw.inventory[0]);
    expect(state.equipment.weapon).not.toBe(raw.equipment.weapon);
    expect(state.character.stats).not.toBe(raw.character.stats);
    expect(state.quests[0]).not.toBe(raw.quests[0]);
    expect(state.settings).not.toBe(raw.settings);
    expect(state.world!.visited).not.toBe(raw.world?.visited);
    expect(state.inventory).toHaveLength(raw.inventory.length);
    expect(state.quests).toHaveLength(raw.quests.length);
    expect(validateWorldSave(state)).toBe(true);
  });

  it('нет наград, зачёта О6/С6, новых предметов и опыта: задания и крышки не меняются, допуски — только по таблице', () => {
    const base = makeV3('loc_salt', 15, 0, 'pepel', true);
    const raw: GameState = {
      ...base,
      gold: 777,
      quests: [
        { id: 'qst_cargo', status: 'active', progress: 0 },
        { id: 'qst_water_seal', status: 'active', progress: 0 },
      ],
    };
    const { state } = migrated(raw);
    // На Соли 15-го уровня — только допуск Соли: С6 не засчитана и Кузня не открыта.
    expect(state.world!.permits).toEqual(['salt']);
    expect(state.world!.visited).toEqual(['loc_salt']);
    expect(state.quests).toEqual(raw.quests);
    expect(state.inventory).toEqual(raw.inventory);
    expect(state.equipment).toEqual(raw.equipment);
    expect(state.gold).toBe(777);
    expect(state.character.freePoints).toBe(raw.character.freePoints);

    // На Кузне 20+ допуски оба по таблице, но задания всё равно не трогаются.
    const kuz = migrated({
      ...makeV3('loc_kuznya', 20, 0),
      quests: [{ id: 'qst_water_seal', status: 'active', progress: 0 }],
    });
    expect(kuz.state.world!.permits).toEqual(['salt', 'kuznya']);
    expect(kuz.state.quests).toEqual([{ id: 'qst_water_seal', status: 'active', progress: 0 }]);
    expect(kuz.state.world!.visited).toEqual(['loc_kuznya']);
    expect(validateWorldSave(kuz.state)).toBe(true);
  });

  it('вход не мутируется: JSON до и после для немедленного переноса, перехода, Пепелища, боя, похода и ошибок', () => {
    const cases: GameState[] = [
      richV3(),
      makeV3('loc_ashfield', 10, 0),
      startTravel(makeV3('loc_salt_tract', 10, 0), 'loc_ashfield', NOW),
      startTravel(makeV3('loc_shelter12', 20, 0), 'loc_rust_field', NOW),
      seasonedFieldBattle(makeV3('loc_kuznya', 20, 0)),
      addDungeon(makeV3('loc_salt', 12, 0), 'dungeon_salt_mines', 'en_boss_psionic'),
      withRawTravel(makeV3('loc_shelter12', 5, 0), { fromId: 'loc_shelter12', toId: 'loc_kuznya', startedAt: 0, endsAt: 1000 }),
      { ...makeV3('loc_kuznya', 20, 0), battle: { ...createBattle(makeV3('loc_kuznya', 20, 0), 'en_raider', 1), status: 'victory' } },
    ];
    for (const raw of cases) {
      const before = JSON.stringify(raw);
      migrateV3ToV4(raw, NOW);
      expect(JSON.stringify(raw)).toBe(before);
    }
  });
});

// ---------- Отказы входа ----------

describe('#21 · миграция: отказы и ошибки', () => {
  it('v1, v2, v4 и неизвестная версия отклоняются', () => {
    expect(failed(createInitialState('ark', 'Старый', 0, NOW))).toMatch(/v3/);
    const v2 = createInitialState('ark', 'Старый', 0, NOW);
    expect(failed({ ...v2, version: 1 })).toMatch(/v3/);
    expect(failed(createWorldInitialState('Новый', 0, NOW, 7))).toMatch(/v3/);
    const validV3 = makeV3('loc_shelter12', 5, 0);
    for (const version of [1, 2, 4, 5, 99, -1]) {
      expect(failed({ ...validV3, version }), `version=${version}`).toMatch(/v3/);
    }
  });

  it('битые данные и не-GameState отклоняются без исключений', () => {
    for (const raw of [null, undefined, 'v3', 42, true, [], {}, { version: 3 }]) {
      failed(raw);
    }
    const validV3 = makeV3('loc_shelter12', 5, 0);
    failed({ ...validV3, character: null });
    failed({ ...validV3, character: { ...validV3.character, name: 5 } });
    failed({ ...validV3, character: { ...validV3.character, level: '5' } });
    failed({ ...validV3, character: { ...validV3.character, stats: null } });
    failed({ ...validV3, inventory: 'x' });
    failed({ ...validV3, equipment: null });
    failed({ ...validV3, locationId: 42 });
    failed({ ...validV3, gold: '40' });
    failed({ ...validV3, savedAt: 'now' });
    // v3 требует hasSworn boolean и фракцию нового набора (или null).
    failed({ ...validV3, character: { ...validV3.character, hasSworn: 'true' } });
    failed({ ...validV3, character: { ...validV3.character, hasSworn: undefined } });
    failed({ ...validV3, character: { ...validV3.character, faction: 'ark' } });
    failed({ ...validV3, character: { ...validV3.character, faction: 'unknown' } });
    failed({ ...validV3, character: { ...validV3.character, faction: 5 } });
  });

  it('неизвестная старая локация → ошибка', () => {
    expect(failed(makeV3('loc_unknown', 5, 0))).toMatch(/локаци/);
    expect(failed(makeV3('loc_forest', 5, 0))).toMatch(/локаци/);
    expect(failed(makeV3('', 5, 0))).toMatch(/локаци/);
  });

  it('неизвестное старое подземелье (в т.ч. новый dungeon_ashfield) → ошибка', () => {
    for (const dungeonId of ['dungeon_ashfield', 'dungeon_unknown', 'dungeon_bunker_v4']) {
      const base = makeV3('loc_dump', 5, 0);
      const error = failed({ ...base, dungeon: { dungeonId, seed: 1, floor: 0, roomIndex: 0, resolved: [] } });
      expect(error, dungeonId).toMatch(/подземель/);
    }
    // Подземелье без dungeonId / не объект.
    failed({ ...makeV3('loc_dump', 5, 0), dungeon: { seed: 1 } });
    failed({ ...makeV3('loc_dump', 5, 0), dungeon: 'dungeon_bunker' });
  });

  it('завершённый старый бой (victory/defeat/draw) или бой без статуса → ошибка; ongoing допустим', () => {
    for (const status of ['victory', 'defeat', 'draw'] as const) {
      const base = seasonedFieldBattle(makeV3('loc_kuznya', 20, 0));
      const raw: GameState = { ...base, battle: { ...base.battle!, status } };
      expect(failed(raw), status).toMatch(/бой/);
    }
    // Без статуса.
    const base = seasonedFieldBattle(makeV3('loc_kuznya', 20, 0));
    expect(failed({ ...base, battle: { ...base.battle!, status: undefined as unknown as 'ongoing' } })).toMatch(/бой/);
    // Не объект.
    failed({ ...makeV3('loc_kuznya', 20, 0), battle: 'ongoing' });
    // ongoing — допустим и откладывает переселение.
    expect(migrated(seasonedFieldBattle(makeV3('loc_kuznya', 20, 0))).report.deferred).toBe(true);
  });
});

// ---------- now/seed и детерминизм ----------

describe('#21 · миграция: now, savedAt, seed и детерминизм', () => {
  it('now по умолчанию — Date.now(); seed = (now ^ 0x51ed270b) >>> 0; одинаковый now детерминирован', () => {
    const spy = vi.spyOn(Date, 'now').mockReturnValue(NOW);
    try {
      const { state, report } = migrated(makeV3('loc_shelter12', 5, 0));
      expect(state.savedAt).toBe(NOW);
      expect(state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
      expect(state.world!.seed).toBe(expectedSeed);
      expect(report.deferred).toBe(false);
    } finally {
      spy.mockRestore();
    }
    const other = migrated(makeV3('loc_shelter12', 5, 0), NOW + 1);
    expect(other.state.savedAt).toBe(NOW + 1);
    expect(other.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW + 1 });
    expect(other.state.world!.seed).toBe(((NOW + 1) ^ 0x51ed270b) >>> 0);
    expect(other.state.world!.seed).not.toBe(expectedSeed);
    // Повторный перенос того же входа с тем же now даёт те же seed/savedAt/migratedAt.
    const again = migrated(makeV3('loc_shelter12', 5, 0), NOW + 1);
    expect(again.state.world!.seed).toBe(other.state.world!.seed);
    expect(again.state.savedAt).toBe(other.state.savedAt);
    expect(again.state.character).toEqual(other.state.character);
    // Явный now не зависит от текущего времени.
    expect(migrated(makeV3('loc_shelter12', 5, 0), 1234).state.world!.seed).toBe((1234 ^ 0x51ed270b) >>> 0);
  });

  it('нечисловое now → ошибка без исключения', () => {
    failed(makeV3('loc_shelter12', 5, 0), Number.NaN);
    failed(makeV3('loc_shelter12', 5, 0), Number.POSITIVE_INFINITY);
  });
});

// ---------- Активный старый бой ----------

describe('#21 · миграция: активный старый бой', () => {
  it('Кузня 20+, старый бой с en_boss_psionic: бой сохранён, rules v3, отложенное переселение', () => {
    const base = seasonedFieldBattle(makeV3('loc_kuznya', 20, 0, 'kontur', true));
    const originalBattle = base.battle!;
    const before = JSON.stringify(base);
    const { state, report } = migrated(base);

    expect(JSON.stringify(base)).toBe(before);
    expect(base.battle!.rules).toBeUndefined();
    expect(state.version).toBe(4);
    expect(state.savedAt).toBe(NOW);
    expect(state.locationId).toBe('loc_kuznya');
    expect(state.travel).toBeNull();
    expect(state.dungeon).toBeNull();
    expect(state.battle).toBeTruthy();
    expect(state.battle).not.toBe(originalBattle);
    expect(state.battle!.rules).toBe('v3');
    // Фаза, HP, ход, лог, история, награда и статус — как были.
    expect(state.battle).toMatchObject({
      enemyId: 'en_boss_psionic',
      status: 'ongoing',
      turn: 6,
      bossPhase: 2,
      rewards: originalBattle.rewards,
    });
    expect(state.battle!.player.hp).toBe(33);
    expect(state.battle!.player.spirit).toBe(7);
    expect(state.battle!.enemy.hp).toBe(77);
    expect(state.battle!.log).toEqual(originalBattle.log);
    expect(state.battle!.history).toEqual(originalBattle.history);
    expect(state.battle).toEqual({ ...originalBattle, rules: 'v3' });
    expect(state.battleSource).toBe('location');

    // Старый герой остаётся на месте; в новом мире — пока пусто.
    expect(state.world).toEqual({
      schema: 1,
      seed: expectedSeed,
      serial: 0,
      rewardSerial: 0,
      visited: [],
      permits: [],
      encounters: {},
    });
    expect(state.migration).toEqual({
      sourceVersion: 3,
      migratedAt: NOW,
      pendingRelocation: { locationId: 'loc_kuznya', permits: ['salt', 'kuznya'], legacyLocationId: 'loc_kuznya' },
    });
    expect(state.pendingRewards).toEqual([]);
    expect(state.gold).toBe(base.gold);
    expect(state.inventory).toEqual(base.inventory);
    expect(state.character.faction).toBe('kontur'); // 20-й сохраняет Контур
    expect(state.character.exp).toBe(0);
    expect(report).toMatchObject({
      fromLocationId: 'loc_kuznya',
      toLocationId: 'loc_kuznya',
      deferred: true,
      travelCompleted: false,
      permits: ['salt', 'kuznya'],
      level: 20,
      expBefore: 0,
      expAfter: 0,
      oldThreshold: expForLevel(20),
      newThreshold: worldExpForLevel(20),
      factionBefore: 'kontur',
      factionAfter: 'kontur',
      konturRemoved: false,
      legacyBattle: true,
    });
    expect(report.travelToId).toBeUndefined();
    expect(report.legacyDungeonId).toBeUndefined();
    expect(report.legacyDungeonBossId).toBeUndefined();
    expect(notesOf(report).join(' ')).toMatch(/Старый бой/);
    expect(validateWorldSave(state)).toBe(true);
  });

  it('выбор зон старого боя сводится к одной зоне; история прошлых пар сохраняется', () => {
    const base = seasonedFieldBattle(makeV3('loc_kuznya', 20, 0));
    base.battle = {
      ...base.battle!,
      selectedZones: { attackZones: [1, 2], defenseZones: [2, 3] },
    };
    const before = JSON.stringify(base);
    const { state } = migrated(base);
    // Из старой пары остаётся первая зона; исходник не мутируется.
    expect(state.battle?.selectedZones).toEqual({ attackZones: [1], defenseZones: [2] });
    expect(base.battle?.selectedZones).toEqual({ attackZones: [1, 2], defenseZones: [2, 3] });
    // История старого хода с парами остаётся как есть.
    expect(state.battle?.history).toEqual(base.battle!.history);
    expect(JSON.stringify(base)).toBe(before);
    expect(validateWorldSave(state)).toBe(true);
  });

  it('helper при активном бое → отказ без изменений; после снятия боя → перенос, повторный вызов → отказ', () => {
    const { state: deferred } = migrated(seasonedFieldBattle(makeV3('loc_kuznya', 20, 0)));
    const before = JSON.stringify(deferred);
    const atBattle = worldCompleteLegacyActivity(deferred);
    expect(atBattle.ok).toBe(false);
    expect(atBattle.error).toBeTruthy();
    expect(atBattle.relocated).toBe(false);
    expect(atBattle.respawned).toBe(false);
    expect(atBattle.state).toBe(deferred);
    expect(JSON.stringify(deferred)).toBe(before);

    // Эмуляция победы: экран боя снимает завершённый battle; поход не активен.
    const cleared: GameState = { ...deferred, battle: null };
    const beforeCleared = JSON.stringify(cleared);
    const after = worldCompleteLegacyActivity(cleared);
    expect(after.ok).toBe(true);
    expect(after.error).toBeUndefined();
    expect(after.relocated).toBe(true);
    expect(after.respawned).toBe(false);
    expect(after.locationId).toBe('loc_kuznya');
    expect(after.state).not.toBe(cleared);
    // Вход не мутирован.
    expect(JSON.stringify(cleared)).toBe(beforeCleared);
    expect(cleared.locationId).toBe('loc_kuznya');
    expect(cleared.world!.visited).toEqual([]);
    expect(cleared.migration!.pendingRelocation).toBeDefined();

    expect(after.state.locationId).toBe('loc_kuznya');
    expect(after.state.battle).toBeNull();
    expect(after.state.travel).toBeNull();
    expect(after.state.world!.visited).toEqual(['loc_kuznya']);
    expect(after.state.world!.permits).toEqual(['salt', 'kuznya']);
    expect(after.state.world!.encounters).toEqual({});
    expect(after.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(after.state.migration!.pendingRelocation).toBeUndefined();
    expect(after.state.pendingRewards).toEqual([]);
    expect(after.state.gold).toBe(cleared.gold);
    expect(after.state.character).toEqual(cleared.character);
    expect(validateWorldSave(after.state)).toBe(true);

    // Повторный вызов: отложенного переноса больше нет, visited/permits не дублируются.
    const again = worldCompleteLegacyActivity(after.state);
    expect(again.ok).toBe(false);
    expect(again.error).toBeTruthy();
    expect(again.relocated).toBe(false);
    expect(again.respawned).toBe(false);
    expect(again.state).toBe(after.state);
    expect(again.state.world!.visited).toEqual(['loc_kuznya']);
    expect(again.state.world!.permits).toEqual(['salt', 'kuznya']);
  });

  it('отложенный бой на Пепелище: цель — Свалка; после боя Пепелище не засчитывается', () => {
    const { state, report } = migrated(seasonedFieldBattle(makeV3('loc_ashfield', 10, 0)));
    expect(report).toMatchObject({
      fromLocationId: 'loc_ashfield',
      toLocationId: 'loc_dump',
      deferred: true,
      permits: [],
      legacyBattle: true,
    });
    // До выхода допускается старая локация, которой нет в новом мире.
    expect(state.locationId).toBe('loc_ashfield');
    expect(WORLD21_LOCATION_BY_ID['loc_ashfield']).toBeUndefined();
    expect(state.world!.visited).toEqual([]);
    expect(state.world!.permits).toEqual([]);
    expect(state.migration!.pendingRelocation).toEqual({
      locationId: 'loc_dump',
      permits: [],
      legacyLocationId: 'loc_ashfield',
    });
    expect(validateWorldSave(state)).toBe(true);

    const res = worldCompleteLegacyActivity({ ...state, battle: null });
    expect(res.ok).toBe(true);
    expect(res.relocated).toBe(true);
    expect(res.respawned).toBe(false);
    expect(res.locationId).toBe('loc_dump');
    expect(res.state.locationId).toBe('loc_dump');
    expect(res.state.world!.visited).toEqual(['loc_dump']);
    expect(res.state.world!.permits).toEqual([]);
    expect(res.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(validateWorldSave(res.state)).toBe(true);
  });

  it('отложенный бой ниже минимума (Кузня 10-го уровня): цель — Убежище без допусков', () => {
    const { state: deferred, report } = migrated(seasonedFieldBattle(makeV3('loc_kuznya', 10, 0)));
    expect(report).toMatchObject({ fromLocationId: 'loc_kuznya', toLocationId: 'loc_shelter12', deferred: true, permits: [] });
    expect(deferred.locationId).toBe('loc_kuznya'); // до выхода — старая локация
    expect(deferred.migration!.pendingRelocation).toEqual({
      locationId: 'loc_shelter12',
      permits: [],
      legacyLocationId: 'loc_kuznya',
    });
    const res = worldCompleteLegacyActivity({ ...deferred, battle: null });
    expect(res.ok).toBe(true);
    expect(res.relocated).toBe(true);
    expect(res.respawned).toBe(false);
    expect(res.locationId).toBe('loc_shelter12');
    expect(res.state.locationId).toBe('loc_shelter12');
    expect(res.state.world!.visited).toEqual(['loc_shelter12']);
    expect(res.state.world!.permits).toEqual([]);
    expect(res.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(validateWorldSave(res.state)).toBe(true);
  });

  it('старый бой в самом Убежище: после снятия боя это перенос (relocated), а не возрождение', () => {
    const { state: deferred, report } = migrated(seasonedFieldBattle(makeV3('loc_shelter12', 1, 0)));
    expect(report).toMatchObject({
      fromLocationId: 'loc_shelter12',
      toLocationId: 'loc_shelter12',
      deferred: true,
      permits: [],
    });
    expect(deferred.locationId).toBe('loc_shelter12');
    expect(deferred.migration!.pendingRelocation).toEqual({
      locationId: 'loc_shelter12',
      permits: [],
      legacyLocationId: 'loc_shelter12',
    });
    const res = worldCompleteLegacyActivity({ ...deferred, battle: null });
    expect(res.ok).toBe(true);
    expect(res.relocated).toBe(true);
    expect(res.respawned).toBe(false);
    expect(res.locationId).toBe('loc_shelter12');
    expect(res.state.world!.visited).toEqual(['loc_shelter12']);
    expect(res.state.world!.permits).toEqual([]);
    expect(res.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(validateWorldSave(res.state)).toBe(true);
  });
});

// ---------- Активный старый поход ----------

describe('#21 · миграция: активный старый поход', () => {
  it('Соляные шахты из Соли: поход сохранён (seed/floor/room/resolved), rules v3, pending loc_salt + salt', () => {
    const base = addDungeon(makeV3('loc_salt', 12, 0, 'pepel', true), 'dungeon_salt_mines', 'en_boss_psionic');
    const originalDungeon = base.dungeon!;
    const originalBattle = base.battle!;
    const { state, report } = migrated(base);

    expect(state.version).toBe(4);
    expect(state.savedAt).toBe(NOW);
    expect(state.locationId).toBe('loc_salt');
    expect(state.travel).toBeNull();
    expect(state.dungeon).not.toBeNull();
    expect(state.dungeon).not.toBe(originalDungeon);
    expect(state.dungeon).toEqual({ ...originalDungeon, rules: 'v3' });
    expect(state.dungeon).toMatchObject({
      dungeonId: 'dungeon_salt_mines',
      seed: 4242,
      floor: 1,
      roomIndex: 2,
      resolved: ['f0r0', 'f0r1', 'f0r2', 'f0r3', 'f1r0', 'f1r1'],
      rules: 'v3',
    });
    expect(originalDungeon.rules).toBeUndefined();

    // Бой внутри похода: оба состояния помечены старыми правилами.
    expect(state.battle).toEqual({ ...originalBattle, rules: 'v3' });
    expect(state.battle!.rules).toBe('v3');
    expect(state.battle).toMatchObject({ enemyId: 'en_boss_psionic', status: 'ongoing' });
    expect(originalBattle.rules).toBeUndefined();
    expect(state.battleSource).toBe('dungeon');

    expect(state.world).toEqual({
      schema: 1,
      seed: expectedSeed,
      serial: 0,
      rewardSerial: 0,
      visited: [],
      permits: [],
      encounters: {},
    });
    expect(state.migration).toEqual({
      sourceVersion: 3,
      migratedAt: NOW,
      pendingRelocation: { locationId: 'loc_salt', permits: ['salt'], legacyLocationId: 'loc_salt' },
    });
    expect(state.character.faction).toBe('pepel');
    expect(state.character.hasSworn).toBe(true);
    expect(state.gold).toBe(base.gold);
    expect(state.pendingRewards).toEqual([]);
    expect(report).toMatchObject({
      fromLocationId: 'loc_salt',
      toLocationId: 'loc_salt',
      deferred: true,
      travelCompleted: false,
      permits: ['salt'],
      legacyDungeonId: 'dungeon_salt_mines',
      legacyDungeonBossId: 'en_boss_psionic',
      legacyBattle: true,
    });
    expect(report.travelToId).toBeUndefined();
    expect(notesOf(report).join(' ')).toMatch(/Старый поход dungeon_salt_mines/);
    expect(validateWorldSave(state)).toBe(true);
  });

  it('helper при активном походе → отказ; после выхода из похода → перенос в Соль с допуском', () => {
    const { state: deferred } = migrated(
      addDungeon(makeV3('loc_salt', 12, 0), 'dungeon_salt_mines', 'en_boss_psionic'),
    );
    // Активны и бой, и поход.
    let res = worldCompleteLegacyActivity(deferred);
    expect(res.ok).toBe(false);
    expect(res.relocated).toBe(false);
    expect(res.respawned).toBe(false);
    expect(res.state).toBe(deferred);

    // Бой снят, поход ещё идёт.
    const battleCleared: GameState = { ...deferred, battle: null };
    res = worldCompleteLegacyActivity(battleCleared);
    expect(res.ok).toBe(false);
    expect(res.state).toBe(battleCleared);
    expect(res.error).toMatch(/поход/);
    expect(battleCleared.world!.visited).toEqual([]);
    expect(battleCleared.migration!.pendingRelocation).toBeDefined();

    // Выход из похода: dungeon = null, герой всё ещё в Соли.
    const out: GameState = { ...battleCleared, dungeon: null };
    const before = JSON.stringify(out);
    res = worldCompleteLegacyActivity(out);
    expect(res.ok).toBe(true);
    expect(res.error).toBeUndefined();
    expect(res.relocated).toBe(true);
    expect(res.respawned).toBe(false);
    expect(res.locationId).toBe('loc_salt');
    expect(res.state).not.toBe(out);
    expect(JSON.stringify(out)).toBe(before);
    expect(out.world!.visited).toEqual([]);
    expect(out.world!.permits).toEqual([]);
    expect(out.migration!.pendingRelocation).toBeDefined();
    expect(out.locationId).toBe('loc_salt');

    expect(res.state.locationId).toBe('loc_salt');
    expect(res.state.dungeon).toBeNull();
    expect(res.state.battle).toBeNull();
    expect(res.state.travel).toBeNull();
    expect(res.state.world!.visited).toEqual(['loc_salt']);
    expect(res.state.world!.permits).toEqual(['salt']);
    expect(res.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(res.state.migration!.pendingRelocation).toBeUndefined();
    expect(validateWorldSave(res.state)).toBe(true);

    const again = worldCompleteLegacyActivity(res.state);
    expect(again.ok).toBe(false);
    expect(again.state).toBe(res.state);
    expect(again.state.world!.visited).toEqual(['loc_salt']);
    expect(again.state.world!.permits).toEqual(['salt']);
  });

  it('все четыре старых подземелья допустимы; в отчёте старый босс en_boss_psionic', () => {
    const cases = [
      { id: 'dungeon_bunker', locationId: 'loc_old_city_ruins', level: 5, target: 'loc_old_city_ruins', permits: [] as WorldPermit[] },
      { id: 'dungeon_salt_mines', locationId: 'loc_salt', level: 12, target: 'loc_salt', permits: ['salt'] as WorldPermit[] },
      { id: 'dungeon_factory', locationId: 'loc_kuznya', level: 20, target: 'loc_kuznya', permits: ['salt', 'kuznya'] as WorldPermit[] },
      { id: 'dungeon_abyss', locationId: 'loc_pit', level: 20, target: 'loc_pit', permits: ['salt', 'kuznya'] as WorldPermit[] },
    ];
    expect(Object.keys(DUNGEON_BY_ID).sort()).toEqual(cases.map((c) => c.id).sort());
    for (const c of cases) {
      expect(DUNGEON_BY_ID[c.id]!.bossId).toBe('en_boss_psionic');
      const { state, report } = migrated(addDungeon(makeV3(c.locationId, c.level, 0), c.id));
      expect(report, c.id).toMatchObject({
        fromLocationId: c.locationId,
        toLocationId: c.target,
        deferred: true,
        permits: c.permits,
        legacyDungeonId: c.id,
        legacyDungeonBossId: 'en_boss_psionic',
      });
      expect(report.legacyBattle, c.id).toBeUndefined();
      expect(state.locationId, c.id).toBe(c.locationId);
      expect(state.dungeon!.rules, c.id).toBe('v3');
      expect(state.battle, c.id).toBeNull();
      expect(state.world!.visited, c.id).toEqual([]);
      expect(state.world!.permits, c.id).toEqual([]);
      expect(state.migration!.pendingRelocation, c.id).toEqual({
        locationId: c.target,
        permits: c.permits,
        legacyLocationId: c.locationId,
      });
      expect(validateWorldSave(state), c.id).toBe(true);
    }
  });

  it('отложенный поход ниже минимума (Соль 9-го уровня): pending — Убежище без допусков', () => {
    const { state: deferred, report } = migrated(addDungeon(makeV3('loc_salt', 9, 0), 'dungeon_salt_mines'));
    expect(report).toMatchObject({
      fromLocationId: 'loc_salt',
      toLocationId: 'loc_shelter12',
      deferred: true,
      permits: [],
      legacyDungeonId: 'dungeon_salt_mines',
      legacyDungeonBossId: 'en_boss_psionic',
    });
    expect(deferred.locationId).toBe('loc_salt');
    expect(deferred.dungeon!.rules).toBe('v3');
    expect(deferred.world!.visited).toEqual([]);
    expect(deferred.world!.permits).toEqual([]);
    expect(deferred.migration!.pendingRelocation).toEqual({
      locationId: 'loc_shelter12',
      permits: [],
      legacyLocationId: 'loc_salt',
    });
    expect(validateWorldSave(deferred)).toBe(true);
    const res = worldCompleteLegacyActivity({ ...deferred, dungeon: null });
    expect(res.ok).toBe(true);
    expect(res.relocated).toBe(true);
    expect(res.respawned).toBe(false);
    expect(res.locationId).toBe('loc_shelter12');
    expect(res.state.world!.visited).toEqual(['loc_shelter12']);
    expect(res.state.world!.permits).toEqual([]);
    expect(res.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(validateWorldSave(res.state)).toBe(true);
  });

  it('поход с боем внутри: dungeon.rules и battle.rules оба v3; без боя — только dungeon.rules', () => {
    const withBattle = migrated(addDungeon(makeV3('loc_salt', 12, 0), 'dungeon_salt_mines', 'en_boss_psionic')).state;
    expect(withBattle.dungeon!.rules).toBe('v3');
    expect(withBattle.battle!.rules).toBe('v3');
    expect(withBattle.battleSource).toBe('dungeon');
    const withoutBattle = migrated(addDungeon(makeV3('loc_salt', 12, 0), 'dungeon_salt_mines')).state;
    expect(withoutBattle.dungeon!.rules).toBe('v3');
    expect(withoutBattle.battle).toBeNull();
    expect(withoutBattle.battleSource).toBe('location');
    expect(validateWorldSave(withoutBattle)).toBe(true);
  });
});

// ---------- Смерть и штатное возрождение ----------

describe('#21 · миграция: смерть и возрождение', () => {
  it('смерть в старом походе: applyDefeatWithXp снимает поход и ставит Убежище; helper → respawned, допуски пусты', () => {
    const { state: deferred } = migrated(
      addDungeon(makeV3('loc_salt', 12, 0, 'pepel', true), 'dungeon_salt_mines', 'en_boss_psionic'),
    );
    expect(deferred.migration!.pendingRelocation).toEqual({
      locationId: 'loc_salt',
      permits: ['salt'],
      legacyLocationId: 'loc_salt',
    });
    // Экран поражения снимает бой; applyDefeatWithXp снимает поход, обнуляет переход и возвращает в Убежище.
    const battleCleared: GameState = { ...deferred, battle: null };
    const down = applyDefeatWithXp(battleCleared, 100, NOW + 10_000).state;
    expect(down.dungeon).toBeNull();
    expect(down.battle).toBeNull();
    expect(down.travel).toBeNull();
    expect(down.locationId).toBe('loc_shelter12');
    expect(down.migration).toEqual(deferred.migration); // отметка переноса ждёт helper
    expect(down.world!.visited).toEqual([]);
    expect(down.world!.permits).toEqual([]);

    const res = worldCompleteLegacyActivity(down);
    expect(res.ok).toBe(true);
    expect(res.error).toBeUndefined();
    expect(res.relocated).toBe(false);
    expect(res.respawned).toBe(true);
    expect(res.locationId).toBe('loc_shelter12');
    expect(res.state).not.toBe(down);
    expect(res.state.locationId).toBe('loc_shelter12');
    expect(res.state.dungeon).toBeNull();
    expect(res.state.battle).toBeNull();
    expect(res.state.world!.visited).toEqual(['loc_shelter12']);
    expect(res.state.world!.permits).toEqual([]);
    expect(res.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(res.state.migration!.pendingRelocation).toBeUndefined();
    expect(validateWorldSave(res.state)).toBe(true);

    const again = worldCompleteLegacyActivity(res.state);
    expect(again.ok).toBe(false);
    expect(again.state).toBe(res.state);
    expect(again.state.world!.visited).toEqual(['loc_shelter12']);
    expect(again.state.world!.permits).toEqual([]);
  });

  it('смерть в старом полевом бою на Кузне (20+): возрождение в Убежище, допуски Кузни не выдаются', () => {
    const { state: deferred } = migrated(seasonedFieldBattle(makeV3('loc_kuznya', 20, 0, 'kontur', true)));
    const cleared: GameState = { ...deferred, battle: null };
    const down = applyDefeatWithXp(cleared, 100, NOW + 1).state;
    expect(down.locationId).toBe('loc_shelter12');
    expect(down.dungeon).toBeNull();
    expect(down.battle).toBeNull();
    // Pending всё ещё указывает на Кузню, но смерть ведёт в Убежище по штатным правилам.
    expect(down.migration!.pendingRelocation).toEqual({
      locationId: 'loc_kuznya',
      permits: ['salt', 'kuznya'],
      legacyLocationId: 'loc_kuznya',
    });
    const before = JSON.stringify(down);
    const res = worldCompleteLegacyActivity(down);
    expect(res.ok).toBe(true);
    expect(res.relocated).toBe(false);
    expect(res.respawned).toBe(true);
    expect(res.locationId).toBe('loc_shelter12');
    expect(res.state.locationId).toBe('loc_shelter12');
    expect(res.state.world!.visited).toEqual(['loc_shelter12']);
    expect(res.state.world!.permits).toEqual([]);
    expect(res.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(res.state.migration!.pendingRelocation).toBeUndefined();
    expect(validateWorldSave(res.state)).toBe(true);
    expect(JSON.stringify(down)).toBe(before);
  });

  it('applyDefeatWithXp сам battle не обнуляет: пока battle в состоянии, helper ждёт снятия боя (как экран поражения App)', () => {
    const { state: deferred } = migrated(addDungeon(makeV3('loc_salt', 12, 0), 'dungeon_salt_mines', 'en_boss_psionic'));
    // applyDefeatWithXp снимает dungeon и возвращает в Убежище, но объект battle остаётся.
    const down = applyDefeatWithXp(deferred, 100, NOW + 3).state;
    expect(down.locationId).toBe('loc_shelter12');
    expect(down.dungeon).toBeNull();
    expect(down.battle).not.toBeNull();
    const before = JSON.stringify(down);
    const blocked = worldCompleteLegacyActivity(down);
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/бой/);
    expect(blocked.state).toBe(down);
    expect(JSON.stringify(down)).toBe(before);
    expect(blocked.state.migration!.pendingRelocation).toBeDefined();
    // Экран поражения App обнуляет battle перед сохранением — тогда helper фиксирует возрождение.
    const settled: GameState = { ...down, battle: null };
    const res = worldCompleteLegacyActivity(settled);
    expect(res.ok).toBe(true);
    expect(res.respawned).toBe(true);
    expect(res.relocated).toBe(false);
    expect(res.state.locationId).toBe('loc_shelter12');
    expect(res.state.world!.visited).toEqual(['loc_shelter12']);
    expect(res.state.world!.permits).toEqual([]);
    expect(res.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(validateWorldSave(res.state)).toBe(true);
  });

  it('штатное возрождение сбрасывает и допуски Соли, даже если цель переноса была в Соли', () => {
    // Старый поход из Соли, герой умер: в Убежище, ни Соли, ни Кузни.
    const { state: deferred } = migrated(addDungeon(makeV3('loc_salt', 12, 0), 'dungeon_salt_mines'));
    const out = { ...deferred, dungeon: null };
    const down = applyDefeatWithXp(out, 0, NOW + 5).state;
    expect(down.locationId).toBe('loc_shelter12');
    const res = worldCompleteLegacyActivity(down);
    expect(res.ok).toBe(true);
    expect(res.respawned).toBe(true);
    expect(res.relocated).toBe(false);
    expect(res.state.world!.permits).toEqual([]);
    expect(res.state.world!.visited).toEqual(['loc_shelter12']);
    expect(res.state.migration).toEqual({ sourceVersion: 3, migratedAt: NOW });
    expect(validateWorldSave(res.state)).toBe(true);
  });
});

// ---------- Ошибки helper ----------

describe('#21 · worldCompleteLegacyActivity: отказы без изменений', () => {
  it('без pendingRelocation (немедленный перенос, новый v4) → отказ, state тот же', () => {
    const immediate = migrated(makeV3('loc_salt', 10, 0)).state;
    const before = JSON.stringify(immediate);
    const res = worldCompleteLegacyActivity(immediate);
    expect(res.ok).toBe(false);
    expect(res.error).toBeTruthy();
    expect(res.relocated).toBe(false);
    expect(res.respawned).toBe(false);
    expect(res.locationId).toBeUndefined();
    expect(res.state).toBe(immediate);
    expect(JSON.stringify(immediate)).toBe(before);

    const fresh = createWorldInitialState('Новый', 0, NOW, 7);
    const freshRes = worldCompleteLegacyActivity(fresh);
    expect(freshRes.ok).toBe(false);
    expect(freshRes.state).toBe(fresh);
    expect(freshRes.relocated).toBe(false);
    expect(freshRes.respawned).toBe(false);
  });

  it('герой оказался в другой локации → отказ без изменений (маршрут не выдумывается)', () => {
    const { state: deferred } = migrated(seasonedFieldBattle(makeV3('loc_kuznya', 20, 0)));
    const moved: GameState = { ...deferred, battle: null, locationId: 'loc_salt' };
    const before = JSON.stringify(moved);
    const res = worldCompleteLegacyActivity(moved);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/другой локации/);
    expect(res.relocated).toBe(false);
    expect(res.respawned).toBe(false);
    expect(res.state).toBe(moved);
    expect(JSON.stringify(moved)).toBe(before);
    expect(res.state.locationId).toBe('loc_salt');
    expect(res.state.world!.visited).toEqual([]);
    expect(res.state.world!.permits).toEqual([]);
    expect(res.state.migration!.pendingRelocation).toBeDefined();
  });

  it('повреждённое pendingRelocation (неизвестная цель, нет legacyLocationId, битые permits) → отказ без изменений', () => {
    const { state: deferred } = migrated(seasonedFieldBattle(makeV3('loc_kuznya', 20, 0)));
    const cleared: GameState = { ...deferred, battle: null };

    const badTarget = corruptPending(cleared, (p) => {
      p.locationId = 'loc_unknown';
    });
    let res = worldCompleteLegacyActivity(badTarget);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/локаци/);
    expect(res.state).toBe(badTarget);
    expect(badTarget.migration!.pendingRelocation).toBeDefined();

    const noLegacy = corruptPending(cleared, (p) => {
      delete p.legacyLocationId;
    });
    res = worldCompleteLegacyActivity(noLegacy);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/переселен/);
    expect(res.state).toBe(noLegacy);

    const badPermits = corruptPending(cleared, (p) => {
      p.permits = 'salt';
    });
    res = worldCompleteLegacyActivity(badPermits);
    expect(res.ok).toBe(false);
    expect(res.state).toBe(badPermits);
    expect(res.state.world!.visited).toEqual([]);

    const badPermitValue = corruptPending(cleared, (p) => {
      p.permits = ['gold'];
    });
    res = worldCompleteLegacyActivity(badPermitValue);
    expect(res.ok).toBe(false);
    expect(res.state).toBe(badPermitValue);
  });

  it('отсутствующий world или битый pendingRelocation=null → отказ без изменений', () => {
    const { state: deferred } = migrated(seasonedFieldBattle(makeV3('loc_kuznya', 20, 0)));
    const cleared: GameState = { ...deferred, battle: null };
    const noWorld: GameState = { ...cleared, world: undefined };
    const res = worldCompleteLegacyActivity(noWorld);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/мир/);
    expect(res.state).toBe(noWorld);
    expect(noWorld.migration!.pendingRelocation).toBeDefined();

    const nullPending: GameState = {
      ...cleared,
      migration: { ...cleared.migration!, pendingRelocation: null as unknown as NonNullable<GameState['migration']>['pendingRelocation'] },
    };
    const res2 = worldCompleteLegacyActivity(nullPending);
    expect(res2.ok).toBe(false);
    expect(res2.state).toBe(nullPending);
    expect(res2.relocated).toBe(false);
    expect(res2.respawned).toBe(false);
  });
});

// ---------- validateWorldSave ----------

describe('#21 · validateWorldSave', () => {
  const fresh = createWorldInitialState('Новый', 0, NOW, 77);
  const immediate = migrated(makeV3('loc_salt', 10, 0)).state;
  const deferred = migrated(seasonedFieldBattle(makeV3('loc_kuznya', 20, 0))).state;

  it('принимает результат миграции (сейчас и с отложенным переносом), состояние после helper и новый v4', () => {
    expect(validateWorldSave(immediate)).toBe(true);
    expect(validateWorldSave(deferred)).toBe(true);
    expect(validateWorldSave(fresh)).toBe(true);
    expect(validateWorldSave(migrated(makeV3('loc_ashfield', 10, 0)).state)).toBe(true);
    expect(validateWorldSave(migrated(addDungeon(makeV3('loc_salt', 12, 0), 'dungeon_salt_mines')).state)).toBe(true);
    const after = worldCompleteLegacyActivity({ ...deferred, battle: null }).state;
    expect(validateWorldSave(after)).toBe(true);
    // migrateV3ToV4 всегда возвращает состояние, проходящее validateWorldSave.
    for (const raw of [
      makeV3('loc_kuznya', 20, 3194, 'kontur', true),
      startTravel(makeV3('loc_salt_tract', 10, 0), 'loc_ashfield', NOW),
      richV3(),
    ]) {
      const result = migrateV3ToV4(raw, NOW);
      expect(result.state).not.toBeNull();
      expect(validateWorldSave(result.state)).toBe(true);
    }
  });

  it('новый v4 без migration/pendingRewards допустим; необязательные старые поля не мешают', () => {
    expect(fresh.migration).toBeUndefined();
    expect(validateWorldSave({ ...fresh, migration: undefined })).toBe(true);
    const withoutPending = JSON.parse(JSON.stringify(fresh)) as Record<string, unknown>;
    delete withoutPending.pendingRewards;
    expect(validateWorldSave(withoutPending)).toBe(true);
    expect(validateWorldSave({ ...fresh, pendingRewards: undefined })).toBe(true);
    expect(validateWorldSave({ ...fresh, travel: null, battleSource: 'location', someOldField: 1 })).toBe(true);
    expect(
      validateWorldSave({
        ...fresh,
        pendingRewards: [{ itemId: 'p_small_stim', source: 'quest', uid: 'it_pending_1' }],
      }),
    ).toBe(true);
    expect(validateWorldSave({ ...fresh, world: { ...fresh.world!, seed: 4294967295, serial: 12, rewardSerial: 34 } })).toBe(true);
    expect(validateWorldSave(brokenSave(immediate, (s) => {
      (s.world as Record<string, unknown>).encounters = { loc_dump: [] };
      (s.world as Record<string, unknown>).permits = [];
      (s.world as Record<string, unknown>).visited = [];
    }))).toBe(true);
    expect(validateWorldSave({ ...fresh, dungeon: null, battle: null })).toBe(true);
    // Неполный поход (без seed/позиции/resolved) не должен проходить проверку: экран похода упал бы после загрузки.
    expect(validateWorldSave({ ...fresh, dungeon: { dungeonId: 'dungeon_bunker' } as unknown as GameState['dungeon'] })).toBe(false);
  });

  it('отклоняет v3, v2, не-v4, отсутствие мира и неверную схему/счётчики', () => {
    expect(validateWorldSave(makeV3('loc_salt', 10, 0))).toBe(false);
    expect(validateWorldSave(createInitialState('ark', 'Старый', 0, NOW))).toBe(false);
    expect(validateWorldSave(createStageAInitialState('Мигрант', 2, NOW))).toBe(false);
    expect(validateWorldSave({ ...immediate, version: 3 })).toBe(false);
    expect(validateWorldSave({ ...immediate, version: 5 })).toBe(false);
    expect(validateWorldSave({ ...fresh, version: 2 })).toBe(false);
    for (const raw of [null, undefined, [], {}, 'v4', 4, { version: 4 }]) {
      expect(validateWorldSave(raw)).toBe(false);
    }
    expect(validateWorldSave(brokenSave(immediate, (s) => { delete s.world; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { s.world = null; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { s.world = []; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { s.world = 'world'; }))).toBe(false);
    for (const schema of [0, 2, '1', null, undefined]) {
      expect(validateWorldSave(brokenSave(immediate, (s) => { (s.world as Record<string, unknown>).schema = schema; })), `schema=${String(schema)}`).toBe(false);
    }
    const badNumbers: [string, unknown][] = [
      ['seed', -1],
      ['seed', 1.5],
      ['seed', '1'],
      ['seed', null],
      ['serial', -1],
      ['serial', 1.5],
      ['serial', '0'],
      ['rewardSerial', -1],
      ['rewardSerial', 0.5],
      ['rewardSerial', null],
    ];
    for (const [key, value] of badNumbers) {
      expect(validateWorldSave(brokenSave(immediate, (s) => { (s.world as Record<string, unknown>)[key] = value; })), `${key}=${String(value)}`).toBe(false);
    }
    expect(validateWorldSave({ ...immediate, version: 3, world: immediate.world })).toBe(false);
  });

  it('отклоняет битые visited/permits/encounters и pendingRewards', () => {
    const badWorldFields: [string, unknown][] = [
      ['visited', 'loc_salt'],
      ['visited', [1]],
      ['visited', ['loc_nowhere']],
      ['visited', ['loc_ashfield']],
      ['visited', null],
      ['permits', 'salt'],
      ['permits', ['gold']],
      ['permits', ['salt', 1]],
      ['permits', null],
      ['encounters', []],
      ['encounters', null],
      ['encounters', 'x'],
      ['encounters', { loc_dump: 'x' }],
      ['encounters', { loc_dump: null }],
      ['encounters', undefined],
    ];
    for (const [key, value] of badWorldFields) {
      expect(
        validateWorldSave(brokenSave(immediate, (s) => { (s.world as Record<string, unknown>)[key] = value; })),
        `${key}=${JSON.stringify(value)}`,
      ).toBe(false);
    }
    // По правилу «pendingRewards — массив» проверяется только форма массива, не содержимое.
    for (const value of ['x', null, {}, 5]) {
      expect(validateWorldSave({ ...fresh, pendingRewards: value as unknown })).toBe(false);
    }
  });

  it('отклоняет битые migration/pendingRelocation, но принимает перенос без pending', () => {
    expect(validateWorldSave(brokenSave(immediate, (s) => { s.migration = null; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { s.migration = 'm'; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { s.migration = []; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { s.migration = {}; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { (s.migration as Record<string, unknown>).sourceVersion = 2; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { (s.migration as Record<string, unknown>).sourceVersion = '3'; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { (s.migration as Record<string, unknown>).migratedAt = 'now'; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { (s.migration as Record<string, unknown>).migratedAt = Number.NaN; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { delete (s.migration as Record<string, unknown>).migratedAt; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { (s.migration as Record<string, unknown>).pendingRelocation = null; }))).toBe(false);
    expect(validateWorldSave(brokenSave(immediate, (s) => { (s.migration as Record<string, unknown>).pendingRelocation = 'x'; }))).toBe(false);
    // Валидный pending поверх немедленного переноса — структура корректна.
    expect(validateWorldSave(brokenSave(immediate, (s) => {
      (s.migration as Record<string, unknown>).pendingRelocation = {
        locationId: 'loc_salt',
        permits: ['salt'],
        legacyLocationId: 'loc_salt',
      };
    }))).toBe(true);

    // Битые pending на базе отложенного переноса.
    expect(validateWorldSave(brokenSave(deferred, (s) => {
      delete ((s.migration as Record<string, unknown>).pendingRelocation as Record<string, unknown>).legacyLocationId;
    }))).toBe(false);
    expect(validateWorldSave(brokenSave(deferred, (s) => {
      ((s.migration as Record<string, unknown>).pendingRelocation as Record<string, unknown>).locationId = 42;
    }))).toBe(false);
    expect(validateWorldSave(brokenSave(deferred, (s) => {
      ((s.migration as Record<string, unknown>).pendingRelocation as Record<string, unknown>).permits = 'salt';
    }))).toBe(false);
    expect(validateWorldSave(brokenSave(deferred, (s) => {
      ((s.migration as Record<string, unknown>).pendingRelocation as Record<string, unknown>).permits = ['unknown'];
    }))).toBe(false);
    expect(validateWorldSave(deferred)).toBe(true);
  });

  it('фракция/hasSworn: допустимы null и пять фракций; старые ID и битые значения отклоняются', () => {
    for (const faction of ['ark', 'ash', 'rusted', 'anarchy', 'circuit', 'unknown', 5, undefined]) {
      const raw = { ...fresh, character: { ...fresh.character, faction: faction as Faction } };
      expect(validateWorldSave(raw), `faction=${String(faction)}`).toBe(false);
    }
    for (const faction of ['ustav', 'pepel', 'anarhiya', 'kontur', 'oskolki', null] as Faction[]) {
      const raw = { ...fresh, character: { ...fresh.character, faction } };
      expect(validateWorldSave(raw), `faction=${String(faction)}`).toBe(true);
    }
    expect(validateWorldSave({ ...fresh, character: { ...fresh.character, hasSworn: 'false' as unknown as boolean } })).toBe(false);
    expect(validateWorldSave({ ...fresh, character: { ...fresh.character, hasSworn: undefined } })).toBe(false);
    expect(validateWorldSave(brokenSave(fresh, (s) => { delete (s.character as Record<string, unknown>).hasSworn; }))).toBe(false);
    // Допустимый v4-герой с Контуром 20+.
    expect(validateWorldSave({ ...fresh, character: { ...fresh.character, faction: 'kontur', hasSworn: true } })).toBe(true);
  });

  it('dungeon/battle: null или объект допустимы, не-объекты отклоняются', () => {
    expect(validateWorldSave({ ...fresh, dungeon: 'x' as unknown as GameState['dungeon'] })).toBe(false);
    expect(validateWorldSave({ ...fresh, dungeon: [] as unknown as GameState['dungeon'] })).toBe(false);
    expect(validateWorldSave({ ...fresh, dungeon: 5 as unknown as GameState['dungeon'] })).toBe(false);
    expect(validateWorldSave({ ...fresh, battle: 'x' as unknown as GameState['battle'] })).toBe(false);
    expect(validateWorldSave({ ...fresh, battle: [] as unknown as GameState['battle'] })).toBe(false);
    expect(validateWorldSave({ ...fresh, battle: 5 as unknown as GameState['battle'] })).toBe(false);
    expect(validateWorldSave({ ...fresh, dungeon: null })).toBe(true);
    expect(validateWorldSave({ ...fresh, battle: null })).toBe(true);
    expect(validateWorldSave({ ...fresh, battle: undefined })).toBe(true);
    expect(validateWorldSave(deferred)).toBe(true);
    expect(validateWorldSave(migrated(addDungeon(makeV3('loc_salt', 12, 0), 'dungeon_salt_mines', 'en_boss_psionic')).state)).toBe(true);
  });
});

/** Заметки отчёта одной строкой — для проверок пояснений. */
function notesOf(report: WorldMigrationReport): string[] {
  expect(Array.isArray(report.notes)).toBe(true);
  expect(report.notes.length).toBeGreaterThan(0);
  return report.notes;
}
