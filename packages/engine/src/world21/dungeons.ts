// #21: подземелья мира v4. Пять подземелий из WORLD21_DUNGEONS, 3 этажа × 4 комнаты,
// распределение 50% бой / 20% сундук / 15% ловушка / 15% привал, фиксированные уровни
// противников в комнатах и босс в последней комнате третьего этажа.
// Старый dungeon.ts (v2/v3) не изменяется; все экспорты здесь с префиксом world.
// Функции похода работают только с state.dungeon.rules === 'v4': старый поход (после переноса
// v3→v4 у него rules: 'v3' или поле отсутствует) продолжает обслуживаться старым dungeon.ts.
import {
  BALANCE,
  WORLD21_DUNGEON_BY_ID,
  WORLD21_ENEMY_BY_ID,
  WORLD21_LOCATION_BY_ID,
  type BattleRewards,
  type BattleState,
  type DungeonDef,
  type DungeonRoomDef,
  type DungeonState,
  type GameState,
  type Rng,
} from '@urba/shared';
import { createBattle } from '../combat';
import { effectiveStats, recalcDerived } from '../progression';
import { createRng } from '../rng';
import { worldBossTrophyItem, worldGrantItemReward } from './rewards';
import { scaleWorldEnemy } from './world-state';

export interface WorldDungeonResult {
  state: GameState;
  ok: boolean;
  error?: string;
  gold?: number;
  itemName?: string;
  itemPending?: boolean;
  damage?: number;
  dodged?: boolean;
  healedHp?: number;
  healedSpirit?: number;
}

export interface WorldAdvanceResult {
  state: GameState;
  completed: boolean;
  ok: boolean;
  error?: string;
}

/** Единый текст отказа для действий v4 над старым походом (rules !== 'v4'). */
const LEGACY_DUNGEON_ERROR = 'Поход идёт по старым правилам (v3) — действия подземелий v4 для него недоступны';

/** Ключ комнаты вида 'f<floor>r<roomIndex>'. */
export function worldRoomKey(floor: number, roomIndex: number): string {
  return `f${floor}r${roomIndex}`;
}

function clampLevel(level: number): number {
  return Math.max(1, Math.min(30, level));
}

/** Базовый уровень обычных комнат этажа. Для подземелий #21 всегда задан floorBaseLevels. */
function floorBaseLevel(def: DungeonDef, floor: number): number {
  return def.floorBaseLevels?.[floor] ?? def.levelRange[0] + floor;
}

/**
 * Детерминированная генерация всех этажей от seed.
 * Вид комнаты — тот же локальный mulberry32 и те же пороги, что у старого generateDungeon:
 * localSeed = seed*31 + floor*7 + roomIndex; <0.5 бой, <0.7 сундук, <0.85 ловушка, иначе привал.
 * Уровень боевой комнаты — base(этаж) ± levelSpread, отсечение 1..30; выбирается отдельным
 * производным зерном (localSeed ^ 0x9e3779b9), чтобы не сдвигать распределение видов комнат.
 */
export function worldGenerateDungeon(dungeonId: string, seed: number): { floors: DungeonRoomDef[][] } {
  const def = WORLD21_DUNGEON_BY_ID[dungeonId];
  if (!def) throw new Error(`Неизвестное подземелье: ${dungeonId}`);
  const boss = WORLD21_ENEMY_BY_ID[def.bossId];
  if (!boss) throw new Error(`Неизвестный босс подземелья: ${def.bossId}`);
  if (def.enemyPool.length === 0) throw new Error(`У подземелья «${def.name}» пустой пул противников`);
  const spread = def.levelSpread ?? 2;
  const floors: DungeonRoomDef[][] = [];
  let combatCounter = 0;
  for (let floor = 0; floor < def.floors; floor++) {
    const rooms: DungeonRoomDef[] = [];
    for (let roomIndex = 0; roomIndex < def.roomsPerFloor; roomIndex++) {
      const isLastRoomOfLastFloor = floor === def.floors - 1 && roomIndex === def.roomsPerFloor - 1;
      if (isLastRoomOfLastFloor) {
        // Босс фиксирован: уровень берётся из данных вида, а не из разброса этажа.
        rooms.push({ kind: 'boss', enemyId: def.bossId, enemyLevel: boss.level });
        continue;
      }
      const localSeed = (Math.imul(seed >>> 0, 31) + floor * 7 + roomIndex) >>> 0;
      const roll = createRng(localSeed).next();
      let kind: DungeonRoomDef['kind'];
      if (roll < 0.5) kind = 'combat';
      else if (roll < 0.7) kind = 'chest';
      else if (roll < 0.85) kind = 'hazard';
      else kind = 'rest';
      if (kind === 'combat') {
        // Противник — по кругу пула; счётчик растёт по всем боевым комнатам, босс его не сдвигает.
        const pool = def.enemyPool;
        const enemyId = pool[(floor + combatCounter) % pool.length];
        combatCounter += 1;
        const levelSeed = (localSeed ^ 0x9e3779b9) >>> 0;
        const offset = createRng(levelSeed).int(-spread, spread);
        const enemyLevel = clampLevel(floorBaseLevel(def, floor) + offset);
        rooms.push({ kind, enemyId, enemyLevel });
      } else {
        // Не-боевые комнаты не содержат данных противника.
        rooms.push({ kind });
      }
    }
    floors.push(rooms);
  }
  return { floors };
}

