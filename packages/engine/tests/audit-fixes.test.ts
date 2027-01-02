// Тесты исправлений игрового аудита URBA-audit-v2:
// URBA-03/16 (описания связок и отмена шага), URBA-11 (грамматика логов боя),
// URBA-14 (статусы fetch-заданий), URBA-13 (ранжирование целей задания)
// и мобильная сводка последнего хода summarizeLastTurn.
import { describe, expect, it } from 'vitest';
import { BALANCE, COMBO_BY_ID, COMBOS, getItemDef } from '@urba/shared';
import type { BattleState, ComboDef, GameState, Rng } from '@urba/shared';
import {
  acceptQuest,
  addItemById,
  completeQuest,
  createBattle,
  createInitialState,
  getQuestState,
  onEnemyKilled,
  rankQuestTargets,
  refreshQuestStatuses,
  resolveTurn,
  summarizeLastTurn,
} from '@urba/engine';

// ---------- Вспомогательные фабрики ----------

function makeState(name = 'Пеплэй'): GameState {
  return createInitialState('ark', name, 0);
}

/**
 * Детерминированный rng: уклонений/критов/парирований/пробитий нет, урон всегда максимальный.
 * Вероятностный ИИ при этом выбирает предпочтительную ветку (слабую зону с p=0.65), чтобы
 * сценарии ниже оставались предсказуемыми: рейдер по-прежнему бьёт в «голову» [1].
 */
function noLuckRng(): Rng {
  return {
    next: () => 0.5,
    int: (min, max) => Math.max(min, max),
    chance: (p) => p >= BALANCE.combat.aggressiveWeakZoneChance,
  };
}

/** Срабатывают только гарантированные шансы (p >= 1): критический удар при critChance = 1. */
function critOnlyRng(): Rng {
  return {
    next: () => 0.5,
    int: (min, max) => Math.max(min, max),
    chance: (p) => p >= 1,
  };
}

/** Пробивается только блок (шанс blockBreakChance), остальные броски — неудачные. */
function blockBreakRng(): Rng {
  const breakChance = BALANCE.combat.blockBreakChance;
  return {
    next: () => 0.5,
    int: (min, max) => Math.max(min, max),
    chance: (p) => p === breakChance,
  };
}

/**
 * Срабатывают только гарантированные шансы; уклонение врага задаётся через dodgeChance = 1.
 * Как и noLuckRng, вероятностный ИИ выбирает предпочтительную ветку (слабую зону с p=0.65).
 */
function dodgeAllRng(): Rng {
  return {
    next: () => 0.5,
    int: (min, max) => Math.max(min, max),
    chance: (p) => p >= BALANCE.combat.aggressiveWeakZoneChance,
  };
}

/** Тактический враг: выбор способности и зон срабатывает (p >= 0.5), int — минимальный. */
function tacticalBleedRng(): Rng {
  return {
    next: () => 0.5,
    int: (min) => min,
    chance: (p) => p >= 0.5,
  };
}

/**
 * Предсказуемый бой с Рейдером: игрок «Пеплэй» бьёт на 10, у всех броня 2,
 * враг бьёт на 5, шансы уклонения/парирования/крита обнулены.
 * Защита врага на первом ходу — [2] (значение по умолчанию в resolveTurn).
 */
function deterministicBattle(enemyId = 'en_raider'): BattleState {
  const battle = createBattle(makeState(), enemyId, 1);
  battle.player.minDamage = 10;
  battle.player.maxDamage = 10;
  battle.player.damageMultiplier = 1;
  battle.player.critChance = 0;
  battle.player.effects = [];
  battle.player.armor = { 1: 2, 2: 2, 3: 2, 4: 2 };
  battle.player.hp = 1000;
  battle.player.maxHp = 1000;
  battle.player.spirit = 20;
  battle.player.maxSpirit = 20;
  battle.enemy.hp = 1000;
  battle.enemy.maxHp = 1000;
  battle.enemy.minDamage = 5;
  battle.enemy.maxDamage = 5;
  battle.enemy.armor = { 1: 2, 2: 2, 3: 2, 4: 2 };
  battle.enemy.critChance = 0;
  battle.enemy.dodgeChance = 0;
  battle.enemy.parryChance = 0;
  battle.enemy.effects = [];
  return battle;
}

