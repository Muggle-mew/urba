// #21: состояние мира v4 — встречи, масштабирование врагов, бой из карточки, посещения.
import {
  WORLD21_ENCOUNTER_BY_NODE,
  WORLD21_ENEMY_BY_ID,
  WORLD21_LOCATION_BY_ID,
  worldEnemyRewards,
  worldBossRewards,
  type EncounterState,
  type EnemyDef,
  type GameState,
  type WorldEncounterRow,
  type WorldState,
} from '@urba/shared';
import { createBattle } from '../combat';
import { createRng } from '../rng';
import { createStageAInitialState } from '../progression';

function hashSeed(a: number, b: number, c: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  for (const v of [b, c]) {
    h = (h ^ (((v >>> 0) + 0x9e3779b9 + ((h << 6) >>> 0) + (h >>> 2)) >>> 0)) >>> 0;
  }
  return h >>> 0;
}

function levelForRow(state: GameState, row: WorldEncounterRow, rngSeed: number): number {
  if (row.fixedLevel !== undefined) return row.fixedLevel;
  if (row.levelOneWhileHeroFirst && state.character.level === 1) return 1;
  const rng = createRng(rngSeed);
  const spread = 2;
  return Math.max(1, Math.min(30, row.baseLevel + rng.int(-spread, spread)));
}

function makeCard(
  state: GameState,
  nodeId: string,
  row: WorldEncounterRow,
  serial: number,
  rowIndex: number,
): EncounterState {
  const rngSeed = hashSeed(state.world?.seed ?? 1, serial, rowIndex + 1);
  const level = levelForRow(state, row, rngSeed);
  return {
    id: `enc_${nodeId.replace(/^loc_/, '')}_${row.species.replace(/^en_/, '')}_${serial}`,
    species: row.species,
    nodeId,
    level,
    seed: hashSeed(state.world?.seed ?? 1, serial, rowIndex + 1009),
  };
}

/**
 * Создаёт карточки встреч узла при первом прибытии/показе. Для Свалки при герое 1-го уровня
 * крыса гарантированно 1-го уровня; у Убежища рейдер всегда 1-го уровня.
 */
export function worldEnsureEncounters(state: GameState, nodeId: string = state.locationId): GameState {
  const world = state.world;
  if (!world) return state;
  const table = WORLD21_ENCOUNTER_BY_NODE[nodeId];
  if (!table) return state;
  if (world.encounters[nodeId]) return state;
  const cards: EncounterState[] = [];
  let serial = world.serial;
  table.rows.forEach((row, index) => {
    serial += 1;
    cards.push(makeCard(state, nodeId, row, serial, index));
  });
  return {
    ...state,
    world: {
      ...world,
      serial,
      encounters: { ...world.encounters, [nodeId]: cards },
    },
  };
}

/** Отмечает прибытие в узел и создаёт его встречи. */
export function worldArrive(state: GameState, nodeId: string): GameState {
  const world = state.world;
  if (!world || !WORLD21_LOCATION_BY_ID[nodeId]) return state;
  const visited = world.visited.includes(nodeId) ? world.visited : [...world.visited, nodeId];
  const withVisited: GameState = { ...state, world: { ...world, visited } };
  return worldEnsureEncounters(withVisited, nodeId);
}

export interface FoundEncounter {
  nodeId: string;
  index: number;
  encounter: EncounterState;
}

export function worldFindEncounter(state: GameState, encounterId: string): FoundEncounter | undefined {
  const world = state.world;
  if (!world) return undefined;
  for (const [nodeId, cards] of Object.entries(world.encounters)) {
    const index = cards.findIndex((card) => card.id === encounterId);
    if (index >= 0) return { nodeId, index, encounter: cards[index] };
  }
  return undefined;
}

/** Заменяет завершённую карточку новой встречей того же вида и узла. */
export function worldRegenerateEncounter(state: GameState, encounterId: string): GameState {
  const world = state.world;
  if (!world) return state;
  const found = worldFindEncounter(state, encounterId);
  if (!found) return state;
  const table = WORLD21_ENCOUNTER_BY_NODE[found.nodeId];
  const rowIndex = table?.rows.findIndex((row) => row.species === found.encounter.species) ?? -1;
  if (!table || rowIndex < 0) return state;
  const serial = world.serial + 1;
  const card = makeCard(state, found.nodeId, table.rows[rowIndex], serial, rowIndex);
  const cards = [...(world.encounters[found.nodeId] ?? [])];
  cards[found.index] = card;
  return {
    ...state,
    world: {
      ...world,
      serial,
      encounters: { ...world.encounters, [found.nodeId]: cards },
    },
  };
}

/** Масштабирование обычного вида по формуле #21; боссы фиксированы. */
export function scaleWorldEnemy(speciesId: string, level: number): EnemyDef {
  const base = WORLD21_ENEMY_BY_ID[speciesId];
  if (!base) throw new Error(`Неизвестный вид противника: ${speciesId}`);
  const M = Math.max(1, Math.min(30, Math.floor(level)));
  if (base.boss) {
    return {
      ...base,
      stats: { ...base.stats },
      armor: { ...base.armor },
      abilities: [...base.abilities],
      rewards: { ...base.rewards, ...worldBossRewards(base.level), ...(base.rewards.itemId ? { itemId: base.rewards.itemId } : {}) },
    };
  }
  const R = base.baseLevel ?? base.level;
  const delta = M - R;
  const step = Math.floor(delta / 4);
  return {
    ...base,
    level: M,
    maxHp: Math.max(1, base.maxHp + 5 * delta),
    minDamage: Math.max(1, base.minDamage + step),
    maxDamage: Math.max(1, base.maxDamage + step),
    armor: {
      1: Math.max(0, base.armor[1] + step),
      2: Math.max(0, base.armor[2] + step),
      3: Math.max(0, base.armor[3] + step),
      4: Math.max(0, base.armor[4] + step),
    },
    stats: { ...base.stats },
    abilities: [...base.abilities],
    rewards: {
      ...worldEnemyRewards(M),
      ...(base.rewards.itemId ? { itemId: base.rewards.itemId } : {}),
    },
  };
}

/** Бой с карточкой встречи из мира. */
export function createWorldEncounterBattle(state: GameState, encounterId: string, seed: number): ReturnType<typeof createBattle> {
  const found = worldFindEncounter(state, encounterId);
  if (!found) throw new Error('Встреча не найдена');
  const def = scaleWorldEnemy(found.encounter.species, found.encounter.level);
  return createBattle(state, found.encounter.species, seed, {
    enemy: def,
    rewards: { ...def.rewards },
    encounterId,
    rules: 'v4',
  });
}

/** Отметка завершённой встречи: заменяет карточку (победа, поражение или ничья). */
export function worldResolveEncounter(state: GameState, encounterId: string): GameState {
  return worldRegenerateEncounter(state, encounterId);
}

/** Новая игра #21 (схема v4): нейтральный герой, мир с первой встречей у Убежища. */
export function createWorldInitialState(
  name: string,
  avatarIndex: number,
  now: number = Date.now(),
  seed: number = (now ^ 0x51ed270b) >>> 0,
): GameState {
  const base = createStageAInitialState(name, avatarIndex, now);
  const world: WorldState = {
    schema: 1,
    seed: seed >>> 0,
    serial: 0,
    rewardSerial: 0,
    visited: [],
    permits: [],
    encounters: {},
  };
  const initial: GameState = {
    ...base,
    version: 4,
    world,
    pendingRewards: [],
  };
  return worldArrive(initial, initial.locationId);
}
