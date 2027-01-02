// #21 · регрессии аудита: граница между отсутствием, ошибкой чтения и повреждением,
// безопасные настройки, обязательные поля и сверка сохранённого боя с loadout.
import { describe, expect, it } from 'vitest';
import type { AttackZone, GameState } from '@urba/shared';
import { BALANCE } from '@urba/shared';
import {
  applyOath,
  applyRecovery,
  createBattle,
  createStageAInitialState,
  createWorldInitialState,
  enterDungeon,
  normalizeStageASave,
  normalizeWorldSave,
  recalcDerived,
  validateStageASave,
  validateWorldSave,
} from '@urba/engine';

const NOW = 1_000_000;

function v4(overrides: Partial<GameState> = {}): GameState {
  return { ...createWorldInitialState('Маяк', 0, NOW, 42), ...overrides };
}

function v3(overrides: Partial<GameState> = {}): GameState {
  return { ...createStageAInitialState('Лира', 0, NOW), ...overrides };
}

describe('#21 · аудит: валидация v4 и безопасная загрузка', () => {
  it('v4 без settings нормализуется в безопасные настройки, исходник не мутируется', () => {
    const raw = v4();
    delete (raw as unknown as Record<string, unknown>).settings;
    const snapshot = JSON.stringify(raw);
    expect(validateWorldSave(raw)).toBe(true);
    const loaded = normalizeWorldSave(raw);
    expect(loaded).not.toBeNull();
    expect(loaded!.settings).toEqual({ sound: true });
    expect(JSON.stringify(raw)).toBe(snapshot);
    expect(loaded!.character.name).toBe('Маяк');
  });

  it('v4 сохраняет явные настройки, включая выключенный звук и скрытую подсказку', () => {
    const raw = v4({ settings: { sound: false, battleTutorialDone: true } });
    expect(normalizeWorldSave(raw)!.settings).toEqual({ sound: false, battleTutorialDone: true });
  });

  it('v4 без quests / с невалидной локацией / с неизвестной версией отклоняется', () => {
    const noQuests = v4();
    delete (noQuests as unknown as Record<string, unknown>).quests;
    expect(validateWorldSave(noQuests)).toBe(false);
    expect(normalizeWorldSave(noQuests)).toBeNull();
    expect(validateWorldSave(v4({ locationId: 'loc_unknown' }))).toBe(false);
    expect(validateWorldSave({ ...v4(), version: 99 })).toBe(false);
  });

  it('неполный v4-бой отклоняется до отрисовки', () => {
    const raw = v4();
    raw.battle = { status: 'ongoing' } as unknown as GameState['battle'];
    expect(validateWorldSave(raw)).toBe(false);
    expect(normalizeWorldSave(raw)).toBeNull();
  });

  it('активный бой v4 принимается; выбранная одна зона сохраняется при загрузке', () => {
    const state = v4();
    const battle = createBattle(state, 'en_raider', 1);
    battle.selectedZones = { attackZones: [1], defenseZones: [2] };
    const raw = { ...state, battle };
    expect(validateWorldSave(raw)).toBe(true);
    expect(normalizeWorldSave(raw)!.battle?.selectedZones).toEqual({
      attackZones: [1],
      defenseZones: [2],
    });
  });

  it('старый бой v4 с выбором из двух зон не повреждение: при загрузке остаётся первая зона', () => {
    const state = v4();
    const battle = createBattle(state, 'en_raider', 1);
    battle.selectedZones = { attackZones: [1, 2], defenseZones: [2, 3] };
    // История старого боя тоже может содержать пары зон — её не переписываем.
    battle.history = [
      { playerAttackZones: [1, 2], playerDefenseZones: [2, 3], enemyAttackZones: [2], enemyDefenseZones: [1, 2] },
    ];
    const raw = { ...state, battle };
    const snapshot = JSON.stringify(raw);
    // Старый формат (1–2 смежные зоны) принимается: экран восстановления не показывается.
    expect(validateWorldSave(raw)).toBe(true);
    const loaded = normalizeWorldSave(raw);
    expect(loaded).not.toBeNull();
    // Из пары остаётся первая зона; исходные данные не мутируются.
    expect(loaded!.battle?.selectedZones).toEqual({ attackZones: [1], defenseZones: [2] });
    expect(loaded!.battle?.history).toEqual(battle.history);
    expect(JSON.stringify(raw)).toBe(snapshot);
  });

  it('старый v3-бой с выбором из двух зон загружается: выбор сводится к первой зоне', () => {
    const state = v3();
    const battle = createBattle(state, 'en_raider', 1);
    battle.selectedZones = { attackZones: [2, 3], defenseZones: [1, 2] };
    const raw = { ...state, battle };
    expect(validateStageASave(raw)).toBe(true);
    const loaded = normalizeStageASave(raw);
    expect(loaded).not.toBeNull();
    expect(loaded!.battle?.selectedZones).toEqual({ attackZones: [2], defenseZones: [1] });
  });

  it('несовместимый выбор зон (несмежная пара, три зоны, пустой список) по-прежнему повреждение', () => {
    const cases: { attackZones: AttackZone[]; defenseZones: AttackZone[] }[] = [
      { attackZones: [1, 3], defenseZones: [2] },
      { attackZones: [1], defenseZones: [2, 4] },
      { attackZones: [1, 2, 3], defenseZones: [2] },
      { attackZones: [], defenseZones: [2] },
      { attackZones: [2], defenseZones: [] },
    ];
    for (const zones of cases) {
      const state = v4();
      const battle = createBattle(state, 'en_raider', 1);
      battle.selectedZones = zones;
      const raw = { ...state, battle };
      expect(validateWorldSave(raw)).toBe(false);
      expect(normalizeWorldSave(raw)).toBeNull();
    }
  });

  it('v3 без settings загружается с sound=true; v3 без quests и с невалидной локацией — нет', () => {
    const raw = v3();
    delete (raw as unknown as Record<string, unknown>).settings;
    expect(validateStageASave(raw)).toBe(true);
    const loaded = normalizeStageASave(raw);
    expect(loaded).not.toBeNull();
    expect(loaded!.settings).toEqual({ sound: true });
    expect(loaded!.character.name).toBe('Лира');
    const noQuests = v3();
    delete (noQuests as unknown as Record<string, unknown>).quests;
    expect(validateStageASave(noQuests)).toBe(false);
    expect(validateStageASave(v3({ locationId: 'loc_unknown' }))).toBe(false);
    expect(validateStageASave({ ...v3(), version: 999 })).toBe(false);
  });

  it('сохранённый v3-бой без playerCombos и с чужим ability сверяется с getPlayerLoadout', () => {
    const state = v3({ character: { ...v3().character, level: 11 } });
    const battle = createBattle(state, 'en_raider', 2);
    battle.player.abilities = ['ab_medkit'];
    delete battle.playerCombos;
    const raw = { ...state, battle };
    // Структурно бой полон, но набор героя на 11-м уровне пуст.
    expect(validateStageASave(raw)).toBe(true);
    const loaded = normalizeStageASave(raw)!;
    expect(loaded.battle?.player.abilities).toEqual([]);
    expect(loaded.battle?.playerCombos).toEqual([]);
    expect(loaded.battle?.player.maxHp).toBe(battle.player.maxHp);
  });

  it('v3 с неполным боем / походом отклоняется', () => {
    const base = v3();
    expect(validateStageASave({ ...base, battle: { status: 'ongoing' } })).toBe(false);
    expect(validateStageASave({ ...base, dungeon: { dungeonId: 'dungeon_bunker' } })).toBe(false);
    const validDungeon = enterDungeon({ ...v3({ locationId: 'loc_old_city_ruins' }) }, 'dungeon_bunker', 7, NOW);
    expect(validateStageASave(validDungeon)).toBe(true);
  });
});

