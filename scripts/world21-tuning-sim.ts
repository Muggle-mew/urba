// #21, task-20: подбор пакета настройки НОВЫХ вещей и боссов 19/26/30.
// ИСТОРИЧЕСКИЙ HARNESS: рекомендуемый пакет `final` уже внесён в data (решение автора).
// Поэтому теперь `baseline` = настроенные данные; исходные «до/после» сохранены в world21-tuning-proposal.md.
// ВАЖНО: игровые данные/движок/UI не меняются. Все правки — только в памяти этого процесса:
// helper берёт WORLD21_ITEM_BY_ID / WORLD21_ENEMY_BY_ID, а мы временно подменяем свойства
// новых предметов и трёх поздних боссов перед прогоном и восстанавливаем базу перед следующим вариантом.
// Запуск: node scripts/world21-tuning-sim.mjs --variant final [--only ...] [--out json]
import {
  WORLD21_ENEMY_BY_ID,
  WORLD21_ITEM_BY_ID,
  WORLD21_ITEMS,
  WORLD21_SERIES,
  worldBossRewards,
  worldSeriesForLevel,
} from '../packages/shared/src/index.ts';
import type { ArmorByZone, EnemyDef, ItemBonus, ItemDef } from '../packages/shared/src/index.ts';
import {
  BOSS_CONFIGS,
  DUNGEON_CONFIGS,
  KIT_LABELS,
  assertEngineApi,
  auditCatalog,
  catalogComparisons,
  heroSnapshot,
  seriesWeaponSweep,
  simulateBoss,
  simulateDungeons,
  simulateWeapons,
  kitTable,
  verifyXp,
} from './world21-simulation.ts';
import type { BossConfig, DungeonConfig, KitId } from './world21-simulation.ts';

// ---------------------------------------------------------------------------
// Пакеты настройки. Базовые значения — из текущих данных; здесь только дельты.
// Разрешённые поля: новые предметы — armor/bonuses/damageMin/damageMax/price;
// боссы 19/26/30 — maxHp/minDamage/maxDamage/armor/critChance/dodgeChance/parryChance/weaponMastery/phase2.
// ---------------------------------------------------------------------------

export interface ItemTune {
  armor?: ArmorByZone;
  bonuses?: ItemBonus;
  damageMin?: number;
  damageMax?: number;
  price?: number;
}
export interface BossTune {
  maxHp?: number;
  minDamage?: number;
  maxDamage?: number;
  armor?: ArmorByZone;
  critChance?: number;
  dodgeChance?: number;
  parryChance?: number;
  weaponMastery?: number;
  phase2?: { damageBonus?: number; armorBonus?: number };
}
export interface Package {
  title: string;
  notes: string;
  items: Record<string, ItemTune>;
  bosses: Record<string, BossTune>;
}

const A = (a1: number, a2: number, a3: number, a4: number): ArmorByZone => ({ 1: a1, 2: a2, 3: a3, 4: a4 });

/** Сборщик 4–6: новые доспехи = по защите как старый базовый комплект (броня/HP/парирование), но дешевле. */
const SBORSHCHIK_ARMOR: Record<string, ItemTune> = {
  gear_scrap_shield: { armor: A(0, 3, 2, 0), bonuses: { parryChance: 0.04 } },
  gear_scrap_head: { armor: A(4, 0, 0, 0), bonuses: { maxHp: 5 } },
  gear_scrap_chest: { armor: A(0, 5, 0, 0), bonuses: { maxHp: 10 } },
  gear_scrap_waist: { armor: A(0, 0, 4, 0), bonuses: { maxHp: 5 } },
  gear_scrap_legs: { armor: A(0, 0, 0, 4), bonuses: { maxHp: 5 } },
};

/** Караван 7–9: «усилить новые доспехи» при сохранённой винтовке выжившего (вариант A). */
const KARAVAN_ARMOR_A: Record<string, ItemTune> = {
  gear_caravan_shield: { armor: A(0, 4, 2, 0), bonuses: { parryChance: 0.06 } },
  gear_caravan_head: { armor: A(5, 0, 0, 0), bonuses: { maxHp: 8 } },
  gear_caravan_chest: { armor: A(0, 6, 0, 0), bonuses: { maxHp: 15 } },
  gear_caravan_waist: { armor: A(0, 0, 5, 0), bonuses: { maxHp: 8 } },
  gear_caravan_legs: { armor: A(0, 0, 0, 5), bonuses: { maxHp: 8 } },
};

