import { describe, expect, it } from 'vitest';
import { BALANCE, ENEMY_BY_ID } from '@urba/shared';
import type { GameState, Rng } from '@urba/shared';
import {
  aiChooseAction,
  applyDefeat,
  battleEngine,
  createBattle,
  createInitialState,
  createRng,
  isValidZoneSelection,
  resolveTurn,
  toggleZone,
  validatePlayerAction,
} from '@urba/engine';

function makeState(): GameState {
  return createInitialState('ark', 'Тестер', 0);
}

/** Детерминированный rng: уклонений/критов/парирований/пробитий нет, урон всегда максимальный. */
function noLuckRng(maxDamage = true): Rng {
  return {
    next: () => 0.5,
    int: (min, max) => (maxDamage ? Math.max(min, max) : Math.min(min, max)),
    chance: () => false,
  };
}

/** Rng, где срабатывают только «гарантированные» шансы (p > 0.5): критический удар при critChance = 1. */
function guaranteedRng(): Rng {
  return {
    next: () => 0.5,
    int: (min, max) => Math.max(min, max),
    chance: (p) => p > 0.5,
  };
}

describe('боевая система (battleEngine)', () => {
  it('нормальный: бой с seed доходит до победы или поражения', () => {
    const state = makeState();
    let battle = createBattle(state, 'en_raider', 42);
    const rng = createRng(42);
    let guard = 0;
    while (battle.status === 'ongoing' && guard < BALANCE.combat.maxTurns + 5) {
      battle = resolveTurn(battle, { attackZones: [2], defenseZones: [2, 3] }, rng);
      guard += 1;
    }
    expect(battle.status).not.toBe('ongoing');
    expect(battle.log.length).toBeGreaterThan(2);
  });

  it('нормальный: блок снижает урон по защищённой зоне', () => {
    const state = makeState();
    const base = createBattle(state, 'en_raider', 1);
    base.enemy.dodgeChance = 0;
    base.enemy.parryChance = 0;

    // Зона 2 входит в защиту противника по умолчанию [2,3], зона 1 — нет.
    const vsBlocked = resolveTurn(structuredClone(base), { attackZones: [2], defenseZones: [1] }, noLuckRng());
    const vsOpen = resolveTurn(structuredClone(base), { attackZones: [1], defenseZones: [1] }, noLuckRng());

    const blockedDamage = base.enemy.hp - vsBlocked.enemy.hp;
    const openDamage = base.enemy.hp - vsOpen.enemy.hp;
    expect(blockedDamage).toBeGreaterThan(0);
    expect(openDamage).toBeGreaterThan(0);
    expect(blockedDamage).toBeLessThan(openDamage);
  });

  it('нормальный: способность тратит заряд (дух)', () => {
    const state = makeState();
    let battle = createBattle(state, 'en_drone_guard', 3);
    battle.player.hp = 1000;
    battle.player.maxHp = 1000;
    const startSpirit = battle.player.spirit;
    battle = resolveTurn(
      battle,
      { attackZones: [2], defenseZones: [2, 3], abilityId: 'ab_power_shot' },
      noLuckRng(),
    );
    expect(battle.player.spirit).toBe(
      Math.min(battle.player.maxSpirit, startSpirit - 4 + BALANCE.combat.spiritRegenPerTurn),
    );
    expect(battle.log.some((l) => l.text.includes('Мощный выстрел'))).toBe(true);
  });

  it('нормальный: критический удар умножает урон', () => {
    const state = makeState();
    const base = createBattle(state, 'en_raider', 7);
    base.enemy.dodgeChance = 0;
    base.enemy.parryChance = 0;
    base.enemy.armor = { 1: 0, 2: 0, 3: 0, 4: 0 };
    base.enemy.hp = 1000;
    base.enemy.maxHp = 1000;
    base.player.hp = 1000;
    base.player.maxHp = 1000;

    const normal = structuredClone(base);
    normal.player.critChance = 0;
    const crit = structuredClone(base);
    crit.player.critChance = 1;

    const r1 = resolveTurn(normal, { attackZones: [1], defenseZones: [1] }, noLuckRng());
    const r2 = resolveTurn(crit, { attackZones: [1], defenseZones: [1] }, guaranteedRng());
    const dmgNormal = base.enemy.hp - r1.enemy.hp;
    const dmgCrit = base.enemy.hp - r2.enemy.hp;
    expect(dmgCrit).toBeGreaterThan(dmgNormal);
    expect(r2.log.some((l) => l.tone === 'crit')).toBe(true);
  });

  it('нормальный: связка накладывает эффект и расходует заряд', () => {
    const state = makeState();
    let battle = createBattle(state, 'en_drone_guard', 11);
    battle.player.hp = 1000;
    battle.player.maxHp = 1000;
    const startSpirit = battle.player.spirit;
    battle = resolveTurn(
      battle,
      { attackZones: [], defenseZones: [2, 3], comboId: 'combo_rip' },
      noLuckRng(),
    );
    expect(battle.player.spirit).toBe(
      Math.min(battle.player.maxSpirit, startSpirit - 5 + BALANCE.combat.spiritRegenPerTurn),
    );
    expect(battle.log.some((l) => l.text.includes('Разрывные очереди'))).toBe(true);
    expect(battle.enemy.effects.some((e) => e.id === 'bleed') || battle.enemy.hp <= 0).toBe(true);
  });

  it('нормальный: tactical AI защищает зоны прошлой атаки игрока', () => {
    const state = makeState();
    let battle = createBattle(state, 'en_psionic', 5);
    battle.player.hp = 1000;
    battle.player.maxHp = 1000;
    battle = resolveTurn(battle, { attackZones: [1], defenseZones: [4] }, noLuckRng());
    // На втором ходу тактик защищает зону, которую игрок атаковал в прошлом ходу.
    battle = resolveTurn(battle, { attackZones: [1], defenseZones: [4] }, noLuckRng());
    const last = battle.history[battle.history.length - 1];
    expect(last.playerAttackZones).toEqual([1]);
    expect(last.enemyDefenseZones).toContain(1);
  });

  it('граничный: валидация зон — только смежные пары, переключение не превышает лимит', () => {
    expect(isValidZoneSelection([1, 2], 2)).toBe(true);
    expect(isValidZoneSelection([1, 3], 2)).toBe(false);
    expect(isValidZoneSelection([], 2)).toBe(false);
    expect(isValidZoneSelection([1, 2, 3], 2)).toBe(false);
    expect(toggleZone([1], 2, 2)).toEqual([1, 2]);
    expect(toggleZone([1, 2], 4, 2)).toEqual([4]);
    expect(toggleZone([2, 3], 2, 2)).toEqual([3]);
  });

  it('нормальный: босс переходит во вторую фазу при HP ≤ 50%: растут урон и броня, есть запись в логе', () => {
    const state = makeState();
    const def = ENEMY_BY_ID['en_boss_psionic']!;
    expect(def.boss).toBeTruthy();
    let battle = createBattle(state, 'en_boss_psionic', 9);
    expect(battle.bossPhase).toBe(1);
    battle.player.hp = 1000;
    battle.player.maxHp = 1000;
    battle.enemy.hp = Math.floor(battle.enemy.maxHp * 0.45);
    battle = resolveTurn(battle, { attackZones: [2], defenseZones: [1] }, noLuckRng());
    expect(battle.enemy.hp).toBeGreaterThan(0);
    expect(battle.bossPhase).toBe(2);
    expect(battle.enemy.maxDamage).toBe(def.maxDamage + def.boss!.phase2.damageBonus);
    expect(battle.enemy.minDamage).toBe(def.minDamage + def.boss!.phase2.damageBonus);
    expect(battle.enemy.armor[1]).toBe(def.armor[1] + def.boss!.phase2.armorBonus);
    expect(battle.log.some((l) => l.text.includes(def.boss!.phase2.message))).toBe(true);

    // Повторный ход не применяет бонус фазы второй раз.
    const again = resolveTurn(battle, { attackZones: [1], defenseZones: [1] }, noLuckRng());
    expect(again.enemy.maxDamage).toBe(def.maxDamage + def.boss!.phase2.damageBonus);
  });

  it('нормальный: оглушение заставляет противника пропустить ход', () => {
    const state = makeState();
    let battle = createBattle(state, 'en_raider', 13);
    battle.player.hp = 1000;
    battle.player.maxHp = 1000;
    battle.player.spirit = 20;
    battle.player.critChance = 0;
    battle.enemy.dodgeChance = 0;
    const beforeHp = battle.player.hp;
    battle = resolveTurn(
      battle,
      { attackZones: [1], defenseZones: [2], abilityId: 'ab_flashbang' },
      noLuckRng(),
    );
    expect(battle.log.some((l) => l.text.includes('оглушён'))).toBe(true);
    expect(battle.player.hp).toBe(beforeHp);
    expect(battle.enemy.hp).toBeLessThan(ENEMY_BY_ID['en_raider']!.maxHp);
  });

  it('нормальный: прицеливание повышает шанс крита следующей атаки (аддитивно)', () => {
    const state = makeState();
    let battle = createBattle(state, 'en_raider', 17);
    battle.player.hp = 1000;
    battle.player.maxHp = 1000;
    battle.player.critChance = 0.4;
    battle.player.spirit = 20;
    battle.enemy.dodgeChance = 0;
    battle.enemy.parryChance = 0;
    const rng = (): Rng => ({ next: () => 0.55, int: (a, b) => Math.max(a, b), chance: (p) => p > 0.55 });

    battle = resolveTurn(battle, { attackZones: [], defenseZones: [4], abilityId: 'ab_aim' }, rng());
    expect(battle.player.effects.some((e) => e.id === 'focus')).toBe(true);

    battle = resolveTurn(battle, { attackZones: [1], defenseZones: [4] }, rng());
    // Без «Прицеливания» шанс крита 0.4 не сработал бы при этом rng; с ней 0.9 — срабатывает.
    expect(battle.log.some((l) => l.tone === 'crit' && l.text.includes('КРИТ'))).toBe(true);
  });

  it('ошибка: неизвестный противник и некорректные зоны бросают исключение', () => {
    const state = makeState();
    expect(() => createBattle(state, 'en_unknown', 1)).toThrow('Неизвестный противник');
    const battle = createBattle(state, 'en_raider', 1);
    expect(() => resolveTurn(battle, { attackZones: [1, 3], defenseZones: [2] }, noLuckRng())).toThrow();
    expect(() => resolveTurn(battle, { attackZones: [2], defenseZones: [] }, noLuckRng())).toThrow();
    expect(() => validatePlayerAction({ attackZones: [2], defenseZones: [2], comboId: 'combo_nope' })).toThrow('Неизвестная связка');
    expect(() => validatePlayerAction({ attackZones: [], defenseZones: [2], abilityId: 'ab_medkit' })).not.toThrow();
  });

  it('граничный: ход в завершённом бою не меняет состояние; aiChooseAction возвращает допустимые зоны', () => {
    const state = makeState();
    const battle = createBattle(state, 'en_raider', 3);
    const finished = { ...battle, status: 'victory' as const };
    expect(resolveTurn(finished, { attackZones: [2], defenseZones: [2] }, noLuckRng())).toBe(finished);

    const enemy = battle.enemy;
    for (const behavior of ['aggressive', 'defensive', 'tactical'] as const) {
      const action = aiChooseAction(enemy, behavior, battle.history, battle.player.armor, createRng(7));
      expect(action.attackZones.length).toBeGreaterThanOrEqual(1);
      expect(isValidZoneSelection(action.defenseZones, BALANCE.combat.defenseZonesMax)).toBe(true);
    }
  });

  it('нормальный: battleEngine — группа чистых функций; поражение применяет штраф и возврат в Убежище 12', () => {
    expect(typeof battleEngine.resolveTurn).toBe('function');
    expect(typeof battleEngine.createBattle).toBe('function');
    const state = { ...makeState(), gold: 100, locationId: 'loc_dump' };
    const after = applyDefeat(state, 5555);
    expect(after.gold).toBe(90);
    expect(after.locationId).toBe('loc_shelter12');
    expect(after.dungeon).toBeNull();
    expect(after.travel).toBeNull();
    expect(after.character.hp).toBeGreaterThan(0);
    expect(after.character.hpUpdatedAt).toBe(5555);
  });
});