// ---------- URBA-03/16: описания связок ----------

describe('URBA-03/16: описания связок соответствуют механике', () => {
  it('combo_burst: одна выбранная зона, убывающий множитель (1.0 / 0.6 / 0.4), цена сохранена', () => {
    const burst = COMBO_BY_ID['combo_burst']!;
    expect(burst.description).toBe(
      'Три выстрела в одну выбранную зону с убывающим множителем урона (1.0 / 0.6 / 0.4).',
    );
    // Старые пошаговые зоны из описания убраны: все шаги бьют в выбранную игроком зону.
    expect(burst.description).not.toContain('грудь → голова → ноги');
    expect(burst.description).not.toContain('нарастающим');
    // Множители, число шагов и цена в данных — прежние: 1.0 / 0.6 / 0.4, 4 ед. заряда.
    expect(burst.steps.map((s) => s.multiplier)).toEqual([1, 0.6, 0.4]);
    expect(burst.steps).toHaveLength(3);
    expect(burst.spiritCost).toBe(4);
    // Множители действительно убывают от шага к шагу.
    for (let i = 1; i < burst.steps.length; i++) {
      expect(burst.steps[i].multiplier).toBeLessThan(burst.steps[i - 1].multiplier);
    }
  });

  it('combo_rip и combo_suppress: одна выбранная зона и условие «Второй выстрел — только если первый попал.»', () => {
    const rip = COMBO_BY_ID['combo_rip']!;
    const suppress = COMBO_BY_ID['combo_suppress']!;
    for (const combo of [rip, suppress]) {
      expect(combo.description).toContain('Второй выстрел — только если первый попал.');
      expect(combo.description).toContain('одну выбранную зону');
      expect(combo.description).not.toMatch(/живот|груди|голову/i);
      expect(combo.steps[1].needDamage).toBe(true);
    }
    // Прежний смысл про кровотечение/подавление, множители и цены сохранены.
    expect(rip.description).toContain('кровотечение');
    expect(rip.description).toContain('4 урона за ход, 3 хода');
    expect(rip.steps[0]).toMatchObject({ effectId: 'bleed', effectTurns: 3, effectValue: 4, multiplier: 0.8 });
    expect(rip.steps[1].multiplier).toBe(0.6);
    expect(rip.spiritCost).toBe(5);
    expect(suppress.description).toContain('подавляет');
    expect(suppress.description).toContain('20%');
    expect(suppress.description).toContain('2 хода');
    expect(suppress.steps[0]).toMatchObject({ effectId: 'weaken', effectTurns: 2, effectValue: 0.2, multiplier: 0.9 });
    expect(suppress.steps[1].multiplier).toBe(0.7);
    expect(suppress.spiritCost).toBe(5);
    expect(COMBOS).toHaveLength(3);
  });
});

// ---------- URBA-16: лог отмены шага связки ----------