/** Караван 7–9, вариант B — мягче A: та же броня 5/10/7/5, но +25 HP и +4% парирования. */
const KARAVAN_ARMOR_B: Record<string, ItemTune> = {
  gear_caravan_shield: { armor: A(0, 4, 2, 0), bonuses: { parryChance: 0.04 } },
  gear_caravan_head: { armor: A(5, 0, 0, 0), bonuses: { maxHp: 5 } },
  gear_caravan_chest: { armor: A(0, 6, 0, 0), bonuses: { maxHp: 10 } },
  gear_caravan_waist: { armor: A(0, 0, 5, 0), bonuses: { maxHp: 5 } },
  gear_caravan_legs: { armor: A(0, 0, 0, 5), bonuses: { maxHp: 5 } },
};

/**
 * Новые оружия 10–30 — разные профили, чтобы пулемёт Владыки (7–12, +3 силы, +4% парирования,
 * бесплатный трофей) не был строго хуже уже на 10-м:
 *   Отлив (10): +3 силы, +2% пар., 8–12 — больше урона, меньше парирования, чем у пулемёта;
 *   Тюк (13):   +2 силы, +6% пар., 8–12 — больше парирования, чуть меньше урона/HP;
 *   Мираж (16): +4 силы, +2% пар., 8–12 — больше урона/HP, меньше парирования;
 *   Тигель (19) и далее: +3 силы, +5% пар., базовый урон 8–12 / 9–13 / 10–14 / 11–15 —
 *   постепенный апгрейд, начиная с 19-го.
 * Цены не меняются (90/108/126/144/162/180/198).
 */
const WEAPON_TUNES: Record<string, ItemTune> = {
  gear_brine_weapon: { bonuses: { strength: 3, parryChance: 0.02 }, damageMin: 8, damageMax: 12 },
  gear_cargo_weapon: { bonuses: { strength: 2, parryChance: 0.06 }, damageMin: 8, damageMax: 12 },
  gear_glass_weapon: { bonuses: { strength: 4, parryChance: 0.02 }, damageMin: 8, damageMax: 12 },
  gear_slag_weapon: { bonuses: { strength: 3, parryChance: 0.05 }, damageMin: 8, damageMax: 12 },
  gear_roll_weapon: { bonuses: { strength: 3, parryChance: 0.05 }, damageMin: 9, damageMax: 13 },
  gear_furnace_weapon: { bonuses: { strength: 3, parryChance: 0.05 }, damageMin: 10, damageMax: 14 },
  gear_sun_weapon: { bonuses: { strength: 3, parryChance: 0.05 }, damageMin: 11, damageMax: 15 },
};

function weaponTunes(): Record<string, ItemTune> {
  return clone(WEAPON_TUNES);
}

/**
 * Поздние боссы 19/26/30: умеренные HP/урон, средние/длинные бои.
 * Барон — сознательный компромисс: при фиксированном уровне 19 и герое 14 статы босса не позволяют
 * одновременно получить 75–85% на 19-м и ≥35–40% полного похода на 14-м (см. отчёт, граница);
 * приоритет отдан нижней границе, поэтому Барон на 19-м остаётся почти базовым (урон 36–48, HP 280).
 * Мастер и Гелиос дают 75–85% на своём уровне, сохраняя старым/миксу 50–75% и нижнюю границу ≥35–40%.
 */
const LATE_BOSSES: Record<string, BossTune> = {
  en_salt_baron: { maxHp: 280, minDamage: 36, maxDamage: 48, armor: A(10, 11, 10, 9), critChance: 0.12, dodgeChance: 0.06, parryChance: 0.08, weaponMastery: 5, phase2: { damageBonus: 5, armorBonus: 3 } },
  en_smelter: { maxHp: 800, minDamage: 48, maxDamage: 64, armor: A(13, 15, 13, 12), critChance: 0.10, dodgeChance: 0.05, parryChance: 0.13, weaponMastery: 6, phase2: { damageBonus: 5, armorBonus: 4 } },
  en_helios_zero: { maxHp: 450, minDamage: 46, maxDamage: 60, armor: A(14, 16, 14, 13), critChance: 0.12, dodgeChance: 0.08, parryChance: 0.08, weaponMastery: 7, phase2: { damageBonus: 10, armorBonus: 5 } },
};

