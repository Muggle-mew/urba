// Подземелья: генерация по seed, комнаты, сундуки, ловушки, привалы, переходы между этажами.
// Поддерживается 4 подземелья (реестр DUNGEONS в @urba/shared); механика комнат не менялась.
import { BALANCE, DUNGEON_BY_ID, ENEMY_BY_ID, getItemDef } from '@urba/shared';
import type { DungeonDef, DungeonRoomDef, DungeonState, GameState, Rng } from '@urba/shared';
import { addItemById } from './inventory';
import { effectiveStats, recalcDerived } from './progression';

export interface DungeonResult {
  state: GameState;
  ok: boolean;
  error?: string;
  gold?: number;
  itemName?: string;
  damage?: number;
  dodged?: boolean;
  healedHp?: number;
  healedSpirit?: number;
}

export interface AdvanceResult {
  state: GameState;
  completed: boolean;
  ok: boolean;
  error?: string;
}

/** Ключ комнаты вида 'f<floor>r<roomIndex>'. */
export function roomKey(floor: number, roomIndex: number): string {
  return `f${floor}r${roomIndex}`;
}

function dungeonDef(dungeonId: string): DungeonDef | undefined {
  return DUNGEON_BY_ID[dungeonId];
}

/** Детерминированная генерация всех этажей от seed для конкретного подземелья. */
export function generateDungeon(dungeonId: string, seed: number): { floors: DungeonRoomDef[][] } {
  const def = dungeonDef(dungeonId);
  if (!def) throw new Error(`Неизвестное подземелье: ${dungeonId}`);
  const floorsCount = def.floors;
  const perFloor = def.roomsPerFloor;
  const floors: DungeonRoomDef[][] = [];
  let combatCounter = 0;
  for (let floor = 0; floor < floorsCount; floor++) {
    const rooms: DungeonRoomDef[] = [];
    for (let roomIndex = 0; roomIndex < perFloor; roomIndex++) {
      const isLastRoomOfLastFloor = floor === floorsCount - 1 && roomIndex === perFloor - 1;
      if (isLastRoomOfLastFloor) {
        rooms.push({ kind: 'boss', enemyId: def.bossId });
        continue;
      }
      const localSeed = (Math.imul(seed >>> 0, 31) + floor * 7 + roomIndex) >>> 0;
      const rng = localRng(localSeed);
      const r = rng();
      let kind: DungeonRoomDef['kind'];
      if (r < 0.5) kind = 'combat';
      else if (r < 0.7) kind = 'chest';
      else if (r < 0.85) kind = 'hazard';
      else kind = 'rest';
      if (kind === 'combat') {
        // Противник боевой комнаты — из пула подземелья; на каждом следующем этаже пул сдвигается.
        const pool = def.enemyPool;
        const enemyId = pool[(floor + combatCounter) % pool.length];
        combatCounter += 1;
        rooms.push({ kind, enemyId });
      } else {
        rooms.push({ kind });
      }
    }
    floors.push(rooms);
  }
  return { floors };
}

/** Минимальный локальный mulberry32 (чтобы не зависеть от типа Rng). */
function localRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function enterDungeon(
  state: GameState,
  dungeonId: string,
  seed?: number,
  now: number = Date.now(),
): GameState {
  if (!dungeonDef(dungeonId)) throw new Error(`Неизвестное подземелье: ${dungeonId}`);
  if (state.dungeon) return state;
  const actualSeed = seed ?? ((now ^ Math.floor(Math.random() * 1_000_000_000)) >>> 0);
  const dungeon: DungeonState = { dungeonId, seed: actualSeed, floor: 0, roomIndex: 0, resolved: [] };
  return { ...state, dungeon };
}

export function exitDungeon(state: GameState): GameState {
  if (!state.dungeon) return state;
  return { ...state, dungeon: null };
}

export function currentDungeon(state: GameState): DungeonDef | undefined {
  return state.dungeon ? dungeonDef(state.dungeon.dungeonId) : undefined;
}