describe('URBA-16: лог отмены шага связки', () => {
  it('если первый выстрел не попал, второй отменяется понятной строкой', () => {
    const base = deterministicBattle();
    base.enemy.dodgeChance = 1; // первый выстрел уклонён
    const battle = resolveTurn(
      base,
      { attackZones: [3], defenseZones: [1], comboId: 'combo_rip' },
      dodgeAllRng(),
    );
    const texts = battle.log.map((l) => l.text);
    expect(texts).toContain('Второй выстрел отменён: первый не достиг цели.');
    expect(texts.some((t) => t.includes('Шаг 2 связки'))).toBe(false);
    expect(texts.some((t) => t.includes('пропущен'))).toBe(false);
    // Второй выстрел не наносил урон и не наложил кровотечение.
    expect(battle.enemy.hp).toBe(base.enemy.hp);
    expect(battle.enemy.effects.some((e) => e.id === 'bleed')).toBe(false);
    // В историю попала выбранная одна зона: все шаги связки бьют в неё.
    expect(battle.history[battle.history.length - 1].playerAttackZones).toEqual([3]);
  });

  it('для шагов после второго используется обобщённая формулировка «Шаг N связки отменён…»', () => {
    // В данных все связки двухшаговые; временная трёхшаговая проверяет обобщённую ветку.
    const custom: ComboDef = {
      id: 'combo_audit_three',
      name: 'Тестовая связка',
      description: 'Временная связка для теста.',
      spiritCost: 1,
      steps: [
        { attackZone: 1, multiplier: 1 },
        { attackZone: 2, multiplier: 1, needDamage: true },
        { attackZone: 3, multiplier: 1, needDamage: true },
      ],
    };
    COMBO_BY_ID[custom.id] = custom;
    try {
      const base = deterministicBattle();
      base.enemy.dodgeChance = 1;
      const battle = resolveTurn(
        base,
        { attackZones: [1], defenseZones: [1], comboId: custom.id },
        dodgeAllRng(),
      );
      const texts = battle.log.map((l) => l.text);
      expect(texts).toContain('Второй выстрел отменён: первый не достиг цели.');
      expect(texts).toContain('Шаг 3 связки отменён: предыдущий удар не достиг цели.');
      expect(texts.some((t) => t.startsWith('Шаг 2 связки'))).toBe(false);
      expect(battle.enemy.hp).toBe(base.enemy.hp);
    } finally {
      delete COMBO_BY_ID[custom.id];
    }
  });
});

// ---------- URBA-11: грамматика логов боя ----------

describe('URBA-11: грамматика логов боя', () => {
  it('удар без блока и крита: «Имя → зона: N урона. Броня N.»', () => {
    const battle = resolveTurn(deterministicBattle(), { attackZones: [1], defenseZones: [1] }, noLuckRng());
    const line = battle.log.find((l) => l.text.startsWith('Пеплэй → '))!;
    expect(line.text).toBe('Пеплэй → голова: 10 урона. Броня 2.');
    expect(line.tone).toBe('damage');
  });

  it('удар в защищённую зону: «Цель блокирует (−50% урона).», без запятой и без «Блок пробит»', () => {
    const battle = resolveTurn(deterministicBattle(), { attackZones: [2], defenseZones: [1] }, noLuckRng());
    const line = battle.log.find((l) => l.text.startsWith('Пеплэй → '))!;
    expect(line.text).toBe('Пеплэй → грудь: 3 урона. Цель блокирует (−50% урона). Броня 2.');
    expect(line.text).not.toContain('Блок пробит');
    expect(line.text).not.toContain('блокирует,');
  });

  it('пробитие блока: «Блок пробит.» с заглавной буквы и точкой', () => {
    const battle = resolveTurn(deterministicBattle(), { attackZones: [2], defenseZones: [1] }, blockBreakRng());
    const line = battle.log.find((l) => l.text.startsWith('Пеплэй → '))!;
    expect(line.text).toBe('Пеплэй → грудь: 8 урона. Блок пробит. Броня 2.');
    expect(line.text).not.toContain('Цель блокирует');
  });

  it('крит: «(КРИТ!)» в скобках сразу после урона, tone = crit', () => {
    const base = deterministicBattle();
    base.player.critChance = 1;
    const battle = resolveTurn(base, { attackZones: [1], defenseZones: [1] }, critOnlyRng());
    const line = battle.log.find((l) => l.text.startsWith('Пеплэй → '))!;
    // 10 × 1.15 (незащищённая зона) × 1.5 (крит) − 2 брони = 15.25 → 15.
    expect(line.text).toBe('Пеплэй → голова: 15 урона (КРИТ!). Броня 2.');
    expect(line.tone).toBe('crit');
    expect(line.text).not.toContain('КРИТ! ,');
  });

  it('кровотечение способностью: «X получает «Кровотечение» (3 урона за ход, 3 х.).»', () => {
    const battle = resolveTurn(
      deterministicBattle(),
      { attackZones: [1], defenseZones: [1], abilityId: 'ab_frag_round' },
      noLuckRng(),
    );
    const texts = battle.log.map((l) => l.text);
    expect(texts).toContain('Рейдер получает «Кровотечение» (3 урона за ход, 3 х.).');
    expect(texts.some((t) => t.startsWith('На '))).toBe(false);
    expect(texts.some((t) => t.includes('наложен'))).toBe(false);
    expect(battle.enemy.effects.some((e) => e.id === 'bleed')).toBe(true);
  });

  it('эффект шага связки combo_rip: «X получает «Кровотечение» (4 урона за ход, 3 х.).»', () => {
    const battle = resolveTurn(
      deterministicBattle(),
      { attackZones: [3], defenseZones: [1], comboId: 'combo_rip' },
      noLuckRng(),
    );
    const texts = battle.log.map((l) => l.text);
    expect(texts).toContain('Пеплэй использует связку «Разрывные очереди»!');
    expect(texts).toContain('Рейдер получает «Кровотечение» (4 урона за ход, 3 х.).');
    expect(texts).toContain('Рейдер теряет 4 здоровья от эффекта «Кровотечение».');
    expect(texts.some((t) => t.startsWith('На '))).toBe(false);
    expect(texts.some((t) => t.includes('наложен'))).toBe(false);
  });

  it('эффект шага связки combo_suppress: «X получает «Подавление» (2 х.).»', () => {
    const battle = resolveTurn(
      deterministicBattle(),
      { attackZones: [1], defenseZones: [1], comboId: 'combo_suppress' },
      noLuckRng(),
    );
    const texts = battle.log.map((l) => l.text);
    expect(texts).toContain('Пеплэй использует связку «Подавляющий шквал»!');
    expect(texts).toContain('Рейдер получает «Подавление» (2 х.).');
    expect(texts.some((t) => t.startsWith('На '))).toBe(false);
    expect(battle.enemy.effects.some((e) => e.id === 'weaken')).toBe(true);
  });
});