/**
 * Вход в подземелье v4. Доступен только из локации входа (def.locationId).
 * Повторный вход при активном походе ничего не меняет (как старый enterDungeon).
 */
export function worldEnterDungeon(
  state: GameState,
  dungeonId: string,
  seed?: number,
  now: number = Date.now(),
): GameState {
  if (state.version < 4) {
    throw new Error('Подземелья мира доступны только в новом мире (нужна версия сохранения 4 и выше)');
  }
  if (!state.world) throw new Error('В сохранении нет данных мира — вход в подземелье недоступен');
  const def = WORLD21_DUNGEON_BY_ID[dungeonId];
  if (!def) throw new Error(`Неизвестное подземелье: ${dungeonId}`);
  if (state.dungeon) return state;
  if (state.locationId !== def.locationId) {
    const here = WORLD21_LOCATION_BY_ID[state.locationId]?.name ?? state.locationId;
    const required = WORLD21_LOCATION_BY_ID[def.locationId]?.name ?? def.locationId;
    throw new Error(
      `Вход в подземелье «${def.name}» возможен только из локации «${required}» (сейчас вы в «${here}»)`,
    );
  }
  const actualSeed = seed ?? ((now ^ Math.floor(Math.random() * 1_000_000_000)) >>> 0);
  const dungeon: DungeonState = {
    dungeonId,
    seed: actualSeed,
    floor: 0,
    roomIndex: 0,
    resolved: [],
    rules: 'v4',
  };
  return { ...state, dungeon };
}

/** Выход из подземелья: снимает активный поход (без похода состояние не меняется). */
export function worldExitDungeon(state: GameState): GameState {
  // Старый поход выходит через старый exitDungeon; v4-функция его не трогает.
  if (!state.dungeon || state.dungeon.rules !== 'v4') return state;
  return { ...state, dungeon: null };
}

/**
 * Определение активного подземелья v4.
 * undefined — без похода, для старого похода (rules !== 'v4') или неизвестного id.
 */
export function worldCurrentDungeon(state: GameState): DungeonDef | undefined {
  const d = state.dungeon;
  if (!d || d.rules !== 'v4') return undefined;
  return WORLD21_DUNGEON_BY_ID[d.dungeonId];
}

/** Текущая комната похода v4: генерируется детерминированно из seed; старый поход и вне похода — null. */
export function worldCurrentRoom(state: GameState): DungeonRoomDef | null {
  const d = state.dungeon;
  if (!d || d.rules !== 'v4') return null;
  if (!WORLD21_DUNGEON_BY_ID[d.dungeonId]) return null;
  const gen = worldGenerateDungeon(d.dungeonId, d.seed);
  return gen.floors[d.floor]?.[d.roomIndex] ?? null;
}

export function worldIsRoomResolved(state: GameState, floor: number, roomIndex: number): boolean {
  const d = state.dungeon;
  if (!d || d.rules !== 'v4') return false;
  return d.resolved.includes(worldRoomKey(floor, roomIndex));
}

