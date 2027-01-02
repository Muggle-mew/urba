import { describe, expect, it } from 'vitest';
import { BALANCE, DUNGEONS, ENEMY_BY_ID } from '@urba/shared';
import type { DungeonRoomKind, GameState } from '@urba/shared';
import {
  advanceRoom,
  applyRecovery,
  createInitialState,
  createRng,
  currentRoom,
  enterDungeon,
  exitDungeon,
  generateDungeon,
  markRoomResolved,
  recalcDerived,
  resolveChest,
  resolveHazard,
  resolveRest,
  validateSave,
} from '@urba/engine';

const BUNKER = 'dungeon_bunker';

function baseState(): GameState {
  return createInitialState('ark', 'Искатель', 0);
}

function seedWithFirstRoom(kind: DungeonRoomKind, dungeonId = BUNKER): number {
  for (let s = 1; s < 5000; s++) {
    if (generateDungeon(dungeonId, s).floors[0][0].kind === kind) return s;
  }
  throw new Error(`Не найден seed с первой комнатой типа ${kind}`);
}

describe('генерация подземелья', () => {
  it('нормальный: детерминирована по seed — 3 этажа по 4 комнаты, последняя — босс', () => {
    const gen = generateDungeon(BUNKER, 123456);
    expect(gen.floors).toHaveLength(BALANCE.dungeon.floors);
    for (const floor of gen.floors) {
      expect(floor).toHaveLength(BALANCE.dungeon.roomsPerFloor);
    }
    const last = gen.floors[BALANCE.dungeon.floors - 1][BALANCE.dungeon.roomsPerFloor - 1];
    expect(last.kind).toBe('boss');
    expect(last.enemyId).toBe('en_boss_psionic');
    expect(generateDungeon(BUNKER, 123456)).toEqual(gen);

    for (const floor of gen.floors) {
      for (const room of floor) {
        if (room.kind === 'combat' || room.kind === 'boss') {
          expect(room.enemyId).toBeTruthy();
          expect(ENEMY_BY_ID[room.enemyId!]).toBeTruthy();
        }
      }
    }
  });

  it('граничный: разные seed дают разные подземелья (есть вариативность комнат)', () => {
    const signatures = new Set<string>();
    for (let s = 1; s <= 20; s++) {
      signatures.add(
        generateDungeon(BUNKER, s)
          .floors[0]
          .map((r) => r.kind)
          .join(','),
      );
    }
    expect(signatures.size).toBeGreaterThan(1);
  });

  it('нормальный: на всех этажах встречаются комнаты разных типов', () => {
    const kinds = new Set<DungeonRoomKind>();
    for (let s = 1; s <= 60; s++) {
      for (const floor of generateDungeon(BUNKER, s).floors) {
        for (const room of floor) kinds.add(room.kind);
      }
    }
    expect(kinds.has('combat')).toBe(true);
    expect(kinds.has('chest')).toBe(true);
    expect(kinds.has('hazard')).toBe(true);
    expect(kinds.has('rest')).toBe(true);
    expect(kinds.has('boss')).toBe(true);
  });

  it('нормальный: все 4 подземелья генерируются по seed, босс и противники существуют', () => {
    expect(DUNGEONS).toHaveLength(4);
    for (const def of DUNGEONS) {
      const gen = generateDungeon(def.id, 777);
      expect(gen.floors).toHaveLength(def.floors);
      const last = gen.floors[def.floors - 1][def.roomsPerFloor - 1];
      expect(last.kind).toBe('boss');
      expect(last.enemyId).toBe(def.bossId);
      expect(ENEMY_BY_ID[def.bossId]).toBeTruthy();
      for (const floor of gen.floors) {
        for (const room of floor) {
          if (room.enemyId) expect(ENEMY_BY_ID[room.enemyId]).toBeTruthy();
        }
      }
    }
  });

  it('ошибка: неизвестное подземелье — исключение при генерации и входе', () => {
    expect(() => generateDungeon('dungeon_nope', 1)).toThrow('Неизвестное подземелье');
    expect(() => enterDungeon(baseState(), 'dungeon_nope', 1)).toThrow('Неизвестное подземелье');
  });
});

describe('вход, выход и регенерация', () => {
  it('нормальный: enterDungeon создаёт состояние, повторный вход не перезаписывает', () => {
    const entered = enterDungeon(baseState(), BUNKER, 4242);
    expect(entered.dungeon).toEqual({ dungeonId: BUNKER, seed: 4242, floor: 0, roomIndex: 0, resolved: [] });
    expect(currentRoom(entered)).toEqual(generateDungeon(BUNKER, 4242).floors[0][0]);
    expect(enterDungeon(entered, BUNKER, 1).dungeon?.seed).toBe(4242);
  });

  it('решение 02.01.2027: регенерация HP в подземелье работает как обычно', () => {
    const entered = enterDungeon(baseState(), BUNKER, 4242);
    const hurt = { ...entered, character: { ...entered.character, hp: 1, hpUpdatedAt: 0 } };
    const later = BALANCE.recovery.intervalMs * 20;
    const healed = applyRecovery(hurt, later);
    expect(healed).not.toBe(hurt);
    expect(healed.character.hp).toBe(1 + 20 * BALANCE.recovery.hpPerTick);
    expect(healed.character.hpUpdatedAt).toBe(later);
  });

  it('нормальный: exitDungeon очищает подземелье, currentRoom вне подземелья — null', () => {
    const entered = enterDungeon(baseState(), BUNKER, 7);
    const exited = exitDungeon(entered);
    expect(exited.dungeon).toBeNull();
    expect(currentRoom(exited)).toBeNull();
  });
});

