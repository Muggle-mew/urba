// #12, аудит PR #26. Строгая проверка v3 до отрисовки и безопасная нормализация:
// отсутствующий settings → sound=true; всё остальное неполное/повреждённое → отказ;
// сохранённый бой v3 сверяет abilities/playerCombos с getPlayerLoadout(level).
import { describe, expect, it } from 'vitest';
import type { BattleState, GameState } from '@urba/shared';
import {
  createBattle,
  createRng,
  createStageAInitialState,
  getPlayerLoadout,
  normalizeStageASave,
  resolveTurn,
  validateStageASave,
} from '@urba/engine';

const NOW = 1234;

function neutral(level = 1): GameState {
  const base = createStageAInitialState('Лира', 2, NOW);
  return { ...base, character: { ...base.character, level } };
}

function withBattle(level = 11): GameState {
  const state = neutral(level);
  return { ...state, battle: createBattle(state, 'en_raider', 7), battleSource: 'location' };
}

/** JSON-копия, как её читает репозиторий; отсутствующие поля остаются отсутствующими. */
function saved(state: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
}

function mutate(state: Record<string, unknown>, change: (copy: Record<string, unknown>) => void): Record<string, unknown> {
  const copy = saved(state);
  change(copy);
  return copy;
}

describe('#12 · normalizeStageASave: безопасные значения по умолчанию', () => {
  it('валидный v3 проходит без изменений и не помечается как нормализованный', () => {
    const state = neutral(11);
    const res = normalizeStageASave(saved(state));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.normalized).toBe(false);
    expect(res.state).toEqual(state);
    expect(validateStageASave(saved(state))).toBe(true);
  });

  it('отсутствующий settings восстанавливается как sound=true; герой загружается', () => {
    const state = neutral(11);
    const raw = mutate(state, (copy) => {
      delete copy.settings;
    });
    const res = normalizeStageASave(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.normalized).toBe(true);
    expect(res.state.settings).toEqual({ sound: true });
    expect(res.state.character.name).toBe('Лира');
    expect(validateStageASave(raw)).toBe(true);
    // Исходный объект не изменён: сохранение остаётся как было, пока игрок сам не запишет новое.
    expect('settings' in raw).toBe(false);
  });

  it('settings без sound → sound=true; корректные sound/battleTutorialDone сохраняются', () => {
    const state = neutral();
    const withoutSound = mutate(state, (copy) => {
      copy.settings = { battleTutorialDone: true };
    });
    const res = normalizeStageASave(withoutSound);
    expect(res).toMatchObject({ ok: true, normalized: true });
    if (res.ok) expect(res.state.settings).toEqual({ sound: true, battleTutorialDone: true });

    const complete = mutate(state, (copy) => {
      copy.settings = { sound: false, battleTutorialDone: true };
    });
    const res2 = normalizeStageASave(complete);
    expect(res2).toMatchObject({ ok: true, normalized: false });
    if (res2.ok) expect(res2.state.settings).toEqual({ sound: false, battleTutorialDone: true });
  });

  it('отсутствующий savedAt восстанавливается; остальные данные не теряются', () => {
    const state = {
      ...neutral(11),
      gold: 77,
      quests: [{ id: 'qst_raiders', status: 'active' as const, progress: 1 }],
    };
    const raw = mutate(state, (copy) => {
      delete copy.savedAt;
    });
    const res = normalizeStageASave(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.normalized).toBe(true);
    expect(typeof res.state.savedAt).toBe('number');
    expect(res.state.gold).toBe(77);
    expect(res.state.quests).toEqual(state.quests);
  });
});