const PACKAGES: Record<string, Package> = {
  baseline: { title: 'База (#21 до настройки)', notes: 'Без изменений.', items: {}, bosses: {} },
  armorA: {
    title: 'Броня 4–9, вариант A (боссы и оружие — база)',
    notes: 'Сборщик = старая базовая защита по статам; Караван — усиленная броня A; оружия/боссы без изменений.',
    items: { ...SBORSHCHIK_ARMOR, ...KARAVAN_ARMOR_A },
    bosses: {},
  },
  armorB: {
    title: 'Броня 4–9, вариант B (боссы и оружие — база)',
    notes: 'Сборщик = старая базовая защита; Караван — броня 5/10/7/5, +25 HP, +4% парирования; оружия/боссы без изменений.',
    items: { ...SBORSHCHIK_ARMOR, ...KARAVAN_ARMOR_B },
    bosses: {},
  },
  final: {
    title: 'Рекомендуемый пакет (броня 4–9 + новые оружия + поздние боссы)',
    notes: 'Сборщик = старая базовая защита; Караван — усиленная броня A (5/10/7/5, +39 HP, +6% пар.); новые оружия — разные профили (sidegrade к пулемёту на 10–16, апгрейд с 19); боссы 19/26/30 — умеренные: HP 280/800/450, урон 36–48/48–64/46–60, фаза +5/+3, +5/+4, +10/+5. Барон на 19-м — компромисс в пользу нижней границы 14-го.',
    items: { ...SBORSHCHIK_ARMOR, ...KARAVAN_ARMOR_A, ...weaponTunes() },
    bosses: LATE_BOSSES,
  },
};

// ---------------------------------------------------------------------------
// Снимки базы и применение пакета
// ---------------------------------------------------------------------------

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const baselineItems = new Map<string, ItemDef>();
for (const item of WORLD21_ITEMS) baselineItems.set(item.id, clone(item));
const baselineBosses = new Map<string, EnemyDef>();
for (const boss of Object.values(WORLD21_ENEMY_BY_ID)) if (boss.boss) baselineBosses.set(boss.id, clone(boss));
const baselineSeries = clone(WORLD21_SERIES);
const oldIds = [...baselineItems.values()].filter((i) => !i.id.startsWith('gear_')).map((i) => i.id);
const newIds = [...baselineItems.keys()].filter((id) => id.startsWith('gear_'));

function restoreObject(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const key of Object.keys(target)) if (!(key in source)) delete target[key];
  for (const key of Object.keys(source)) target[key] = clone(source[key]);
}

let activeVariant = 'baseline';

function applyPackageDef(pkg: Package): Package {
  // Восстанавливаем все предметы и боссов из снимка (старые не должны меняться никогда).
  for (const item of WORLD21_ITEMS) restoreObject(item as unknown as Record<string, unknown>, baselineItems.get(item.id) as unknown as Record<string, unknown>);
  for (const [id, boss] of Object.entries(WORLD21_ENEMY_BY_ID)) {
    const source = baselineBosses.get(id);
    if (source) restoreObject(boss as unknown as Record<string, unknown>, source as unknown as Record<string, unknown>);
    else restoreObject(boss as unknown as Record<string, unknown>, clone(boss) as unknown as Record<string, unknown>);
  }
  // Применяем только разрешённые ID и только разрешённые поля.
  for (const [id, tune] of Object.entries(pkg.items)) {
    if (!id.startsWith('gear_')) throw new Error(`Запрещено менять старый предмет: ${id}`);
    const def = WORLD21_ITEM_BY_ID[id];
    if (!def) throw new Error(`Нет нового предмета: ${id}`);
    if (tune.armor) def.armor = clone(tune.armor);
    if (tune.bonuses) def.bonuses = clone(tune.bonuses);
    if (tune.damageMin !== undefined) def.damageMin = tune.damageMin;
    if (tune.damageMax !== undefined) def.damageMax = tune.damageMax;
    if (tune.price !== undefined) {
      def.price = tune.price;
      def.sellPrice = Math.floor((tune.price * 35) / 100);
    }
  }
  for (const [id, tune] of Object.entries(pkg.bosses)) {
    if (!['en_salt_baron', 'en_smelter', 'en_helios_zero'].includes(id)) throw new Error(`Запрещено менять босса: ${id}`);
    const boss = WORLD21_ENEMY_BY_ID[id];
    if (!boss) throw new Error(`Нет босса: ${id}`);
    if (tune.maxHp !== undefined) boss.maxHp = tune.maxHp;
    if (tune.minDamage !== undefined) boss.minDamage = tune.minDamage;
    if (tune.maxDamage !== undefined) boss.maxDamage = tune.maxDamage;
    if (tune.armor) boss.armor = clone(tune.armor);
    if (tune.critChance !== undefined) boss.critChance = tune.critChance;
    if (tune.dodgeChance !== undefined) boss.dodgeChance = tune.dodgeChance;
    if (tune.parryChance !== undefined) boss.parryChance = tune.parryChance;
    if (tune.weaponMastery !== undefined) boss.weaponMastery = tune.weaponMastery;
    if (tune.phase2 && boss.boss) {
      if (tune.phase2.damageBonus !== undefined) boss.boss.phase2.damageBonus = tune.phase2.damageBonus;
      if (tune.phase2.armorBonus !== undefined) boss.boss.phase2.armorBonus = tune.phase2.armorBonus;
    }
  }
  activeVariant = pkg.title;
  return pkg;
}

