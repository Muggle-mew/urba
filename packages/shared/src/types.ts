// Доменные типы URBA: персонаж, предметы, бой, мир (города/локации/подземелья), задания.
// Пакет @urba/shared не зависит от React и от браузера.

import type { FactionId } from './stage-a';

/** Старые ID фракций (формат сохранения v2). В новом старте #12 не используются. */
export type Faction = 'ark' | 'ash' | 'rusted' | 'anarchy' | 'circuit';

/**
 * Фракция героя: старый ID (для v2-образцов и отката), новый ID (#12) или null — нейтрал.
 */
export type FactionRef = Faction | FactionId | null;

export type AttackZone = 1 | 2 | 3 | 4;
export type StatKey = 'strength' | 'dexterity' | 'intuition' | 'intelligence';
export type EnemyBehavior = 'aggressive' | 'defensive' | 'tactical';

/** Диапазон рекомендуемых уровней [min, max]. */
export type LevelRange = [number, number];

// ---------- #21: мир трёх карт (схема v4) ----------

export type WorldPermit = 'salt' | 'kuznya';

/** Условия прохода по ориентированному ребру (для обратного направления не задаются). */
export interface TravelRequirement {
  permits?: WorldPermit[];
  minLevel?: number;
}

/** Одна карточка встречи на узле мира. Уровень и seed фиксируются до боя. */
export interface EncounterState {
  /** Уникальный ID встречи (enc_<узел>_<вид>_<серия>); повторный исход с тем же ID ничего не начисляет. */
  id: string;
  /** ID вида противника (en_*). */
  species: string;
  /** Узел, к которому относится карточка. */
  nodeId: string;
  /** Фактический уровень встречи. */
  level: number;
  seed: number;
}

/** Состояние мира v4: посещения, допуски, встречи, детерминированный генератор. */
export interface WorldState {
  /** Версия под-схемы мира (1). */
  schema: 1;
  /** Базовое зерно генерации встреч. */
  seed: number;
  /** Счётчик выданных карточек (для уникальных ID и зерна). */
  serial: number;
  /** Счётчик выданных предметов (для уникальных UID, в т.ч. отложенных наград). */
  rewardSerial: number;
  /** Посещённые узлы (фактические прибытия). */
  visited: string[];
  /** Постоянные допуски регионов. */
  permits: WorldPermit[];
  /** Карточки встреч по узлам; заполняются при первом прибытии/показе узла. */
  encounters: Record<string, EncounterState[]>;
}

/** Отложенная предметная награда (полная сумка): выдаётся при появлении места. */
export interface PendingReward {
  itemId: string;
  /** Источник для сообщения/отладки: encounter, boss, quest и т.п. */
  source: string;
  /** Зарезервированный UID будущего экземпляра: после выдачи не меняется и не дублируется. */
  uid: string;
}

/** #21: незавершённый перенос v3→v4, если герой застигнут в старом бою или походе. */
export interface WorldMigrationState {
  sourceVersion: 3;
  /** Куда переселить после выхода из старого похода/завершения старого боя. */
  pendingRelocation?: {
    locationId: string;
    permits: WorldPermit[];
    /** Старая локация на момент переноса: помогает отличить выход из похода от возрождения. */
    legacyLocationId: string;
  };
  migratedAt: number;
}

/** Фоновые изображения сцены для двух ориентаций: браузер (горизонтально) и мобильные (вертикально). */
export interface SceneBackgrounds {
  landscape: string;
  portrait: string;
}

export const ZONE_NAMES: Record<AttackZone, string> = {
  1: 'Голова',
  2: 'Грудь',
  3: 'Живот',
  4: 'Ноги',
};

export const ALL_ZONES: AttackZone[] = [1, 2, 3, 4];

export const SLOT_NAMES: Record<EquipSlot, string> = {
  weapon: 'Оружие',
  shield: 'Щит',
  head: 'Голова',
  chest: 'Грудь',
  waist: 'Живот',
  legs: 'Ноги',
};

export interface CharacterStats {
  strength: number;
  dexterity: number;
  intuition: number;
  intelligence: number;
}

export type ArmorByZone = Record<AttackZone, number>;

export interface DerivedStats {
  maxHp: number;
  maxSpirit: number;
  minDamage: number;
  maxDamage: number;
  armor: ArmorByZone;
  critChance: number;
  dodgeChance: number;
  parryChance: number;
  weaponMastery: number;
  /** Множитель урона от фракции (допущение). */
  damageMultiplier: number;
}

export type ItemKind = 'weapon' | 'armor' | 'shield' | 'consumable' | 'quest';
export type EquipSlot = 'weapon' | 'shield' | 'head' | 'chest' | 'waist' | 'legs';