export function currentRoom(state: GameState): DungeonRoomDef | null {
  const d = state.dungeon;
  if (!d) return null;
  if (!dungeonDef(d.dungeonId)) return null;
  const gen = generateDungeon(d.dungeonId, d.seed);
  return gen.floors[d.floor]?.[d.roomIndex] ?? null;
}

export function isRoomResolved(state: GameState, floor: number, roomIndex: number): boolean {
  const d = state.dungeon;
  if (!d) return false;
  return d.resolved.includes(roomKey(floor, roomIndex));
}

/** Помечает текущую комнату пройденной (используется после победы в бою). */
export function markRoomResolved(state: GameState): GameState {
  const d = state.dungeon;
  if (!d) return state;
  const key = roomKey(d.floor, d.roomIndex);
  if (d.resolved.includes(key)) return state;
  return { ...state, dungeon: { ...d, resolved: [...d.resolved, key] } };
}

/** Сундук: крышки в пределах balance + шанс на малый стимулятор. */
export function resolveChest(state: GameState, rng: Rng): DungeonResult {
  const d = state.dungeon;
  if (!d) return { state, ok: false, error: 'Вы не в подземелье' };
  const room = currentRoom(state);
  if (!room || room.kind !== 'chest') return { state, ok: false, error: 'Здесь нет сундука' };
  const key = roomKey(d.floor, d.roomIndex);
  if (d.resolved.includes(key)) return { state, ok: false, error: 'Сундук уже открыт' };

  const cfg = BALANCE.dungeon;
  const gold = rng.int(cfg.chestGoldMin, cfg.chestGoldMax);
  let next: GameState = { ...state, gold: state.gold + gold };
  let itemName: string | undefined;
  if (rng.chance(cfg.chestItemChance)) {
    const def = getItemDef('p_small_stim');
    if (def && next.inventory.length < BALANCE.inventory.maxSlots) {
      const inv = [...next.inventory];
      next = { ...next, inventory: inv };
      if (addItemById(next, def, `dng_${Date.now()}_${d.floor}_${d.roomIndex}`)) {
        itemName = def.name;
      }
    }
  }
  next = {
    ...next,
    dungeon: { ...d, resolved: [...d.resolved, key] },
  };
  return { state: next, ok: true, gold, itemName };
}

/** Ловушка: шанс увернуться зависит от ловкости, иначе урон от maxHp (не ниже 1 HP). */
export function resolveHazard(state: GameState, rng: Rng): DungeonResult {
  const d = state.dungeon;
  if (!d) return { state, ok: false, error: 'Вы не в подземелье' };
  const room = currentRoom(state);
  if (!room || room.kind !== 'hazard') return { state, ok: false, error: 'Здесь нет ловушки' };
  const key = roomKey(d.floor, d.roomIndex);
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

/** Привал: восстанавливает долю здоровья и заряда, не выше максимумов. */
export function resolveRest(state: GameState): DungeonResult {
  const d = state.dungeon;
  if (!d) return { state, ok: false, error: 'Вы не в подземелье' };
  const room = currentRoom(state);
  if (!room || room.kind !== 'rest') return { state, ok: false, error: 'Здесь негде отдохнуть' };
  const key = roomKey(d.floor, d.roomIndex);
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
export function advanceRoom(state: GameState): AdvanceResult {
  const d = state.dungeon;
  if (!d) return { state, completed: false, ok: false, error: 'Вы не в подземелье' };
  const def = dungeonDef(d.dungeonId);
  if (!def) return { state, completed: false, ok: false, error: 'Неизвестное подземелье' };
  const key = roomKey(d.floor, d.roomIndex);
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
    return { state: { ...state, dungeon: null }, completed: true, ok: true };
  }
  return {
    state: { ...state, dungeon: { ...d, floor, roomIndex } },
    completed: false,
    ok: true,
  };
}

/** Существует ли противник с таким id (для проверки данных подземелья). */
export function dungeonEnemyExists(enemyId: string | undefined): boolean {
  return Boolean(enemyId && ENEMY_BY_ID[enemyId]);
}