function applyPackage(name: string): Package {
  const pkg = PACKAGES[name];
  if (!pkg) throw new Error(`Неизвестный вариант: ${name}`);
  return applyPackageDef(pkg);
}

/** Проверяет инварианты: старые 26 не изменились, состав серий/ID/уровни/награды/поведение боссов целы. */
function invariants(pkg: Package) {
  const oldUnchanged = oldIds.every((id) => {
    const item = WORLD21_ITEM_BY_ID[id];
    return JSON.stringify(item) === JSON.stringify(baselineItems.get(id));
  });
  const seriesSame = JSON.stringify(WORLD21_SERIES) === JSON.stringify(baselineSeries);
  const newIdsSame = newIds.every((id) => {
    const item = WORLD21_ITEM_BY_ID[id];
    const base = baselineItems.get(id)!;
    return (
      Boolean(item) &&
      item.name === base.name &&
      item.slot === base.slot &&
      item.kind === base.kind &&
      JSON.stringify(item.requirements) === JSON.stringify(base.requirements) &&
      item.price === base.price
    );
  });
  const bossesSameCore: Record<string, boolean> = {};
  for (const id of ['en_salt_baron', 'en_smelter', 'en_helios_zero', 'en_boss_psionic', 'en_ash_keeper']) {
    const boss = WORLD21_ENEMY_BY_ID[id];
    const base = baselineBosses.get(id)!;
    bossesSameCore[id] =
      boss.level === base.level &&
      boss.behavior === base.behavior &&
      JSON.stringify(boss.abilities) === JSON.stringify(base.abilities) &&
      JSON.stringify(boss.rewards) === JSON.stringify(base.rewards) &&
      JSON.stringify(worldBossRewards(boss.level)) === JSON.stringify(worldBossRewards(base.level));
  }
  const allowedFields = ['armor', 'bonuses', 'damageMin', 'damageMax', 'price', 'sellPrice'];
  const bossAllowedFields = [
    'maxHp', 'minDamage', 'maxDamage', 'armor', 'critChance', 'dodgeChance', 'parryChance',
    'weaponMastery', 'boss', 'level', 'behavior', 'abilities', 'rewards',
  ];
  const touchedNoForbidden = Object.keys(pkg.items).every((id) => {
    const def = WORLD21_ITEM_BY_ID[id];
    const base = baselineItems.get(id)!;
    for (const key of Object.keys(def)) {
      if (key === 'bonuses' && !(key in base)) continue;
      if (key === 'sellPrice') continue;
      if (JSON.stringify((def as unknown as Record<string, unknown>)[key]) !== JSON.stringify((base as unknown as Record<string, unknown>)[key])) {
        if (!allowedFields.includes(key)) return false;
      }
    }
    return true;
  });
  const bossesTouchedAllowed = Object.keys(pkg.bosses).every((id) => {
    const boss = WORLD21_ENEMY_BY_ID[id];
    const base = baselineBosses.get(id)!;
    for (const key of Object.keys(boss)) {
      if (JSON.stringify((boss as unknown as Record<string, unknown>)[key]) !== JSON.stringify((base as unknown as Record<string, unknown>)[key])) {
        if (!bossAllowedFields.includes(key)) return false;
      }
    }
    return true;
  });
  return { oldUnchanged, seriesSame, newIdsSame, bossesSameCore, touchedNoForbidden, bossesTouchedAllowed };
}