export interface ItemRequirements {
  level?: number;
  stats?: Partial<CharacterStats>;
}

export interface ItemBonus {
  strength?: number;
  dexterity?: number;
  intuition?: number;
  intelligence?: number;
  maxHp?: number;
  maxSpirit?: number;
  critChance?: number;
  dodgeChance?: number;
  parryChance?: number;
}

export interface ItemDef {
  id: string;
  name: string;
  /** Путь к иконке предмета (PNG с прозрачностью). Нет — используется эмодзи-заглушка. */
  icon?: string;
  kind: ItemKind;
  slot?: EquipSlot;
  /** Класс оружия: pistol, revolver, shotgun, rifle, assault, machinegun, sniper, crossbow, flamethrower, railgun... */
  weaponClass?: string;
  damageMin?: number;
  damageMax?: number;
  armor?: Partial<ArmorByZone>;
  bonuses?: ItemBonus;
  price: number;
  sellPrice: number;
  durability: number;
  maxDurability: number;
  quality: number;
  requirements?: ItemRequirements;
  description: string;
  /** Для расходников: эффект. */
  use?: { hp?: number; spirit?: number };
  /** id улучшенного варианта (цепочка улучшения). */
  upgradesTo?: string;
  /** Стоимость улучшения до upgradesTo (крышки, допущение). */
  upgradeCost?: number;
}

export interface InventoryItem extends ItemDef {
  uid: string;
}

export type EquipmentState = Partial<Record<EquipSlot, InventoryItem>>;

export interface ActiveEffect {
  id: string;
  name: string;
  turnsLeft: number;
  value: number;
  kind: 'dot' | 'buff' | 'debuff' | 'hot';
}

export interface AbilityDef {
  id: string;
  name: string;
  description: string;
  spiritCost: number;
  kind: 'damage' | 'heal' | 'bleed' | 'guard' | 'weaken' | 'stun' | 'focus';
  value: number;
  turns?: number;
}

export interface ComboStep {
  /**
   * @deprecated С 02.01.2027 движок не использует зону шага: все шаги связки бьют в одну
   * выбранную игроком зону (PlayerAction.attackZones[0]). Поле оставлено для совместимости
   * со старыми данными и сохранениями; в описаниях связок зоны по шагам не указываются.
   */
  attackZone: AttackZone;
  multiplier: number;
  needDamage?: boolean;
  effectId?: string;
  effectTurns?: number;
  effectValue?: number;
}

export interface ComboDef {
  id: string;
  name: string;
  description: string;
  spiritCost: number;
  steps: ComboStep[];
}

export interface BossPhaseDef {
  /** Допущение: фаза 2 включается, когда HP противника ≤ phaseAt × maxHp. */
  phaseAt: number;
  phase2: {
    damageBonus: number;
    armorBonus: number;
    message: string;
  };
}

export interface EnemyDef {
  id: string;
  name: string;
  /** Путь к спрайту противника (PNG с прозрачностью). Нет — используется эмодзи-заглушка. */
  icon?: string;
  /** #21: эмодзи-заглушка для видов без спрайта. */
  emoji?: string;
  /** #21: опорный уровень R для масштабирования обычных видов (старые виды — их прежний level). */
  baseLevel?: number;
  description: string;
  level: number;
  maxHp: number;
  maxSpirit: number;
  stats: CharacterStats;
  minDamage: number;
  maxDamage: number;
  armor: ArmorByZone;
  critChance: number;
  dodgeChance: number;
  parryChance: number;
  weaponMastery: number;
  behavior: EnemyBehavior;
  abilities: string[];
  rewards: { exp: number; gold: number; itemId?: string };
  /** Признак босса с второй фазой (допущение по параметрам). */
  boss?: BossPhaseDef;
}

export interface LocationDef {
  id: string;
  name: string;
  description: string;
  /** CSS-фон локации (собственный градиент). */
  background: string;
  /** Фоновые изображения локации (landscape/portrait); при наличии заменяют градиент сцены. */
  backgrounds?: SceneBackgrounds;
  enemies: string[];
  neighbors: { id: string; seconds: number; requires?: TravelRequirement }[];
  buildingIds: string[];
  /** NPC, доступные в локации. */
  npcs: string[];
  /** Рекомендуемый диапазон уровней локации. */
  levelRange: LevelRange;
  /** Город, к которому приписана городская локация (у трактов не задан). */
  cityId?: string;
  /** Подземелья, вход в которые есть в этой локации. */
  dungeonIds?: string[];
  /** Координата узла на карте мира: проценты от контейнера. */
  mapX: number;
  mapY: number;
  /** Тип узла карты. */
  nodeKind: 'city' | 'wild' | 'inner';
  /** Регион мира #21 ('ostrog' | 'salt' | 'kuznya'); у старой карты не задан. */
  region?: string;
}