describe('#21 · аудит: присяга — подземелье, intent и таймер восстановления', () => {
  const rep = 'npc_rep_ustav';

  function fullNeutral(at = 'loc_shelter12'): GameState {
    const base = createStageAInitialState('Маяк', 0, NOW);
    const character = { ...base.character, level: 11, faction: null, hasSworn: false, hpUpdatedAt: 0 };
    const derived = recalcDerived(character, base.equipment);
    return {
      ...base,
      locationId: at,
      gold: 1000,
      character: { ...character, hp: derived.maxHp, spirit: derived.maxSpirit },
    };
  }

  it('в подземелье присяга запрещена и не меняет ни членство, ни крышки', () => {
    const base = fullNeutral();
    const inDungeon = enterDungeon(base, 'dungeon_bunker', 7, NOW);
    const res = applyOath(inDungeon, rep, { action: 'enter', factionId: 'ustav' }, NOW);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('dungeon');
    expect(res.state).toBe(inDungeon);
    expect(inDungeon.gold).toBe(1000);
    expect(inDungeon.character.faction).toBeNull();
  });

  it('старый бесплатный intent после выхода не списывает 500', () => {
    const first = applyOath(fullNeutral(), rep, { action: 'enter', factionId: 'ustav', cost: 0, hasSworn: false }, NOW);
    expect(first.ok).toBe(true);
    const exit = applyOath({ ...first.state, gold: 500 }, rep, { action: 'exit', factionId: 'ustav', cost: 500, hasSworn: true }, NOW);
    expect(exit.ok).toBe(true);
    expect(exit.state.gold).toBe(0);
    const stale = applyOath({ ...exit.state, gold: 500 }, rep, { action: 'enter', factionId: 'ustav', cost: 0, hasSworn: false }, NOW);
    expect(stale.ok).toBe(false);
    expect(stale.error).toBe('intent');
    expect(stale.state.gold).toBe(500);
    expect(stale.state.character.faction).toBeNull();
    const fresh = applyOath({ ...exit.state, gold: 500 }, rep, { action: 'enter', factionId: 'ustav', cost: 500, hasSworn: true }, NOW);
    expect(fresh.ok).toBe(true);
    expect(fresh.state.gold).toBe(0);
    expect(fresh.state.character.faction).toBe('ustav');
  });

  it('полный герой после повышения максимума HP не получает ретроактивные тики', () => {
    const start = fullNeutral();
    const beforeMax = recalcDerived(start.character, start.equipment).maxHp;
    expect(start.character.hp).toBe(beforeMax);
    const oathAt = 75_000;
    const entered = applyOath(start, rep, { action: 'enter', factionId: 'ustav', cost: 0, hasSworn: false }, oathAt);
    expect(entered.ok).toBe(true);
    const afterMax = recalcDerived(entered.state.character, entered.state.equipment).maxHp;
    expect(afterMax).toBeGreaterThan(beforeMax);
    expect(entered.state.character.hp).toBe(beforeMax);
    expect(entered.state.character.hpUpdatedAt).toBe(oathAt);
    // Через 1 с после присяги тика ещё нет, несмотря на старую hpUpdatedAt=0.
    const justAfter = applyRecovery(entered.state, oathAt + 1000);
    expect(justAfter.character.hp).toBe(beforeMax);
    const oneTick = applyRecovery(entered.state, oathAt + BALANCE.recovery.intervalMs + 1);
    expect(oneTick.character.hp).toBe(beforeMax + BALANCE.recovery.hpPerTick);
  });

  it('раненый герой сохраняет идущий отсчёт восстановления', () => {
    const base = fullNeutral();
    const wounded: GameState = {
      ...base,
      character: { ...base.character, hp: 150, hpUpdatedAt: 70_000 },
    };
    const entered = applyOath(wounded, rep, { action: 'enter', factionId: 'ustav', cost: 0, hasSworn: false }, 75_000);
    expect(entered.ok).toBe(true);
    expect(entered.state.character.hp).toBe(150);
    expect(entered.state.character.hpUpdatedAt).toBe(70_000);
    const healed = applyRecovery(entered.state, 75_001);
    expect(healed.character.hp).toBe(150 + BALANCE.recovery.hpPerTick);
  });
});