// ---------- URBA-14: статусы заданий ----------

describe('URBA-14: refreshQuestStatuses и fetch-задания', () => {
  it('onEnemyKilled сразу переводит fetch в completed после добычи предмета; без предмета — снова active', () => {
    const accepted = acceptQuest(createInitialState('ark', 'Страж', 0), 'qst_serum');
    expect(accepted.ok).toBe(true);
    expect(getQuestState(accepted.state, 'qst_serum')?.status).toBe('active');

    // Предмет выпал (как после победы над Дроном-стражем) — onEnemyKilled сразу закрывает задание.
    const withItem = { ...accepted.state, inventory: [...accepted.state.inventory] };
    const serum = getItemDef('q_serum');
    expect(serum).toBeTruthy();
    expect(addItemById(withItem, serum!, 'audit_serum_1')).toBe(true);

    const afterKill = onEnemyKilled(withItem, 'en_drone_guard');
    expect(getQuestState(afterKill, 'qst_serum')).toMatchObject({ status: 'completed', progress: 1 });

    // Предмет израсходован/потерян — задание снова активно.
    const withoutItem = { ...afterKill, inventory: afterKill.inventory.filter((i) => i.id !== 'q_serum') };
    expect(getQuestState(refreshQuestStatuses(withoutItem), 'qst_serum')).toMatchObject({
      status: 'active',
      progress: 0,
    });
  });

  it('completed fetch без предмета откатывается в active, а с предметом — остаётся completed', () => {
    const accepted = acceptQuest(createInitialState('ark', 'Страж', 0), 'qst_serum');
    // Устаревший статус completed, но предмета в сумке нет.
    const stale = {
      ...accepted.state,
      quests: accepted.state.quests.map((q) =>
        q.id === 'qst_serum' ? { ...q, status: 'completed' as const, progress: 1 } : q,
      ),
    };
    const fixed = refreshQuestStatuses(stale);
    expect(getQuestState(fixed, 'qst_serum')).toMatchObject({ status: 'active', progress: 0 });
    // Сдать такое задание нельзя.
    expect(completeQuest(stale, 'qst_serum').ok).toBe(false);

    // А с предметом completed сохраняется и прогресс равен count.
    const withItem = { ...accepted.state, inventory: [...accepted.state.inventory] };
    addItemById(withItem, getItemDef('q_serum')!, 'audit_serum_2');
    expect(getQuestState(refreshQuestStatuses(withItem), 'qst_serum')).toMatchObject({
      status: 'completed',
      progress: 1,
    });
  });

  it('completeQuest сдаёт fetch один раз; rewarded не пересчитывается и не сбрасывается', () => {
    const accepted = acceptQuest(createInitialState('ark', 'Страж', 0), 'qst_serum');
    const withItem = { ...accepted.state, inventory: [...accepted.state.inventory] };
    addItemById(withItem, getItemDef('q_serum')!, 'audit_serum_3');
    const completed = refreshQuestStatuses(withItem);
    expect(getQuestState(completed, 'qst_serum')?.status).toBe('completed');

    const done = completeQuest(completed, 'qst_serum');
    expect(done.ok).toBe(true);
    expect(getQuestState(done.state, 'qst_serum')?.status).toBe('rewarded');
    expect(done.state.inventory.some((i) => i.id === 'q_serum')).toBe(false);

    // Повторная сдача невозможна, награда не начисляется второй раз.
    const goldAfter = done.state.gold;
    const again = completeQuest(done.state, 'qst_serum');
    expect(again.ok).toBe(false);
    expect(again.error).toBe('Награда уже получена');
    expect(again.state.gold).toBe(goldAfter);

    // Пересчёт статусов не трогает rewarded и не откатывает его в active.
    const refreshed = refreshQuestStatuses(done.state);
    expect(getQuestState(refreshed, 'qst_serum')?.status).toBe('rewarded');
  });
});