export interface CityDef {
  id: string;
  name: string;
  description: string;
  /** CSS-фон экрана города. */
  background: string;
  /** Фоновые изображения города (landscape/portrait). */
  backgrounds?: SceneBackgrounds;
  levelRange: LevelRange;
  /** Главная локация города (хаб с NPC/скупщиком). */
  hubLocationId: string;
  /** Все локации, относящиеся к городу. */
  locationIds: string[];
  /** Подземелья города. */
  dungeonIds: string[];
  /** Координаты города на карте мира (равносторонний треугольник), проценты. */
  mapX: number;
  mapY: number;
  /** Регион мира #21. */
  region?: string;
}

export interface DungeonDef {
  id: string;
  name: string;
  description: string;
  /** Фоновые изображения подземелья (landscape/portrait). */
  backgrounds?: SceneBackgrounds;
  /** Город-владелец подземелья. */
  cityId: string;
  /** Локация, в которой расположен вход. */
  locationId: string;
  levelRange: LevelRange;
  floors: number;
  roomsPerFloor: number;
  bossId: string;
  /** Противники боевых комнат (по этажам берётся по кругу из пула). */
  enemyPool: string[];
  /** Координаты входа на экране города, проценты. */
  mapX: number;
  mapY: number;
  /** #21: базовые уровни обычных комнат по этажам (1/2/3). */
  floorBaseLevels?: [number, number, number];
  /** #21: разброс уровня встречи вокруг базы (по умолчанию 2). */
  levelSpread?: number;
}

export interface TravelState {
  fromId: string;
  toId: string;
  startedAt: number;
  endsAt: number;
}

/** Роль NPC. `representative` — представитель фракции: оформляет присягу, выход и повторный вход (#12). */
export type NpcRole = 'trader' | 'quest' | 'healer' | 'representative';

export type QuestType = 'kill' | 'fetch' | 'visit';

export interface QuestRewards {
  exp: number;
  gold: number;
  itemId?: string;
}

/** Альтернативная награда-предмет: доступна, если основной предмет награды у героя уже есть. */
export interface QuestRewardAlternative {
  itemId: string;
  count?: number;
  /** Короткая подпись выбора (например, «в пустой слот»). */
  hint?: string;
}

export interface QuestDef {
  id: string;
  npcId: string;
  type: QuestType;
  title: string;
  description: string;
  /** Цель: id противника, предмета или NPC в зависимости от типа. */
  target: string;
  count: number;
  dialogue: string[];
  rewards: QuestRewards;
  /** Выбор награды вместо основного предмета, если он уже есть у героя (URBA-05). */
  rewardAlternatives?: QuestRewardAlternative[];
}

export interface QuestState {
  id: string;
  status: 'active' | 'completed' | 'rewarded';
  progress: number;
  /** #21: найденные уникальные объекты задания (для заданий-осмотров). */
  marks?: string[];
}

export interface DungeonState {
  /** id подземелья (dungeon_bunker / dungeon_salt_mines / dungeon_factory / dungeon_abyss). */
  dungeonId: string;
  seed: number;
  floor: number;
  roomIndex: number;
  /** Ключи пройденных комнат вида 'f<floor>r<roomIndex>'. */
  resolved: string[];
  /** #21: версия правил похода (старый поход после переноса — v3, новый — v4). */
  rules?: 'v3' | 'v4';
}

export type DungeonRoomKind = 'combat' | 'chest' | 'hazard' | 'rest' | 'boss';

export interface DungeonRoomDef {
  kind: DungeonRoomKind;
  enemyId?: string;
  /** #21: фактический уровень противника комнаты, фиксируется при создании похода. */
  enemyLevel?: number;
}

export interface CharacterState {
  name: string;
  /** v2: старый ID; v3: новый FactionId или null (нейтрал до присяги). */
  faction: FactionRef;
  /** v3: герой хотя бы раз приносил присягу. Нужен для платы за повторный вход. */
  hasSworn?: boolean;
  avatarIndex: number;
  level: number;
  exp: number;
  stats: CharacterStats;
  freePoints: number;
  hp: number;
  spirit: number;
  /** Временная метка последнего пересчёта естественного восстановления HP. */
  hpUpdatedAt: number;
}

