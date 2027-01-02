// Единая конфигурация баланса. Поля с пометкой «допущение» не подтверждены данными референса
// и могут быть изменены без правки игровой логики.
// Внутренние имена полей gold/spirit оставлены историческими; в интерфейсе это «Крышки» и «Заряд».

import type { CharacterStats, Faction } from './types';

export interface FactionConfig {
  name: string;
  title: string;
  description: string;
  /** Прибавка к стартовым характеристикам (допущение). */
  statBonus: Partial<CharacterStats>;
  hpBonus: number;
  /** Прибавка к максимальному заряду (духу). */
  spiritBonus: number;
  /** Множитель урона (допущение). */
  damageMultiplier: number;
  critBonus: number;
  colors: { accent: string; glow: string; bg: string };
}

export const BALANCE = {
  /** Множитель ускорения всех таймеров. 1 = реальное время. */
  timeScale: 1,

  movement: {
    /** Единица параметра перехода из данных референса. Допущение: секунды. */
    unitIsSeconds: true,
    /** Минимальная длительность перехода, сек. */
    minSeconds: 1,
  },

  combat: {
    /**
     * Решение автора (02.01.2027): у героя, всех врагов и боссов одна зона атаки и
     * одна зона защиты за ход. Обычный удар, все шаги связки и атакующая способность
     * идут в одну выбранную зону; пары и смежность зон больше не применяются.
     * Цель дальнейшей настройки чисел — ≤60% побед на равном уровне (числа не менялись).
     */
    attackZonesMax: 1,
    defenseZonesMax: 1,
    /**
     * Решение автора (02.01.2027): тактическая защита вероятностна. С вероятностью
     * tacticalDefenseRepeatChance защищается зона последней атаки игрока, иначе —
     * равновероятно одна из трёх остальных зон 1–4. Поэтому фактическая доля защиты
     * последней зоны равна ровно p (60–70%), а не p + (1−p)/4.
     */
    tacticalDefenseRepeatChance: 0.65,
    /**
     * Решение автора (02.01.2027): агрессивный враг с вероятностью
     * aggressiveWeakZoneChance бьёт в зону минимальной брони (armorForAggressive),
     * иначе — равновероятно в одну из трёх остальных зон 1–4. Фактическая доля
     * ударов в слабую зону равна ровно p (60–70%), а не p + (1−p)/4.
     */
    aggressiveWeakZoneChance: 0.65,
    /** Допущение: бонус урона за совпадение зоны атаки с незащищённой зоной. */
    unprotectedBonus: 0.15,
    /** Допущение: множитель крита. */
    critMultiplier: 1.5,
    /** Допущение: блок уменьшает урон зоны. */
    blockReduction: 0.5,
    /** Допущение: шанс пробить блок. */
    blockBreakChance: 0.25,
    /** Допущение: максимальный шанс крита/уклонения/парирования, 0..1. */
    maxChance: 0.75,
    /** Допущение: базовые и производные коэффициенты. */
    critBase: 0.05,
    critPerIntuition: 0.004,
    dodgeBase: 0.03,
    dodgePerDexterity: 0.004,
    parryBase: 0.02,
    parryPerStrength: 0.003,
    hpBase: 40,
    hpPerStrength: 4,
    hpPerLevel: 12,
    spiritBase: 20,
    spiritPerIntelligence: 2,
    minDamagePerStrength: 0.5,
    maxDamagePerStrength: 1,
    unarmedMinDamage: 1,
    unarmedMaxDamage: 2,
    armorConst: 10,
    /** Допущение: восстановление духа за ход. */
    spiritRegenPerTurn: 2,
    /** Допущение: максимальное число ходов боя до ничьей. */
    maxTurns: 60,
    /** Допущение: минимальный урон при попадании. */
    minHitDamage: 1,
  },

  recovery: {
    /** Допущение: HP восстанавливается на hpPerTick каждые intervalMs вне боя. */
    hpPerTick: 1,
    intervalMs: 5000,
    /**
     * Решение автора (02.01.2027): вне боя здоровье восстанавливается как обычно,
     * в том числе в подземелье. Во время боя восстановление не идёт.
     */
    allowedInDungeon: true,
  },

  progression: {
    /** Подтверждено данными: exp(1)=100, exp(2)=120, exp(3)=144; далее округление ×1.2. */
    baseExp: 100,
    expGrowth: 1.2,
    /** Допущение: максимум уровней в первой версии. */
    maxLevel: 20,
    pointsPerLevel: 2,
    pointsOnFirstLevel: 3,
  },

  defeat: {
    /**
     * Решение автора (02.01.2027): за поражение — 10% опыта от возможной победы;
     * штрафа крышек нет (крышки не начисляются и не списываются). В поле герой
     * возвращается в Убежище 12, в подземелье остаётся в том же походе и комнате.
     */
    /** Доля опыта за победу, которую получает проигравший герой. */
    expPercent: 0.1,
    /** Допущение: здоровье после поражения (возрождение в поле, восстановление в подземелье). */
    reviveHpPercent: 0.25,
  },

  inventory: {
    /** Допущение: размер сумки. */
    maxSlots: 24,
  },

  healer: {
    /** Допущение: стоимость полного лечения = costPerLevel × уровень персонажа. */
    costPerLevel: 5,
  },

  dungeon: {
    floors: 3,
    /** Типы комнат этажа: генерируются по seed. */
    roomsPerFloor: 4,
    /** Допущение: золото из сундука — случайно в этих пределах. */
    chestGoldMin: 10,
    chestGoldMax: 30,
    /** Допущение: шанс найти в сундуке малый стимулятор. */
    chestItemChance: 0.3,
    /** Допущение: урон ловушки — доля от максимального здоровья. */
    hazardDamagePercent: 0.12,
    /** Допущение: шанс увернуться от ловушки = base + dexterity × perDex. */
    hazardDodgeBase: 0.35,
    hazardDodgePerDex: 0.02,
    /** Допущение: привал восстанавливает доли здоровья и духа. */
    restHpPercent: 0.3,
    restSpiritPercent: 0.5,
  },
} as const;