/** Помечает текущую комнату похода v4 пройденной (идемпотентно; старый поход не меняется). */
export function worldMarkRoomResolved(state: GameState): GameState {
  const d = state.dungeon;
  if (!d || d.rules !== 'v4') return state;
  const key = worldRoomKey(d.floor, d.roomIndex);
  if (d.resolved.includes(key)) return state;
  return { ...state, dungeon: { ...d, resolved: [...d.resolved, key] } };
}

/**
 * Сундук: крышки в пределах BALANCE.dungeon и шанс малого стимулятора.
 * Предмет выдаётся через общий механизм наград: при полной сумке он уходит в pendingRewards,
 * но itemName всё равно возвращается (itemPending: true), чтобы интерфейс показал находку.
 */
export function worldResolveChest(state: GameState, rng: Rng): WorldDungeonResult {
  const d = state.dungeon;
  if (!d) return { state, ok: false, error: 'Вы не в подземелье' };
  if (d.rules !== 'v4') return { state, ok: false, error: LEGACY_DUNGEON_ERROR };
  const room = worldCurrentRoom(state);
  if (!room || room.kind !== 'chest') return { state, ok: false, error: 'Здесь нет сундука' };
  const key = worldRoomKey(d.floor, d.roomIndex);
  if (d.resolved.includes(key)) return { state, ok: false, error: 'Сундук уже открыт' };

  const cfg = BALANCE.dungeon;
  const gold = rng.int(cfg.chestGoldMin, cfg.chestGoldMax);
  let next: GameState = { ...state, gold: state.gold + gold };
  let itemName: string | undefined;
  let itemPending: boolean | undefined;
  if (rng.chance(cfg.chestItemChance)) {
    const grant = worldGrantItemReward(next, 'p_small_stim', 'dungeon_chest');
    if (grant.ok) {
      next = grant.state;
      itemName = grant.itemName;
      itemPending = grant.pending;
    }
  }
  // Комната отмечается пройденной в любом случае: золото и предмет уже начислены.
  next = { ...next, dungeon: { ...d, resolved: [...d.resolved, key] } };
  return { state: next, ok: true, gold, itemName, itemPending };
}

/** Ловушка: шанс увернуться от ловкости, иначе урон от maxHp (не ниже 1 HP). */
export function worldResolveHazard(state: GameState, rng: Rng): WorldDungeonResult {
  const d = state.dungeon;
  if (!d) return { state, ok: false, error: 'Вы не в подземелье' };
  if (d.rules !== 'v4') return { state, ok: false, error: LEGACY_DUNGEON_ERROR };
  const room = worldCurrentRoom(state);
  if (!room || room.kind !== 'hazard') return { state, ok: false, error: 'Здесь нет ловушки' };
  const key = worldRoomKey(d.floor, d.roomIndex);
  if (d.resolved.includes(key)) return { state, ok: false, error: 'Ловушка уже пройдена' };

  const cfg = BALANCE.dungeon;
  const stats = effectiveStats(state.character, state.equipment);
  const dodgeChance = Math.min(0.95, cfg.hazardDodgeBase + stats.dexterity * cfg.hazardDodgePerDex);
  const dodged = rng.chance(dodgeChance);
  const derived = recalcDerived(state.character, state.equipment);
  const damage = dodged ? 0 : Math.round(derived.maxHp * cfg.hazardDamagePercent);
  const hp = dodged ? state.character.hp : Math.max(1, state.character.hp - damage);
  const next: GameState = {
    ...state,
    character: { ...state.character, hp },
    dungeon: { ...d, resolved: [...d.resolved, key] },
  };
  return { state: next, ok: true, dodged, damage };
}