export interface GameState {
  version: number;
  savedAt: number;
  character: CharacterState;
  inventory: InventoryItem[];
  equipment: EquipmentState;
  locationId: string;
  /** Активный переход между локациями. */
  travel: TravelState | null;
  /** Внутреннее имя ресурса осталось gold; в интерфейсе отображается как «Крышки». */
  gold: number;
  quests: QuestState[];
  dungeon: DungeonState | null;
  /** Незавершённый бой: сохраняется после каждого хода, чтобы перезагрузка возвращала к следующему решению. */
  battle?: BattleState | null;
  /** Источник текущего боя: локация или подземелье. */
  battleSource?: 'location' | 'dungeon';
  /** #21: мир трёх карт и его сохраняемое состояние (у v2/v3 отсутствует). */
  world?: WorldState;
  /** #21: предметы, которые ждут места в сумке. */
  pendingRewards?: PendingReward[];
  /** #21: отметка переноса и отложенное переселение из старого похода/боя. */
  migration?: WorldMigrationState;
  settings: {
    sound: boolean;
    /** Первый бой завершён — обучающая подсказка про блок/пробитие больше не нужна. */
    battleTutorialDone?: boolean;
  };
}

// ---------- Бой ----------

export interface Combatant {
  name: string;
  level: number;
  hp: number;
  maxHp: number;
  spirit: number;
  maxSpirit: number;
  minDamage: number;
  maxDamage: number;
  armor: ArmorByZone;
  critChance: number;
  dodgeChance: number;
  parryChance: number;
  weaponMastery: number;
  damageMultiplier: number;
  effects: ActiveEffect[];
  /** Доступные способности (для противника — список из EnemyDef.abilities). */
  abilities: string[];
}

export type LogTone = 'normal' | 'damage' | 'heal' | 'crit' | 'effect' | 'system';

export interface LogEntry {
  id: number;
  turn: number;
  text: string;
  tone: LogTone;
}

export interface TurnHistory {
  playerAttackZones: AttackZone[];
  playerDefenseZones: AttackZone[];
  enemyAttackZones: AttackZone[];
  enemyDefenseZones: AttackZone[];
}

export interface BattleRewards {
  exp: number;
  gold: number;
  itemId?: string;
}

export interface BattleState {
  player: Combatant;
  enemy: Combatant;
  enemyId: string;
  /** v3: доступные герою связки на этот бой. Нет поля — формат v2 (доступны все связки). */
  playerCombos?: string[];
  behavior: EnemyBehavior;
  turn: number;
  status: 'ongoing' | 'victory' | 'defeat' | 'draw';
  /** Текущая фаза босса (1 — обычная, 2 — усиленная). */
  bossPhase: 1 | 2;
  /** #21: параметры второй фазы для боя (в т.ч. для масштабированных/новых боссов). */
  boss?: BossPhaseDef;
  /** #21: ID карточки встречи, если бой начат из мира (для замены после исхода). */
  encounterId?: string;
  /** #21: версия правил, по которой идёт бой (старый бой после переноса — v3). */
  rules?: 'v3' | 'v4';
  /**
   * #21: выбранные игроком зоны атаки/защиты в текущем бою. Сохраняются, чтобы F5
   * возвращал к тому же выбору, а не сбрасывал его на значения по умолчанию.
   * Отсутствуют у старых боёв и у нового боя до первого выбора зон.
   */
  selectedZones?: {
    attackZones: AttackZone[];
    defenseZones: AttackZone[];
    /**
     * task-30: true — зоны подобраны автоматически («умные» рекомендации), а не игроком.
     * При загрузке такие зоны пересчитываются; ручной выбор (false/не задано) сохраняется.
     */
    auto?: boolean;
  };
  log: LogEntry[];
  history: TurnHistory[];
  rewards: BattleRewards;
}

export interface PlayerAction {
  attackZones: AttackZone[];
  defenseZones: AttackZone[];
  abilityId?: string;
  comboId?: string;
  /** #21: выбранные в UI зоны на момент хода (сохраняются в бой для F5). */
  selectedZones?: {
    attackZones: AttackZone[];
    defenseZones: AttackZone[];
    /** task-30: см. BattleState.selectedZones — признак автоматического выбора зон. */
    auto?: boolean;
  };
}

export interface AiAction {
  attackZones: AttackZone[];
  defenseZones: AttackZone[];
  abilityId?: string;
}

export interface Rng {
  next(): number;
  int(min: number, max: number): number;
  chance(p: number): boolean;
}

// ---------- Псевдонимы предметной области (имена из ТЗ) ----------

/** Сохранённое состояние игры (SaveSchema). */
export type SaveSchema = GameState;
/** Персонаж игрока. */
export type Player = CharacterState;
export type Character = CharacterState;
export type Item = ItemDef;
export type Ability = AbilityDef;
export type Enemy = EnemyDef;
export type Location = LocationDef;
export type City = CityDef;