describe('#12 · normalizeStageASave: неполное и повреждённое v3 отклоняется', () => {
  const base = neutral(11);
  const cases: [string, Record<string, unknown>, string][] = [
    ['нет quests', mutate(base, (c) => delete c.quests), 'quests'],
    ['quests не массив', mutate(base, (c) => (c.quests = {})), 'quests'],
    ['quests без progress', mutate(base, (c) => (c.quests = [{ id: 'qst_raiders', status: 'active' }])), 'quests'],
    ['неизвестный статус задания', mutate(base, (c) => (c.quests = [{ id: 'q', status: 'done', progress: 0 }])), 'quests'],
    ['невалидный locationId', mutate(base, (c) => (c.locationId = 'loc_nowhere')), 'location'],
    ['locationId не строка', mutate(base, (c) => (c.locationId = 42)), 'location'],
    ['нет inventory', mutate(base, (c) => delete c.inventory), 'inventory'],
    ['предмет без kind', mutate(base, (c) => (c.inventory = [{ id: 'p_small_stim', uid: 'x', name: 'X' }])), 'inventory'],
    ['нет equipment', mutate(base, (c) => delete c.equipment), 'equipment'],
    ['экипировка не предмет', mutate(base, (c) => (c.equipment = { weapon: { id: 'w_rusty_pistol' } })), 'equipment'],
    ['неизвестный слот экипировки', mutate(base, (c) => (c.equipment = { tail: { id: 'x', uid: 'u', name: 'X', kind: 'weapon' } })), 'equipment'],
    ['нет travel', mutate(base, (c) => delete c.travel), 'travel'],
    ['неполный travel', mutate(base, (c) => (c.travel = { fromId: 'loc_shelter12', toId: 'loc_dead_forest', startedAt: 1 })), 'travel'],
    ['travel в неизвестную локацию', mutate(base, (c) => (c.travel = { fromId: 'loc_shelter12', toId: 'loc_nowhere', startedAt: 1, endsAt: 2 })), 'travel'],
    ['нет dungeon', mutate(base, (c) => delete c.dungeon), 'dungeon'],
    ['неполный dungeon', mutate(base, (c) => (c.dungeon = { dungeonId: 'dungeon_bunker', seed: 1, floor: 0, roomIndex: 0 })), 'dungeon'],
    ['неизвестный dungeonId', mutate(base, (c) => (c.dungeon = { dungeonId: 'dungeon_nowhere', seed: 1, floor: 0, roomIndex: 0, resolved: [] })), 'dungeon'],
    ['gold не число', mutate(base, (c) => (c.gold = '1000')), 'structure'],
    ['нет hasSworn', mutate(base, (c) => delete (c.character as Record<string, unknown>).hasSworn), 'character'],
    ['hasSworn не boolean', mutate(base, (c) => ((c.character as Record<string, unknown>).hasSworn = 'да')), 'character'],
    ['старая фракция в v3', mutate(base, (c) => ((c.character as Record<string, unknown>).faction = 'ark')), 'character'],
    ['нет hpUpdatedAt', mutate(base, (c) => delete (c.character as Record<string, unknown>).hpUpdatedAt), 'character'],
    ['неполные stats', mutate(base, (c) => ((c.character as Record<string, unknown>).stats = { strength: 5 })), 'character'],
    ['settings не объект', mutate(base, (c) => (c.settings = 'on')), 'settings'],
    ['settings.sound не boolean', mutate(base, (c) => (c.settings = { sound: 'yes' })), 'settings'],
    ['battleSource неизвестен', mutate(base, (c) => (c.battleSource = 'orbit')), 'battle'],
  ];

  it.each(cases)('%s → отказ без изменения исходника', (_name, raw, problem) => {
    const before = JSON.stringify(raw);
    const res = normalizeStageASave(raw);
    expect(res).toEqual({ ok: false, problem });
    expect(validateStageASave(raw)).toBe(false);
    expect(JSON.stringify(raw)).toBe(before);
  });

  it('битый JSON и не-объекты отклоняются', () => {
    for (const raw of [null, undefined, 'строка', 42, []]) {
      expect(normalizeStageASave(raw)).toEqual({ ok: false, problem: 'not-object' });
    }
    // Объект без версии — неизвестная/отсутствующая версия.
    expect(normalizeStageASave({})).toEqual({ ok: false, problem: 'version' });
    // Строку JSON разбирает репозиторий; сюда попадает уже результат JSON.parse.
    expect(() => JSON.parse('{не json')).toThrow();
  });

  it('неизвестная версия, v1 и v2 отклоняются как version (переноса нет)', () => {
    const v3 = saved(base);
    for (const version of [1, 2, 4, 99, '3', undefined, null]) {
      expect(normalizeStageASave({ ...v3, version })).toEqual({ ok: false, problem: 'version' });
      expect(validateStageASave({ ...v3, version })).toBe(false);
    }
  });
});