// ---------- URBA-13: ранжирование целей задания ----------

describe('URBA-13: rankQuestTargets', () => {
  const base = createInitialState('ark', 'Тестер', 0);
  const atLevel = (level: number, locationId = 'loc_shelter12'): GameState => ({
    ...base,
    locationId,
    character: { ...base.character, level },
  });

  it('уровень 3, из Убежища 12: первой идёт «Ржавое поле» (3–5), а не Пепелище/Соляной тракт', () => {
    const ranked = rankQuestTargets(atLevel(3), 'qst_serum');
    expect(ranked.map((r) => r.loc.id)).toEqual([
      'loc_rust_field',
      'loc_ashfield',
      'loc_dead_forest',
      'loc_salt_tract',
      'loc_slag_hills',
    ]);
    expect(ranked[0].loc.name).toBe('Ржавое поле');
    expect(ranked[0].loc.levelRange).toEqual([3, 5]);
    expect(ranked[0].suitable).toBe(true);
    expect(ranked[0].here).toBe(false);
    expect(ranked[0].route).toEqual({ path: ['loc_shelter12', 'loc_rust_field'], seconds: 20 });
    // Подходящая по уровню одна; остальные отсортированы по времени маршрута (45, 45, 70, 70).
    expect(ranked.map((r) => r.suitable)).toEqual([true, false, false, false, false]);
    expect(ranked.map((r) => r.route?.seconds)).toEqual([20, 45, 45, 70, 70]);
    expect(ranked.every((r) => !r.here)).toBe(true);
  });

  it('уровень 6, из Убежища 12: первой идёт ближайшая подходящая — «Пепелище» (45 с), затем «Мёртвый лес»', () => {
    const ranked = rankQuestTargets(atLevel(6), 'qst_serum');
    expect(ranked.map((r) => r.loc.name)).toEqual([
      'Пепелище',
      'Мёртвый лес',
      'Ржавое поле',
      'Соляной тракт',
      'Шлаковые холмы',
    ]);
    expect(ranked.map((r) => r.suitable)).toEqual([true, true, false, false, false]);
    // У «Пепелища» и «Мёртвого леса» по 45 с — равенство решается исходным порядком локаций.
    expect(ranked.map((r) => r.route?.seconds)).toEqual([45, 45, 20, 70, 70]);
    expect(ranked[0].route).toEqual({
      path: ['loc_shelter12', 'loc_dump', 'loc_ashfield'],
      seconds: 45,
    });
    expect(ranked[1].route).toEqual({
      path: ['loc_shelter12', 'loc_rust_field', 'loc_dead_forest'],
      seconds: 45,
    });
    // Неподходящее «Ржавое поле» (20 с) идёт после подходящих, несмотря на более короткий маршрут.
    expect(ranked[2].loc.id).toBe('loc_rust_field');
    expect(ranked[2].suitable).toBe(false);
  });

  it('текущая локация помечается here с маршрутом 0 с; null-маршруты — в конце, порядок стабилен', () => {
    const fromRust = rankQuestTargets(atLevel(3, 'loc_rust_field'), 'qst_serum');
    const self = fromRust.find((r) => r.loc.id === 'loc_rust_field')!;
    expect(self.here).toBe(true);
    expect(self.route).toEqual({ path: ['loc_rust_field'], seconds: 0 });
    expect(fromRust[0].loc.id).toBe('loc_rust_field');
    expect(fromRust.filter((r) => r.here)).toHaveLength(1);

    // Неизвестная стартовая локация: маршрутов нет — подходящие раньше, внутри групп исходный порядок.
    const noRoutes = rankQuestTargets(atLevel(6, 'loc_unknown'), 'qst_serum');
    expect(noRoutes.map((r) => r.loc.id)).toEqual([
      'loc_ashfield',
      'loc_dead_forest',
      'loc_salt_tract',
      'loc_rust_field',
      'loc_slag_hills',
    ]);
    expect(noRoutes.every((r) => r.route === null && !r.here)).toBe(true);

    // Неизвестное задание — пустой список.
    expect(rankQuestTargets(atLevel(3), 'qst_unknown')).toEqual([]);
  });
});

