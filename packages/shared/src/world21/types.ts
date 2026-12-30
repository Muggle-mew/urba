// #21 «Мир трёх карт»: типы проектных данных. Старые data/* остаются для v2/v3 и отката.
import type {
  EnemyDef,
  ItemDef,
  LevelRange,
  NpcRole,
  QuestRewardAlternative,
  QuestRewards,
  WorldPermit,
} from '../types';

export type WorldRegionId = 'ostrog' | 'salt' | 'kuznya';

export interface WorldRegionDef {
  id: WorldRegionId;
  name: string;
  title: string;
  levelRange: LevelRange;
  description: string;
  cityId: string;
  /** Узлы региона в порядке маршрута (кроме города-хаба). */
  locationIds: string[];
}

/** Строка таблицы встреч узла. */
export interface WorldEncounterRow {
  species: string;
  /** База N: уровень выбирается как N±2 (или fixedLevel для городов/обучения). */
  baseLevel: number;
  /** Фиксированный уровень (рейдер у Убежища). */
  fixedLevel?: number;
  /** Для Свалки: пока герой 1-го уровня, крыса гарантированно 1-го уровня. */
  levelOneWhileHeroFirst?: boolean;
}

export interface WorldEncounterTable {
  nodeId: string;
  rows: WorldEncounterRow[];
}

export interface WorldQuestObject {
  id: string;
  locationId: string;
  label: string;
}

export type WorldQuestType = 'kill' | 'fetch' | 'visit' | 'inspect' | 'post';

/** Описание задания для мира #21. Старые qst_raiders/qst_serum/qst_visit_medic сохраняют ID. */
export interface WorldQuestDef {
  id: string;
  /** Код для обсуждения: О1…О6, С1…С6, К1…К5. */
  code: string;
  npcId: string;
  type: WorldQuestType;
  minLevel: number;
  title: string;
  description: string;
  /** kill — вид противника; fetch — предмет; visit — NPC; для inspect/post не используется. */
  target?: string;
  count: number;
  /** kill: считать только победы в этой локации. */
  locationId?: string;
  /** inspect: уникальные объекты, каждый отмечается один раз. */
  objects?: WorldQuestObject[];
  /** post (О6/С6): где и каким действием сдаётся задание. */
  actionLocationId?: string;
  actionLabel?: string;
  /** post: какие узлы должны быть посещены с момента прибытия. */
  requiresVisited?: string[];
  /** post: постоянный допуск, который выдаётся при сдаче. */
  grantsPermit?: WorldPermit;
  dialogue: string[];
  rewards: QuestRewards;
  rewardAlternatives?: QuestRewardAlternative[];
}

/** NPC мира #21: одна карточка может выполнять несколько ролей. */
export interface WorldNpcDef {
  id: string;
  name: string;
  icon?: string;
  emoji?: string;
  locationId: string;
  /** Основная роль (для обратной совместимости с общими помощниками). */
  role: NpcRole;
  roles: NpcRole[];
  greeting: string;
  /** Статический ассортимент старой лавки (если есть). */
  items: string[];
  farewell?: string;
  /** #21: фракция представителя. */
  factionId?: string;
  /** #21: подпись роли для интерфейса (например, «Караванщица»). */
  title?: string;
}

export interface WorldItemSeries {
  id: string;
  title: string;
  minLevel: number;
  maxLevel: number;
  /** Слоты в порядке: оружие, щит, голова, грудь, живот, ноги. */
  itemIds: [string, string, string, string, string, string];
  /** Кто продаёт серию (ID NPC). */
  sellers: string[];
  /** Суммарная цена каталога для проверки. */
  priceSum: number;
}

export type WorldShopBase = {
  /** Базовые старые товары, которые лавка держит всегда. */
  baseItems: string[];
  /** Серии, которые продаёт лавка (доступны с уровня начала серии). */
  series: string[];
};

export interface WorldShopDef extends WorldShopBase {
  npcId: string;
}

export type WorldEnemyDef = EnemyDef;
export type WorldItemDef = ItemDef;