/** Привал: восстанавливает долю здоровья и духа, не выше максимумов. */
export function worldResolveRest(state: GameState): WorldDungeonResult {
  const d = state.dungeon;
  if (!d) return { state, ok: false, error: 'Вы не в подземелье' };
  if (d.rules !== 'v4') return { state, ok: false, error: LEGACY_DUNGEON_ERROR };
  const room = worldCurrentRoom(state);
  if (!room || room.kind !== 'rest') return { state, ok: false, error: 'Здесь негде отдохнуть' };
  const key = worldRoomKey(d.floor, d.roomIndex);
  if (d.resolved.includes(key)) return { state, ok: false, error: 'Здесь уже отдохнули' };

  const cfg = BALANCE.dungeon;
  const derived = recalcDerived(state.character, state.equipment);
  const hpBefore = state.character.hp;
  const spiritBefore = state.character.spirit;
  const hp = Math.min(derived.maxHp, state.character.hp + Math.round(derived.maxHp * cfg.restHpPercent));
  const spirit = Math.min(
    derived.maxSpirit,
    state.character.spirit + Math.round(derived.maxSpirit * cfg.restSpiritPercent),
  );
  const next: GameState = {
    ...state,
    character: { ...state.character, hp, spirit, hpUpdatedAt: Date.now() },
    dungeon: { ...d, resolved: [...d.resolved, key] },
  };
  return { state: next, ok: true, healedHp: hp - hpBefore, healedSpirit: spirit - spiritBefore };
}

/** Переход к следующей комнате/этажу. Требует, чтобы текущая комната была пройдена. */
export function worldAdvanceRoom(state: GameState): WorldAdvanceResult {
  const d = state.dungeon;
  if (!d) return { state, completed: false, ok: false, error: 'Вы не в подземелье' };
  if (d.rules !== 'v4') return { state, completed: false, ok: false, error: LEGACY_DUNGEON_ERROR };
  const def = WORLD21_DUNGEON_BY_ID[d.dungeonId];
  if (!def) return { state, completed: false, ok: false, error: 'Неизвестное подземелье' };
  const key = worldRoomKey(d.floor, d.roomIndex);
  if (!d.resolved.includes(key)) {
    return { state, completed: false, ok: false, error: 'Сначала завершите комнату' };
  }
  let floor = d.floor;
  let roomIndex = d.roomIndex + 1;
  if (roomIndex >= def.roomsPerFloor) {
    floor += 1;
    roomIndex = 0;
  }
  if (floor >= def.floors) {
    // Последняя комната последнего этажа пройдена — поход завершён.
    return { state: { ...state, dungeon: null }, completed: true, ok: true };
  }
  return {
    state: { ...state, dungeon: { ...d, floor, roomIndex } },
    completed: false,
    ok: true,
  };
}

/**
 * Бой из текущей комнаты похода v4. Создаёт BattleState, но не меняет state и не начисляет
 * награды (это делает worldApplyVictoryRewards после победы). Обычные противники
 * масштабируются от опорного уровня (scaleWorldEnemy), босс фиксирован и получает фазу 2.
 * Для обычной комнаты награды — награды масштабированного вида (старые дропы сохраняются,
 * новые обычные виды — без дропа). Для босса — опыт/крышки босса и трофей серии его уровня
 * (у Псионика-Владыки — именной пулемёт), а не старые дропы.
 */
export function createWorldDungeonBattle(state: GameState, seed: number): BattleState {
  const d = state.dungeon;
  if (!d) throw new Error('Вы не в подземелье');
  if (d.rules !== 'v4') throw new Error(LEGACY_DUNGEON_ERROR);
  const def = WORLD21_DUNGEON_BY_ID[d.dungeonId];
  if (!def) throw new Error('Неизвестное подземелье');
  const room = worldCurrentRoom(state);
  if (!room) throw new Error('Текущая комната не найдена');
  if (room.kind !== 'combat' && room.kind !== 'boss') throw new Error('В этой комнате нет боя');
  const enemyId = room.enemyId;
  if (!enemyId) throw new Error('В комнате не указан противник');
  const baseEnemy = WORLD21_ENEMY_BY_ID[enemyId];
  if (!baseEnemy) throw new Error(`Неизвестный вид противника: ${enemyId}`);
  const enemyLevel = room.enemyLevel ?? baseEnemy.level;
  const scaled = scaleWorldEnemy(enemyId, enemyLevel);

  let rewards: BattleRewards;
  if (room.kind === 'boss') {
    const trophy = worldBossTrophyItem(enemyId, seed);
    rewards = {
      exp: scaled.rewards.exp,
      gold: scaled.rewards.gold,
      ...(trophy ? { itemId: trophy } : {}),
    };
  } else {
    rewards = { ...scaled.rewards };
  }

  return createBattle(state, enemyId, seed, { enemy: scaled, rewards, rules: 'v4' });
}
