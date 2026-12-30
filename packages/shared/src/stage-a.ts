// Этап A (#12). Отдельное пространство ID до переключения формата героя.
// Старые ID (ark, ash, rusted, anarchy, circuit) остаются в balance.ts для чтения v2-сохранений.
import { FACTIONS, type FactionConfig } from './balance';
import type { CharacterStats, Faction, FactionRef } from './types';

export type FactionId = 'ustav' | 'pepel' | 'anarhiya' | 'kontur' | 'oskolki';

export interface FactionBonus {
  str?: number;
  dex?: number;
  int?: number;
  luck?: number;
  hp?: number;
  spirit?: number;
  damageMul?: number;
  critChance?: number;
}

export interface FactionRepNPC {
  factionId: FactionId;
  locationId: string;
  npcId: string;
}

export interface AbilityUnlock {
  level: number;
  abilityId: string;
}

export interface FactionSpell {
  id: string;
  factionId: FactionId;
  name: string;
  description: string;
}

/** TBD: прогрессия способностей после 10-го уровня. Пока таблица пуста — навыков нет. */
export const ABILITY_UNLOCKS: readonly AbilityUnlock[] = [];
export const OATH_RULES = { minLevel: 11, exitCost: 500, reentryCost: 500 } as const;

/** Пять представителей. Один NPC на фракцию выполняет и вход, и выход. */
export const FACTION_REPS: readonly FactionRepNPC[] = [
  { factionId: 'ustav', locationId: 'loc_shelter12', npcId: 'npc_rep_ustav' },
  { factionId: 'pepel', locationId: 'loc_salt', npcId: 'npc_rep_pepel' },
  { factionId: 'anarhiya', locationId: 'loc_salt_tract', npcId: 'npc_rep_anarhiya' },
  { factionId: 'kontur', locationId: 'loc_kuznya', npcId: 'npc_rep_kontur' },
  { factionId: 'oskolki', locationId: 'loc_old_city_ruins', npcId: 'npc_rep_oskolki' },
];

export interface StageAFactionDef {
  id: FactionId;
  name: string;
  title: string;
  description: string;
  ideology: string;
  baseLocationId: string;
  bonus: FactionBonus;
  colors: { accent: string; glow: string; bg: string };
}

export const FACTION_IDS: readonly FactionId[] = ['ustav', 'pepel', 'anarhiya', 'kontur', 'oskolki'];

/** Новый справочник фракций. Бонусы применяются только после вступления (#12). */
export const STAGE_A_FACTIONS: Record<FactionId, StageAFactionDef> = {
  ustav: {
    id: 'ustav',
    name: 'Устав',
    title: 'Устав',
    description: 'Правопорядок. Закон превыше всего: порядок и есть выживание. +1 сила, +10 здоровья.',
    ideology: 'Закон превыше всего. Порядок — это выживание.',
    baseLocationId: 'loc_shelter12',
    bonus: { str: 1, hp: 10 },
    colors: { accent: '#7fd3c8', glow: '#d6fff8', bg: 'rgba(30, 90, 88, 0.4)' },
  },
  pepel: {
    id: 'pepel',
    name: 'Пепел',
    title: 'Пепел',
    description: 'Оргпреступность. Мир — рынок, всё продаётся. +1 ловкость, +15 п. п. критического шанса.',
    ideology: 'Мир — рынок, всё продаётся.',
    baseLocationId: 'loc_salt',
    bonus: { dex: 1, critChance: 0.15 },
    colors: { accent: '#e08a4f', glow: '#ffd2a8', bg: 'rgba(110, 55, 25, 0.42)' },
  },
  anarhiya: {
    id: 'anarhiya',
    name: 'Анархия',
    title: 'Анархия',
    description: 'Анархисты. Никакой власти: свобода слова и ствола. +1 сила, +1 ловкость.',
    ideology: 'Никакой власти. Свобода слова и ствола.',
    baseLocationId: 'loc_salt_tract',
    bonus: { str: 1, dex: 1 },
    colors: { accent: '#e05555', glow: '#ffb0a0', bg: 'rgba(110, 40, 30, 0.4)' },
  },
  kontur: {
    id: 'kontur',
    name: 'Контур',
    title: 'Контур',
    description: 'Промышленники. Эволюция через машину. +1 интеллект, +2 заряда.',
    ideology: 'Эволюция через машину.',
    baseLocationId: 'loc_kuznya',
    bonus: { int: 1, spirit: 2 },
    colors: { accent: '#9f8cff', glow: '#ddd4ff', bg: 'rgba(60, 45, 120, 0.42)' },
  },
  oskolki: {
    id: 'oskolki',
    name: 'Осколки',
    title: 'Осколки',
    description: 'Приспособленцы и разрушители старого. Старый мир сгорел — нечего восстанавливать. +1 интеллект, ×1.1 урона.',
    ideology: 'Старый мир сгорел — нечего восстанавливать.',
    baseLocationId: 'loc_old_city_ruins',
    bonus: { int: 1, damageMul: 1.1 },
    colors: { accent: '#d0a04a', glow: '#ffe6a8', bg: 'rgba(100, 70, 20, 0.4)' },
  },
};