// ---------- Допущения: фракции ----------

export const FACTIONS: Record<Faction, FactionConfig> = {
  ark: {
    name: 'Ковчег',
    title: 'Ковчег',
    description: 'Инженеры и хранители знаний. +1 интеллект, +10 к здоровью.',
    statBonus: { intelligence: 1 },
    hpBonus: 10,
    spiritBonus: 0,
    damageMultiplier: 1,
    critBonus: 0,
    colors: { accent: '#7fd3c8', glow: '#d6fff8', bg: 'rgba(30, 90, 88, 0.4)' },
  },
  ash: {
    name: 'Пепел',
    title: 'Пепел',
    description: 'Пепельные налётчики. +1 сила, +10% к урону.',
    statBonus: { strength: 1 },
    hpBonus: 0,
    spiritBonus: 0,
    damageMultiplier: 1.1,
    critBonus: 0,
    colors: { accent: '#e08a4f', glow: '#ffd2a8', bg: 'rgba(110, 55, 25, 0.42)' },
  },
  rusted: {
    name: 'Ржавые',
    title: 'Ржавые',
    description: 'Сталкеры пустошей. +1 ловкость, +15% к шансу критического удара.',
    statBonus: { dexterity: 1 },
    hpBonus: 0,
    spiritBonus: 0,
    damageMultiplier: 1,
    critBonus: 0.15,
    colors: { accent: '#d0a04a', glow: '#ffe6a8', bg: 'rgba(100, 70, 20, 0.4)' },
  },
  anarchy: {
    name: 'Анархия',
    title: 'Анархия',
    description: 'Дикие отряды без вожаков. +1 сила, +1 ловкость.',
    statBonus: { strength: 1, dexterity: 1 },
    hpBonus: 0,
    spiritBonus: 0,
    damageMultiplier: 1,
    critBonus: 0,
    colors: { accent: '#e05555', glow: '#ffb0a0', bg: 'rgba(110, 40, 30, 0.4)' },
  },
  circuit: {
    name: 'Контур',
    title: 'Контур',
    description: 'Специалисты по имплантам и энергетике. +1 интеллект, +2 к максимальному заряду.',
    statBonus: { intelligence: 1 },
    hpBonus: 0,
    spiritBonus: 2,
    damageMultiplier: 1,
    critBonus: 0,
    colors: { accent: '#9f8cff', glow: '#ddd4ff', bg: 'rgba(60, 45, 120, 0.42)' },
  },
};

/** Допущение: стартовые характеристики до бонуса фракции. */
export const STARTING_STATS: CharacterStats = {
  strength: 5,
  dexterity: 5,
  intuition: 5,
  intelligence: 5,
};

/** Допущение: стартовые ресурсы персонажа. */
export const STARTING_RESOURCES = {
  gold: 40,
  hpBonusPercentBase: 0,
  startLocationId: 'loc_shelter12',
  /** Допущение: стартовые предметы (id из data/items). */
  weaponId: 'w_rusty_pistol',
  armorId: 'c_padded_vest',
  potionId: 'p_small_stim',
};