describe('комнаты подземелья', () => {
  it('нормальный: сундук — крышки в пределах balance, отметка resolved, повторное открытие запрещено', () => {
    const seed = seedWithFirstRoom('chest');
    const inDungeon = enterDungeon(baseState(), BUNKER, seed);
    const res = resolveChest(inDungeon, createRng(5));
    expect(res.ok).toBe(true);
    expect(res.gold).toBeGreaterThanOrEqual(BALANCE.dungeon.chestGoldMin);
    expect(res.gold).toBeLessThanOrEqual(BALANCE.dungeon.chestGoldMax);
    expect(res.state.gold).toBe(inDungeon.gold + (res.gold ?? 0));
    expect(res.state.dungeon?.resolved).toContain('f0r0');

    const again = resolveChest(res.state, createRng(5));
    expect(again.ok).toBe(false);
    expect(again.state).toBe(res.state);
  });

  it('граничный: ловушка бьёт на долю от maxHp при неудаче, при удаче — урона нет', () => {
    const seed = seedWithFirstRoom('hazard');
    const inDungeon = enterDungeon(baseState(), BUNKER, seed);
    const derived = recalcDerived(inDungeon.character, inDungeon.equipment);

    const hit = resolveHazard(inDungeon, { next: () => 0.5, int: (a) => a, chance: () => false });
    expect(hit.ok).toBe(true);
    expect(hit.dodged).toBe(false);
    expect(hit.damage).toBe(Math.round(derived.maxHp * BALANCE.dungeon.hazardDamagePercent));
    expect(hit.state.character.hp).toBe(Math.max(1, inDungeon.character.hp - (hit.damage ?? 0)));
    expect(hit.state.dungeon?.resolved).toContain('f0r0');

    const dodged = resolveHazard(inDungeon, { next: () => 0.5, int: (a) => a, chance: () => true });
    expect(dodged.ok).toBe(true);
    expect(dodged.dodged).toBe(true);
    expect(dodged.state.character.hp).toBe(inDungeon.character.hp);
    expect(dodged.state.dungeon?.resolved).toContain('f0r0');
  });

  it('нормальный: привал лечит долю HP и заряда, не выше максимумов, повтор невозможен', () => {
    const seed = seedWithFirstRoom('rest');
    const inDungeon = enterDungeon(baseState(), BUNKER, seed);
    const derived = recalcDerived(inDungeon.character, inDungeon.equipment);
    const low = {
      ...inDungeon,
      character: { ...inDungeon.character, hp: 1, spirit: 0 },
    };
    const res = resolveRest(low);
    expect(res.ok).toBe(true);
    expect(res.state.character.hp).toBe(
      Math.min(derived.maxHp, 1 + Math.round(derived.maxHp * BALANCE.dungeon.restHpPercent)),
    );
    expect(res.state.character.spirit).toBe(
      Math.min(derived.maxSpirit, Math.round(derived.maxSpirit * BALANCE.dungeon.restSpiritPercent)),
    );
    expect(res.state.dungeon?.resolved).toContain('f0r0');
    expect(resolveRest(res.state).ok).toBe(false);
  });

  it('ошибка: в неподходящей комнате действие отклоняется', () => {
    const chestSeed = seedWithFirstRoom('chest');
    const inDungeon = enterDungeon(baseState(), BUNKER, chestSeed);
    expect(resolveRest(inDungeon).ok).toBe(false);
    expect(resolveHazard(inDungeon, createRng(1)).ok).toBe(false);
  });
});

describe('продвижение и завершение', () => {
  it('нормальный: после босса поход завершается, нельзя идти дальше без прохождения комнаты', () => {
    const seed = 777;
    let state = enterDungeon(baseState(), BUNKER, seed);
    let completed = false;
    for (let floor = 0; floor < BALANCE.dungeon.floors; floor++) {
      for (let r = 0; r < BALANCE.dungeon.roomsPerFloor; r++) {
        expect(state.dungeon?.floor).toBe(floor);
        expect(state.dungeon?.roomIndex).toBe(r);

        const early = advanceRoom(state);
        expect(early.ok).toBe(false);
        expect(early.completed).toBe(false);
        expect(early.state).toBe(state);

        state = markRoomResolved(state);
        expect(state.dungeon?.resolved).toContain(`f${floor}r${r}`);

        const adv = advanceRoom(state);
        expect(adv.ok).toBe(true);
        const isFinal = floor === BALANCE.dungeon.floors - 1 && r === BALANCE.dungeon.roomsPerFloor - 1;
        if (isFinal) {
          expect(adv.completed).toBe(true);
          expect(adv.state.dungeon).toBeNull();
          completed = true;
        } else {
          expect(adv.completed).toBe(false);
          expect(adv.state.dungeon).not.toBeNull();
        }
        state = adv.state;
      }
    }
    expect(completed).toBe(true);
    expect(state.dungeon).toBeNull();
  });

  it('ошибка: без активного подземелья действия возвращают ошибку', () => {
    const state = baseState();
    expect(advanceRoom(state).ok).toBe(false);
    expect(resolveRest(state).ok).toBe(false);
    expect(resolveChest(state, createRng(1)).ok).toBe(false);
  });

  it('нормальный: состояние в середине подземелья переживает сериализацию сохранения', () => {
    const seed = seedWithFirstRoom('chest');
    const inDungeon = enterDungeon(baseState(), BUNKER, seed);
    const res = resolveChest(inDungeon, createRng(9));
    const roundtrip = JSON.parse(JSON.stringify(res.state));
    expect(validateSave(roundtrip)).toBe(true);
    expect(roundtrip.dungeon.resolved).toContain('f0r0');
    expect(roundtrip.dungeon.seed).toBe(seed);
    expect(roundtrip.dungeon.dungeonId).toBe(BUNKER);
  });
});