// ---------- Мобильная сводка последнего хода ----------

describe('summarizeLastTurn: краткая сводка последнего хода', () => {
  it('пустой лог и лог только из системных записей → null', () => {
    const battle = createBattle(makeState(), 'en_raider', 1);
    expect(battle.log).toHaveLength(1);
    expect(battle.log[0].tone).toBe('system');
    expect(summarizeLastTurn(battle)).toBeNull();
    expect(summarizeLastTurn({ ...battle, log: [] })).toBeNull();
  });

  it('после хода: turn, dealt, received, lines, notes; функция чистая', () => {
    const base = deterministicBattle();
    const baseSnapshot = structuredClone(base);
    const battle = resolveTurn(base, { attackZones: [1], defenseZones: [1] }, noLuckRng());
    expect(base).toEqual(baseSnapshot); // resolveTurn не мутирует вход

    const report = summarizeLastTurn(battle);
    expect(report).toEqual({
      turn: 1,
      dealt: 10,
      received: 1,
      lines: [
        'Пеплэй → голова: 10 урона. Броня 2.',
        'Рейдер → голова: 1 урона. Цель блокирует (−50% урона). Броня 2.',
      ],
      notes: ['Рейдер → голова: 1 урона. Цель блокирует (−50% урона). Броня 2.'],
    });
    // Продолжающийся бой: turn отчёта = battle.turn − 1.
    expect(battle.turn).toBe(2);

    const battleSnapshot = structuredClone(battle);
    summarizeLastTurn(battle);
    expect(battle).toEqual(battleSnapshot);
  });

  it('после второго хода учитывается только последний обмен, а не весь лог', () => {
    let battle = resolveTurn(deterministicBattle(), { attackZones: [1], defenseZones: [1] }, noLuckRng());
    battle = resolveTurn(battle, { attackZones: [1], defenseZones: [1] }, noLuckRng());
    expect(battle.turn).toBe(3);
    const report = summarizeLastTurn(battle)!;
    expect(report.turn).toBe(2);
    expect(report.lines).toHaveLength(2);
    expect(report.dealt).toBe(10);
    expect(report.received).toBe(1);
    expect(report.lines).toEqual([
      'Пеплэй → голова: 10 урона. Броня 2.',
      'Рейдер → голова: 1 урона. Цель блокирует (−50% урона). Броня 2.',
    ]);
  });

  it('тики эффектов: урон врагу идёт в dealt, урон игроку — в received', () => {
    const base = deterministicBattle();
    base.enemy.effects = [{ id: 'bleed', name: 'Кровотечение', turnsLeft: 2, value: 4, kind: 'dot' }];
    base.player.effects = [{ id: 'bleed', name: 'Кровотечение', turnsLeft: 2, value: 5, kind: 'dot' }];
    const battle = resolveTurn(base, { attackZones: [1], defenseZones: [1] }, noLuckRng());
    const report = summarizeLastTurn(battle)!;
    expect(report.turn).toBe(1);
    expect(report.dealt).toBe(14); // 10 ударом + 4 тиком по врагу
    expect(report.received).toBe(6); // 1 ударом + 5 тиком по игроку
    expect(report.lines).toEqual([
      'Пеплэй → голова: 10 урона. Броня 2.',
      'Рейдер → голова: 1 урона. Цель блокирует (−50% урона). Броня 2.',
      'Пеплэй теряет 5 здоровья от эффекта «Кровотечение».',
      'Рейдер теряет 4 здоровья от эффекта «Кровотечение».',
    ]);
    expect(report.notes).toEqual(['Рейдер → голова: 1 урона. Цель блокирует (−50% урона). Броня 2.']);
  });

  it('кровотечение врага (токсины): тик по игроку учитывается в received', () => {
    // Игрок лечится, Псионик применяет «Токсичный газ» и накладывает кровотечение.
    const base = deterministicBattle('en_psionic');
    const battle = resolveTurn(
      base,
      { attackZones: [], defenseZones: [4], abilityId: 'ab_medkit' },
      tacticalBleedRng(),
    );
    expect(battle.player.effects.some((e) => e.id === 'bleed')).toBe(true);
    expect(battle.enemy.hp).toBe(1000); // игрок в этот ход не атаковал
    const report = summarizeLastTurn(battle)!;
    expect(report.turn).toBe(1);
    expect(report.dealt).toBe(0);
    // 5 урона «Токсичным газом» × 1.15 (незащищённая зона) − 2 брони = 3.75 → 4, плюс тик 2.
    expect(report.received).toBe(6);
    expect(report.lines).toEqual([
      'Пеплэй применяет «Аптечка»: +0 здоровья.',
      'Псионик применяет способность «Токсичный газ»!',
      'Псионик → голова: 4 урона. Броня 2.',
      'Пеплэй получает «Кровотечение» (2 урона за ход, 3 х.).',
      'Пеплэй теряет 2 здоровья от эффекта «Кровотечение».',
    ]);
    expect(report.notes).toEqual([]);
  });

  it('notes: уклонение, отмена шага и блок попадают в заметки', () => {
    const base = deterministicBattle();
    base.enemy.dodgeChance = 1;
    const battle = resolveTurn(
      base,
      { attackZones: [3], defenseZones: [1], comboId: 'combo_rip' },
      dodgeAllRng(),
    );
    const report = summarizeLastTurn(battle)!;
    expect(report.turn).toBe(1);
    expect(report.dealt).toBe(0);
    expect(report.received).toBe(1);
    expect(report.lines).toEqual([
      'Пеплэй использует связку «Разрывные очереди»!',
      'Пеплэй бьёт в зону «Живот», но Рейдер уклоняется!',
      'Второй выстрел отменён: первый не достиг цели.',
      'Рейдер → голова: 1 урона. Цель блокирует (−50% урона). Броня 2.',
    ]);
    expect(report.notes).toEqual([
      'Пеплэй бьёт в зону «Живот», но Рейдер уклоняется!',
      'Второй выстрел отменён: первый не достиг цели.',
      'Рейдер → голова: 1 урона. Цель блокирует (−50% урона). Броня 2.',
    ]);
  });

  it('после победы turn берётся из последней записи лога (turn не увеличивается)', () => {
    const base = deterministicBattle();
    base.enemy.hp = 1;
    const battle = resolveTurn(base, { attackZones: [1], defenseZones: [1] }, noLuckRng());
    expect(battle.status).toBe('victory');
    expect(battle.turn).toBe(1);
    const report = summarizeLastTurn(battle)!;
    expect(report.turn).toBe(1);
    expect(report.dealt).toBe(10);
    expect(report.received).toBe(0);
    expect(report.lines).toEqual(['Пеплэй → голова: 10 урона. Броня 2.']);
    expect(report.notes).toEqual([]);
  });
});