export const NEUTRAL_FACTION = {
  id: null,
  name: 'Нейтрал',
  title: 'Нейтрал',
  description: 'Пока без фракции. Присяга откроется на 11-м уровне у представителя выбранной стороны.',
  ideology: '',
  baseLocationId: '',
  bonus: {},
  colors: { accent: '#b9a77f', glow: '#f3e8cc', bg: 'rgba(72, 62, 42, 0.38)' },
} as const;

/** Матрица отношений из лора автора (раздел «Конфликт»). */
export type FactionRelation = 'война' | 'перемирие' | 'нейтралитет' | 'холодная' | '—';

export const FACTION_RELATIONS: Record<FactionId, Record<FactionId, FactionRelation>> = {
  ustav: { ustav: '—', pepel: 'война', anarhiya: 'война', kontur: 'холодная', oskolki: 'война' },
  pepel: { ustav: 'война', pepel: '—', anarhiya: 'перемирие', kontur: 'холодная', oskolki: 'война' },
  anarhiya: { ustav: 'война', pepel: 'перемирие', anarhiya: '—', kontur: 'нейтралитет', oskolki: 'перемирие' },
  kontur: { ustav: 'холодная', pepel: 'холодная', anarhiya: 'нейтралитет', kontur: '—', oskolki: 'война' },
  oskolki: { ustav: 'война', pepel: 'война', anarhiya: 'перемирие', kontur: 'война', oskolki: '—' },
};

const LEGACY_FACTION_IDS: readonly Faction[] = ['ark', 'ash', 'rusted', 'anarchy', 'circuit'];

const LEGACY_GENITIVE: Record<Faction, string> = {
  ark: 'Ковчега',
  ash: 'Пепла',
  rusted: 'Ржавых',
  anarchy: 'Анархии',
  circuit: 'Контура',
};

const STAGE_A_GENITIVE: Record<FactionId, string> = {
  ustav: 'Устава',
  pepel: 'Пепла',
  anarhiya: 'Анархии',
  kontur: 'Контура',
  oskolki: 'Осколков',
};

export function isStageAFaction(value: unknown): value is FactionId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(STAGE_A_FACTIONS, value);
}

export function isLegacyFaction(value: unknown): value is Faction {
  return typeof value === 'string' && (LEGACY_FACTION_IDS as readonly string[]).includes(value);
}

/** Родительный падеж названия фракции для подписей интерфейса. */
export function factionGenitive(faction: FactionRef | undefined): string {
  if (isStageAFaction(faction)) return STAGE_A_GENITIVE[faction];
  if (isLegacyFaction(faction)) return LEGACY_GENITIVE[faction];
  return 'нейтрала';
}

/**
 * Единое отображение фракции для интерфейса: старые ID (v2), новые ID (v3) и нейтрал.
 * Не использовать для расчёта боя — там действует recalcDerived.
 */
export function factionConfig(faction: FactionRef | undefined): FactionConfig {
  if (isStageAFaction(faction)) {
    const def = STAGE_A_FACTIONS[faction];
    const b = def.bonus;
    return {
      name: def.name,
      title: def.title,
      description: def.description,
      statBonus: {
        ...(b.str ? { strength: b.str } : {}),
        ...(b.dex ? { dexterity: b.dex } : {}),
        ...(b.int ? { intelligence: b.int } : {}),
      },
      hpBonus: b.hp ?? 0,
      spiritBonus: b.spirit ?? 0,
      damageMultiplier: b.damageMul ?? 1,
      critBonus: b.critChance ?? 0,
      colors: def.colors,
    };
  }
  if (isLegacyFaction(faction)) return FACTIONS[faction];
  return {
    name: NEUTRAL_FACTION.name,
    title: NEUTRAL_FACTION.title,
    description: NEUTRAL_FACTION.description,
    statBonus: {},
    hpBonus: 0,
    spiritBonus: 0,
    damageMultiplier: 1,
    critBonus: 0,
    colors: NEUTRAL_FACTION.colors,
  };
}

/**
 * Прибавка к характеристикам от новой фракции (только для v3-героев).
 * У старых ID бонус уже зашит в character.stats, поэтому здесь нули — иначе он удвоится.
 */
export function stageAStatBonus(faction: FactionRef | undefined): CharacterStats {
  if (!isStageAFaction(faction)) {
    return { strength: 0, dexterity: 0, intuition: 0, intelligence: 0 };
  }
  const b = STAGE_A_FACTIONS[faction].bonus;
  return {
    strength: b.str ?? 0,
    dexterity: b.dex ?? 0,
    intuition: 0,
    intelligence: b.int ?? 0,
  };
}