// ---------------------------------------------------------------------------
// Прогоны
// ---------------------------------------------------------------------------

function selectDungeonConfigs(ids?: string[]): DungeonConfig[] {
  if (!ids || ids.length === 0) return DUNGEON_CONFIGS;
  return DUNGEON_CONFIGS.filter((cfg) => ids.includes(cfg.dungeonId));
}

function selectBossConfigs(ids?: string[]): BossConfig[] {
  if (!ids || ids.length === 0) return BOSS_CONFIGS;
  return BOSS_CONFIGS.filter((cfg) => ids.includes(cfg.bossId) || ids.includes(cfg.dungeonId));
}

function runBosses(
  configs: BossConfig[],
  kits: KitId[],
  levels: 'both' | 'boss' | 'min',
  seeds: number,
  withCounterfactual: boolean,
) {
  const rows = [];
  for (const cfg of configs) {
    const heroLevels = levels === 'both' ? [cfg.minLevel, cfg.bossLevel] : levels === 'boss' ? [cfg.bossLevel] : [cfg.minLevel];
    for (const heroLevel of heroLevels) {
      for (const kit of kits) {
        rows.push(simulateBoss(cfg, heroLevel, kit, seeds, withCounterfactual));
      }
    }
  }
  return rows;
}

function publicKits(meta: { kits?: string; bossKits?: string }): { kits: KitId[]; bossKits: KitId[] } {
  return {
    kits: (meta.kits ? meta.kits.split(',') : ['series', 'mixed', 'prev', 'old']) as KitId[],
    bossKits: (meta.bossKits ? meta.bossKits.split(',') : ['series', 'mixed', 'prev', 'old']) as KitId[],
  };
}

export interface TuningOptions {
  variant: string;
  only: string[];
  dungeonSeeds: number;
  bossSeeds: number;
  weaponSeeds: number;
  kits?: string;
  bossKits?: string;
  dungeonIds?: string[];
  bossIds?: string[];
  bossLevels?: 'both' | 'boss' | 'min';
  counterfactual?: boolean;
  log?: (text: string) => void;
}

export function runTuning(options: TuningOptions) {
  assertEngineApi();
  const pkg = applyPackage(options.variant);
  const inv = invariants(pkg);
  const { kits, bossKits } = publicKits(options);
  const want = (name: string) => options.only.includes('all') || options.only.includes(name);
  const result: Record<string, unknown> = {
    package: { variant: options.variant, title: pkg.title, notes: pkg.notes, items: pkg.items, bosses: pkg.bosses },
    changed: {
      items: Object.keys(pkg.items).map((id) => ({
        id,
        before: clone(baselineItems.get(id)!),
        after: clone(WORLD21_ITEM_BY_ID[id]),
      })),
      bosses: Object.keys(pkg.bosses).map((id) => ({
        id,
        before: clone(baselineBosses.get(id)!),
        after: clone(WORLD21_ENEMY_BY_ID[id]),
      })),
    },
    invariants: inv,
    options: {
      dungeonSeeds: options.dungeonSeeds,
      bossSeeds: options.bossSeeds,
      weaponSeeds: options.weaponSeeds,
      kits,
      bossKits,
      dungeonIds: options.dungeonIds ?? 'all',
      bossIds: options.bossIds ?? 'all',
      bossLevels: options.bossLevels ?? 'both',
      counterfactual: options.counterfactual ?? true,
      tactic: 'smart',
    },
  };
  const log = options.log ?? (() => undefined);

  if (want('audit')) result.audit = auditCatalog();
  if (want('xp')) result.xp = verifyXp();

  if (want('kits')) result.kits = kitTable();

  if (want('stats')) {
    const levels = [4, 5, 6, 7, 8, 9, 10, 14, 19, 22, 26, 28, 30];
    result.stats = levels.map((level) => ({
      level,
      series: heroSnapshot(level, 'series'),
      prev: heroSnapshot(level, 'prev'),
      mixed: heroSnapshot(level, 'mixed'),
      old: heroSnapshot(level, 'old'),
    }));
  }

  if (want('weapons')) {
    result.weapons = simulateWeapons(options.weaponSeeds);
  }

  if (want('catalog')) {
    result.catalog = {
      comparisons: catalogComparisons([4, 5, 6, 7, 8, 9, 10, 14, 19, 22, 26, 28, 30]),
      seriesWeapons: seriesWeaponSweep([10, 13, 16, 19, 22, 25, 28, 30]),
    };
  }

  if (want('bosses')) {
    const configs = selectBossConfigs(options.bossIds);
    result.bosses = runBosses(configs, bossKits, options.bossLevels ?? 'both', options.bossSeeds, options.counterfactual ?? true);
  }

  if (want('dungeons')) {
    const configs = selectDungeonConfigs(options.dungeonIds);
    const { summaries } = simulateDungeons(options.dungeonSeeds, kits, configs, log);
    result.dungeons = summaries;
  }

  result.meta = { variant: options.variant, packageTitle: pkg.title };
  return result;
}

