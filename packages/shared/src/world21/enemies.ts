// #21 + task-28: 8 обычных видов (5 старых + 3 новых) и 5 боссов.
// task-28 (balance/one-zone): под одну зону и E-цели 40–58% настроены все пять боссов
// (6/10 — на своём уровне, 19/26/30 — свой 40–58%, минимальный 15–35%); награды, уровни,
// поведение и способности не менялись. Обычные виды масштабируются в world-state.ts.
// Опорные статы старых пяти — из data/enemies.ts; опорный уровень R — старый level.
import type { EnemyDef } from '../types';

export const WORLD21_ENEMIES: EnemyDef[] = [
  // ---------- Пять прежних видов (R = старый level; поведение и приёмы сохранены) ----------
  {
    id: 'en_raider', icon: 'assets/sprites/en_raider.png', name: 'Рейдер',
    description: 'Агрессивный налётчик. Бьёт туда, где меньше брони, и часто вкладывает силы в прямой урон.',
    level: 1, baseLevel: 1, maxHp: 42, maxSpirit: 12,
    stats: { strength: 6, dexterity: 4, intuition: 3, intelligence: 2 },
    minDamage: 3, maxDamage: 6, armor: { 1: 1, 2: 2, 3: 1, 4: 1 },
    critChance: 0.08, dodgeChance: 0.05, parryChance: 0.02, weaponMastery: 1,
    behavior: 'aggressive', abilities: ['ab_enemy_salvo'],
    rewards: { exp: 45, gold: 12, itemId: 'h_dust_helmet' },
  },
  {
    id: 'en_drone_guard', icon: 'assets/sprites/en_drone_guard.png', name: 'Дрон-страж',
    description: 'Защитный дрон. Предпочитает блокировать удары, усиливать броню и контратаковать.',
    level: 2, baseLevel: 2, maxHp: 58, maxSpirit: 16,
    stats: { strength: 7, dexterity: 2, intuition: 3, intelligence: 4 },
    minDamage: 3, maxDamage: 5, armor: { 1: 3, 2: 4, 3: 3, 4: 2 },
    critChance: 0.04, dodgeChance: 0.02, parryChance: 0.08, weaponMastery: 1,
    behavior: 'defensive', abilities: ['ab_enemy_armor', 'ab_enemy_salvo'],
    rewards: { exp: 50, gold: 14, itemId: 'q_serum' },
  },
  {
    id: 'en_psionic', icon: 'assets/sprites/en_psionic.png', name: 'Псионик',
    description: 'Мутировавший человек с пси-способностями. Тактичен, травит токсинами.',
    level: 3, baseLevel: 3, maxHp: 46, maxSpirit: 20,
    stats: { strength: 3, dexterity: 5, intuition: 6, intelligence: 7 },
    minDamage: 4, maxDamage: 7, armor: { 1: 1, 2: 2, 3: 2, 4: 1 },
    critChance: 0.1, dodgeChance: 0.09, parryChance: 0.02, weaponMastery: 2,
    behavior: 'tactical', abilities: ['ab_enemy_toxins'],
    rewards: { exp: 55, gold: 16, itemId: 'q_drone_chip' },
  },
  {
    id: 'en_rad_rat', icon: 'assets/sprites/en_rad_rat.png', name: 'Радиационная крыса',
    description: 'Быстрый и злой грызун. Бьёт в открытые зоны и не отступает.',
    level: 2, baseLevel: 2, maxHp: 38, maxSpirit: 8,
    stats: { strength: 4, dexterity: 6, intuition: 3, intelligence: 1 },
    minDamage: 3, maxDamage: 6, armor: { 1: 1, 2: 1, 3: 1, 4: 1 },
    critChance: 0.08, dodgeChance: 0.12, parryChance: 0.02, weaponMastery: 1,
    behavior: 'aggressive', abilities: ['ab_enemy_salvo'],
    rewards: { exp: 40, gold: 10, itemId: 'p_small_stim' },
  },
  {
    id: 'en_sec_turret', icon: 'assets/sprites/en_sec_turret.png', name: 'Охранная турель',
    description: 'Автоматическая турель старого завода. Держит броню и бьёт залпами.',
    level: 3, baseLevel: 3, maxHp: 72, maxSpirit: 18,
    stats: { strength: 8, dexterity: 3, intuition: 3, intelligence: 3 },
    minDamage: 4, maxDamage: 7, armor: { 1: 3, 2: 4, 3: 3, 4: 2 },
    critChance: 0.05, dodgeChance: 0.02, parryChance: 0.1, weaponMastery: 1,
    behavior: 'defensive', abilities: ['ab_enemy_armor', 'ab_enemy_salvo'],
    rewards: { exp: 60, gold: 20, itemId: 'p_field_medkit' },
  },

  // ---------- Три новых обычных вида ----------
  {
    id: 'en_scavenger', emoji: '🦴', name: 'Радиоактивный падальщик',
    description: 'Агрессивный мутант Соли. Бьёт в открытые зоны и вкладывает силы в прямой урон.',
    level: 14, baseLevel: 14, maxHp: 100, maxSpirit: 12,
    stats: { strength: 10, dexterity: 8, intuition: 4, intelligence: 2 },
    minDamage: 6, maxDamage: 9, armor: { 1: 3, 2: 4, 3: 3, 4: 2 },
    critChance: 0.08, dodgeChance: 0.1, parryChance: 0.02, weaponMastery: 3,
    behavior: 'aggressive', abilities: ['ab_enemy_salvo'],
    rewards: { exp: 110, gold: 38 },
  },
  {
    id: 'en_chem_zombie', emoji: '🧟', name: 'Химический зомби',
    description: 'Тактический мутант химической поймы. Травит токсинами и выбирает защиту под удар.',
    level: 8, baseLevel: 8, maxHp: 76, maxSpirit: 16,
    stats: { strength: 7, dexterity: 3, intuition: 6, intelligence: 5 },
    minDamage: 5, maxDamage: 8, armor: { 1: 2, 2: 3, 3: 2, 4: 1 },
    critChance: 0.05, dodgeChance: 0.03, parryChance: 0.03, weaponMastery: 2,
    behavior: 'tactical', abilities: ['ab_enemy_toxins'],
    rewards: { exp: 80, gold: 26 },
  },
  {
    id: 'en_welder', emoji: '🔥', name: 'Сварщик «Гелиоса»',
    description: 'Оборонительный мутант завода. Держит броню, усиливает её и бьёт залпами.',
    level: 26, baseLevel: 26, maxHp: 174, maxSpirit: 20,
    stats: { strength: 14, dexterity: 5, intuition: 6, intelligence: 7 },
    minDamage: 9, maxDamage: 13, armor: { 1: 8, 2: 10, 3: 8, 4: 7 },
    critChance: 0.06, dodgeChance: 0.03, parryChance: 0.1, weaponMastery: 6,
    behavior: 'defensive', abilities: ['ab_enemy_armor', 'ab_enemy_salvo'],
    rewards: { exp: 170, gold: 62 },
  },

  // ---------- Пять боссов (фиксированные уровни, вторая фаза +2 урона / +2 брони) ----------
  {
    id: 'en_ash_keeper', emoji: '⚱️', name: 'Смотритель золы',
    description: 'Хозяин Пепелища. Оборонительный босс: держит броню и не даёт выйти из-под обстрела.',
    level: 6, baseLevel: 6, maxHp: 228, maxSpirit: 22,
    stats: { strength: 8, dexterity: 3, intuition: 4, intelligence: 5 },
    minDamage: 15, maxDamage: 20, armor: { 1: 4, 2: 5, 3: 4, 4: 3 },
    critChance: 0.06, dodgeChance: 0.03, parryChance: 0.07, weaponMastery: 2,
    behavior: 'defensive', abilities: ['ab_enemy_armor'],
    rewards: { exp: 280, gold: 66 },
    boss: { phaseAt: 0.5, phase2: { damageBonus: 3, armorBonus: 2, message: 'Смотритель золы раскаляет пепел — вторая фаза!' } },
  },
  {
    id: 'en_boss_psionic', icon: 'assets/sprites/en_boss_psionic.png', emoji: '🔮', name: 'Псионик-Владыка',
    description: 'Бывший учёный «Гелиоса», мутировавший в существо с психическими способностями. Тактичен, травит токсинами и бьёт залпами.',
    level: 10, baseLevel: 10, maxHp: 292, maxSpirit: 30,
    stats: { strength: 9, dexterity: 5, intuition: 5, intelligence: 7 },
    minDamage: 15, maxDamage: 20, armor: { 1: 6, 2: 7, 3: 6, 4: 5 },
    critChance: 0.1, dodgeChance: 0.08, parryChance: 0.05, weaponMastery: 2,
    behavior: 'tactical', abilities: ['ab_enemy_toxins', 'ab_enemy_salvo'],
    rewards: { exp: 360, gold: 90, itemId: 'w_psionic_mg' },
    boss: { phaseAt: 0.5, phase2: { damageBonus: 3, armorBonus: 3, message: 'Псионик-Владыка впитывает энергию руин — вторая фаза!' } },
  },
  {
    id: 'en_salt_baron', emoji: '👑', name: 'Солевой барон',
    description: 'Хозяин Соляных шахт. Агрессивный босс, полагающийся на прямой урон и залпы.',
    level: 19, baseLevel: 19, maxHp: 270, maxSpirit: 30,
    stats: { strength: 13, dexterity: 7, intuition: 6, intelligence: 5 },
    minDamage: 34, maxDamage: 46, armor: { 1: 9, 2: 10, 3: 9, 4: 8 },
    critChance: 0.12, dodgeChance: 0.06, parryChance: 0.08, weaponMastery: 5,
    behavior: 'aggressive', abilities: ['ab_enemy_salvo'],
    rewards: { exp: 540, gold: 144 },
    boss: { phaseAt: 0.5, phase2: { damageBonus: 4, armorBonus: 3, message: 'Солевой барон идёт на таран — вторая фаза!' } },
  },
  {
    id: 'en_smelter', emoji: '🔨', name: 'Мастер плавки',
    description: 'Хозяин Завода. Оборонительный босс в тяжёлой броне, усиливает защиту и бьёт залпами.',
    level: 26, baseLevel: 26, maxHp: 735, maxSpirit: 32,
    stats: { strength: 15, dexterity: 5, intuition: 7, intelligence: 8 },
    minDamage: 46, maxDamage: 61, armor: { 1: 12, 2: 14, 3: 12, 4: 11 },
    critChance: 0.1, dodgeChance: 0.05, parryChance: 0.13, weaponMastery: 6,
    behavior: 'defensive', abilities: ['ab_enemy_armor', 'ab_enemy_salvo'],
    rewards: { exp: 680, gold: 186 },
    boss: { phaseAt: 0.5, phase2: { damageBonus: 4, armorBonus: 3, message: 'Мастер плавки запускает горн на полную — вторая фаза!' } },
  },
  {
    id: 'en_helios_zero', emoji: '☢️', name: 'Гелиос-Ноль',
    description: 'Страж Глубинного разлома. Тактичный босс: токсины, залпы и точный выбор защиты.',
    level: 30, baseLevel: 30, maxHp: 500, maxSpirit: 36,
    stats: { strength: 16, dexterity: 8, intuition: 9, intelligence: 10 },
    minDamage: 48, maxDamage: 63, armor: { 1: 14, 2: 16, 3: 14, 4: 13 },
    critChance: 0.12, dodgeChance: 0.08, parryChance: 0.08, weaponMastery: 7,
    behavior: 'tactical', abilities: ['ab_enemy_toxins', 'ab_enemy_salvo'],
    rewards: { exp: 760, gold: 210 },
    boss: { phaseAt: 0.5, phase2: { damageBonus: 10, armorBonus: 5, message: 'Гелиос-Ноль открывает шлюзы реактора — вторая фаза!' } },
  },
];

export const WORLD21_ENEMY_BY_ID: Record<string, EnemyDef> = Object.fromEntries(
  WORLD21_ENEMIES.map((enemy) => [enemy.id, enemy]),
);

/** Пять старых видов и три новых обычных вида (без боссов). */
export const WORLD21_ORDINARY_SPECIES = WORLD21_ENEMIES.filter((enemy) => !enemy.boss);
export const WORLD21_BOSS_SPECIES = WORLD21_ENEMIES.filter((enemy) => Boolean(enemy.boss));