describe('#12 · сохранённый бой v3: сверка abilities и playerCombos с getPlayerLoadout', () => {
  it('штатный бой v3 проходит без изменений', () => {
    const state = withBattle(11);
    const res = normalizeStageASave(saved(state));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.normalized).toBe(false);
    expect(res.state.battle).toEqual(state.battle);
    expect(res.state.battle?.playerCombos).toEqual(getPlayerLoadout(11).combos);
  });

  it('подменённые abilities и все связки в playerCombos сбрасываются к loadout', () => {
    const raw = mutate(withBattle(11), (copy) => {
      const battle = copy.battle as BattleState;
      battle.player.abilities = ['ab_medkit', 'ab_power_shot'];
      battle.playerCombos = ['combo_burst', 'combo_rip', 'combo_suppress'];
    });
    const res = normalizeStageASave(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.normalized).toBe(true);
    const loadout = getPlayerLoadout(11);
    expect(loadout).toEqual({ abilities: [], combos: [] });
    expect(res.state.battle?.player.abilities).toEqual([]);
    expect(res.state.battle?.playerCombos).toEqual([]);
    // Исходник (то, что лежит в localStorage) не переписан нормализацией.
    const battle = raw.battle as BattleState;
    expect(battle.player.abilities).toEqual(['ab_medkit', 'ab_power_shot']);
    expect(battle.playerCombos).toEqual(['combo_burst', 'combo_rip', 'combo_suppress']);
  });

  it('отсутствующий playerCombos у v3 не открывает связки: подставляется loadout', () => {
    const raw = mutate(withBattle(11), (copy) => {
      const battle = copy.battle as BattleState;
      delete battle.playerCombos;
      battle.player.abilities = ['ab_medkit'];
    });
    const res = normalizeStageASave(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.normalized).toBe(true);
    expect(res.state.battle?.playerCombos).toEqual([]);
    expect(res.state.battle?.player.abilities).toEqual([]);
    expect('playerCombos' in (raw.battle as BattleState)).toBe(false);
  });

  it('после хода в сохранённом бою набор остаётся сверенным; бой не меняется', () => {
    const state = withBattle(11);
    const battle = state.battle as BattleState;
    const afterTurn = resolveTurn(battle, { attackZones: [2], defenseZones: [2, 3] }, createRng(7));
    expect(afterTurn.player.abilities).toEqual([]);
    const raw = saved({ ...state, battle: afterTurn });
    const res = normalizeStageASave(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.normalized).toBe(false);
    expect(res.state.battle).toEqual(afterTurn);
  });

  it('неполный бой отклоняется до отрисовки', () => {
    const state = withBattle(11);
    const cases: [string, (battle: Record<string, unknown>) => void][] = [
      ['нет player', (b) => delete b.player],
      ['нет enemy', (b) => delete b.enemy],
      ['неизвестный enemyId', (b) => (b.enemyId = 'en_nowhere')],
      ['нет armor у игрока', (b) => delete (b.player as Record<string, unknown>).armor],
      ['нет log', (b) => delete b.log],
      ['статус вне допустимых', (b) => (b.status = 'paused')],
      ['playerCombos не массив', (b) => (b.playerCombos = 'all')],
      ['нет rewards', (b) => delete b.rewards],
      ['history не массив', (b) => (b.history = {})],
    ];
    for (const [name, change] of cases) {
      const raw = mutate(state, (copy) => change(copy.battle as Record<string, unknown>));
      const res = normalizeStageASave(raw);
      expect(res, name).toEqual({ ok: false, problem: 'battle' });
    }
  });
});