/**
 * Сетка кандидатов по одному боссу (для подбора). Предметы берутся из basePackage (обычно final),
 * босс заменяется целиком кандидатом. После вызова состояние процесса — последний кандидат.
 */
export function sweepBossVariants(
  basePackageName: string,
  bossId: string,
  candidates: { label: string; tune: BossTune }[],
  heroLevels: number[],
  kits: KitId[],
  seeds: number,
  withCounterfactual = false,
) {
  const base = PACKAGES[basePackageName];
  if (!base) throw new Error(`Неизвестный вариант: ${basePackageName}`);
  const cfg = BOSS_CONFIGS.find((item) => item.bossId === bossId);
  if (!cfg) throw new Error(`Нет конфигурации босса ${bossId}`);
  const rows = [];
  for (const cand of candidates) {
    applyPackageDef({
      ...base,
      title: `sweep:${cand.label}`,
      notes: 'sweep',
      bosses: { ...base.bosses, [bossId]: cand.tune },
    });
    for (const heroLevel of heroLevels) {
      for (const kit of kits) {
        const row = simulateBoss(cfg, heroLevel, kit, seeds, withCounterfactual);
        rows.push({
          label: cand.label,
          bossId,
          heroLevel,
          kit,
          winPct: row.winPct,
          avgTurns: row.avgTurns,
          hpWinPct: row.avgHpAfterWinPct,
          phase2Pct: row.phase2TriggeredPct,
          noPhaseWinPct: row.noPhaseWinPct,
        });
      }
    }
  }
  return rows;
}

/** Сетка кандидатов по одному боссу на полном подземелье (completion/HP/turns). */
export function sweepBossDungeon(
  basePackageName: string,
  bossId: string,
  candidates: { label: string; tune: BossTune }[],
  dungeonId: string,
  levels: number[],
  kits: KitId[],
  seeds: number,
) {
  const base = PACKAGES[basePackageName];
  if (!base) throw new Error(`Неизвестный вариант: ${basePackageName}`);
  const rows = [];
  for (const cand of candidates) {
    applyPackageDef({
      ...base,
      title: `sweepD:${cand.label}`,
      notes: 'sweep',
      bosses: { ...base.bosses, [bossId]: cand.tune },
    });
    const { summaries } = simulateDungeons(seeds, kits, [{ dungeonId, levels }], undefined);
    rows.push({
      label: cand.label,
      summaries: summaries.map((s) => ({
        level: s.level,
        kit: s.kit,
        clearedPct: s.clearedPct,
        avgTurnsPerRun: s.avgTurnsPerRun,
        avgHpAfterClearPct: s.avgHpAfterClearPct,
      })),
    });
  }
  return rows;
}

// Для CLI/JSON: только публичные имена.
export const TUNING_PACKAGES = Object.fromEntries(
  Object.entries(PACKAGES).map(([name, pkg]) => [name, { title: pkg.title, notes: pkg.notes, items: pkg.items, bosses: pkg.bosses }]),
);
export { KIT_LABELS };
