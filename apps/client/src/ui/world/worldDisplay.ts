// #21: небольшие подписи и заглушки для нового мира. Иконок у новых вещей/видов пока нет —
// показываем текст («Щит „Рассол“ · щит · ур. 10»), а не одинаковые эмодзи.
import {
  SLOT_NAMES,
  WORLD21_LOCATION_BY_ID,
  WORLD21_NPCS,
  WORLD21_NPC_BY_ID,
  WORLD21_QUEST_BY_ID,
} from '@urba/shared';
import type { EnemyDef, GameState, ItemDef, TravelRequirement, WorldNpcDef, WorldPermit } from '@urba/shared';
import { worldGetQuestState } from '@urba/engine';

export const NODE_EMOJI: Record<string, string> = {
  loc_shelter12: '🏠',
  loc_dump: '🗑',
  loc_old_city_ruins: '🏚',
  loc_dead_forest: '🌲',
  loc_salt_tract: '🛤',
  loc_salt: '⚓',
  loc_chem_floodplain: '🧪',
  loc_glass_waste: '🧊',
  loc_slag_hills: '⛰',
  loc_kuznya: '🏭',
  loc_rust_field: '⚙',
  loc_pit: '🕳',
};

export const PERMIT_LABELS: Record<WorldPermit, string> = {
  salt: 'допуск Соли',
  kuznya: 'допуск Кузни',
};

export function permitText(permits: readonly WorldPermit[]): string {
  if (permits.length === 0) return 'без допусков';
  return permits.map((p) => PERMIT_LABELS[p] ?? p).join(' + ');
}

/** Русское склонение по числу: 1 крышка, 2 крышки, 5 крышек (11–14 — всегда третий вариант). */
export function pluralRu(count: number, forms: readonly [string, string, string]): string {
  const n = Math.abs(Math.trunc(count));
  const lastTwo = n % 100;
  const last = n % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return forms[2];
  if (last === 1) return forms[0];
  if (last >= 2 && last <= 4) return forms[1];
  return forms[2];
}

/** «24 крышки», «1 крышка», «5 крышек» — для наград, цен и контейнеров. */
export function goldText(count: number): string {
  return `${count} ${pluralRu(count, ['крышка', 'крышки', 'крышек'])}`;
}

/** «1 активное», «2 активных», «5 активных» — счётчик активных поручений. */
export function activeQuestsText(count: number): string {
  return `${count} ${pluralRu(count, ['активное', 'активных', 'активных'])}`;
}

/** Падежные формы имён NPC для фраз «Вернитесь к …» и «возьмите у …». */
const NPC_CASES: Record<string, { dative: string; genitive: string }> = {
  npc_overseer: { dative: 'Смотрителю Мирону', genitive: 'Смотрителя Мирона' },
  npc_scavenger: { dative: 'Скупщику Грэму', genitive: 'Скупщика Грэма' },
  npc_medic: { dative: 'Медику Веде', genitive: 'Медика Веды' },
  npc_rep_ustav: { dative: 'Капитану Грани', genitive: 'Капитана Грани' },
  npc_rep_pepel: { dative: 'Маклеру Саже', genitive: 'Маклера Сажи' },
  npc_rep_anarhiya: { dative: 'Вольной Искре', genitive: 'Вольной Искры' },
  npc_rep_kontur: { dative: 'Мастеру Реле', genitive: 'Мастера Реле' },
  npc_rep_oskolki: { dative: 'Собирателю Кремню', genitive: 'Собирателя Кремня' },
  npc_rada: { dative: 'Караванщице Раде', genitive: 'Караванщицы Рады' },
  npc_levko: { dative: 'Торговцу Левко', genitive: 'Торговца Левко' },
  npc_nira: { dative: 'Химику Нире', genitive: 'Химика Ниры' },
  npc_klim: { dative: 'Мастеру Климу', genitive: 'Мастера Клима' },
  npc_iva: { dative: 'Торговке Иве', genitive: 'Торговки Ивы' },
};

const NPC_ID_BY_NAME: Record<string, string> = Object.fromEntries(WORLD21_NPCS.map((npc) => [npc.name, npc.id]));

function npcCases(npcId: string | undefined, name?: string): { dative: string; genitive: string } | undefined {
  const knownId = npcId && NPC_CASES[npcId] ? npcId : name ? NPC_ID_BY_NAME[name] : undefined;
  return knownId ? NPC_CASES[knownId] : undefined;
}

/**
 * Дательный падеж для «Вернитесь к …»: Смотрителю Мирону, Скупщику Грэму, Раде…
 * Неизвестного NPC не склоняем наугад: «NPC „Имя“», а без имени — «выдавшему NPC».
 */
export function npcDativeName(npcId: string | undefined, name?: string): string {
  const forms = npcCases(npcId, name);
  if (forms) return forms.dative;
  return name ? `NPC «${name}»` : 'выдавшему NPC';
}

/** Родительный падеж для «возьмите у …»; неизвестный NPC — «NPC „Имя“». */
function npcGenitiveName(npcId: string | undefined, name?: string): string {
  const forms = npcCases(npcId, name);
  if (forms) return forms.genitive;
  return name ? `NPC «${name}»` : 'выдавшего NPC';
}

/**
 * Допуск → задание, которое его выдаёт. О6 «Водяная печать» (Мирон, Убежище 12, пост в Мёртвом лесу)
 * открывает Соль; С6 «Груз для литейной» (Рада, Соль, пост в Стеклянной пустоши) открывает Кузню.
 */
const PERMIT_QUEST_IDS: Record<WorldPermit, string> = {
  salt: 'qst_water_seal',
  kuznya: 'qst_cargo',
};

function levelRequirementHint(level: number, minLevel: number): string {
  return `Для перехода нужен ${minLevel}-й уровень, а у героя сейчас ${level}-й.`;
}

function permitRequirementHint(state: GameState, permit: WorldPermit): string {
  const permitLabel = PERMIT_LABELS[permit];
  const questId = PERMIT_QUEST_IDS[permit];
  const def = WORLD21_QUEST_BY_ID[questId];
  const giver = def ? WORLD21_NPC_BY_ID[def.npcId] : undefined;
  const giverLocation = giver ? WORLD21_LOCATION_BY_ID[giver.locationId] : undefined;
  const actionLocationId = def?.actionLocationId;
  const actionLocation = actionLocationId ? WORLD21_LOCATION_BY_ID[actionLocationId] : undefined;
  if (!def || !giver || !giverLocation || !actionLocation) return `Для перехода нужен ${permitLabel}.`;
  const questName = `${def.code} «${def.title}»`;
  const action = def.actionLabel ? `«${def.actionLabel}»` : 'действие на посту';
  const questState = worldGetQuestState(state, questId);
  if (!questState) {
    return `Нужен ${permitLabel}: возьмите задание ${questName} у ${npcGenitiveName(giver.id, giver.name)} в локации «${giverLocation.name}», затем выполните пост ${action} в локации «${actionLocation.name}».`;
  }
  if (questState.status === 'rewarded' || questState.status === 'completed') {
    // В штатном состоянии после поста допуск уже выдан; сюда попадаем только при рассогласованных данных.
    return `Нужен ${permitLabel}: задание ${questName} уже выполнено.`;
  }
  const visited = new Set(state.world?.visited ?? []);
  const missing = (def.requiresVisited ?? [])
    .filter((id) => !visited.has(id))
    .map((id) => WORLD21_LOCATION_BY_ID[id]?.name ?? id);
  const missingText = missing.length > 0 ? ` Сначала посетите: ${missing.join(', ')}.` : '';
  return `Задание ${questName} в работе: выполните пост ${action} в локации «${actionLocation.name}» (задание выдал ${giver.name} в локации «${giverLocation.name}»).${missingText}`;
}

/**
 * Одна понятная подсказка по закрытой границе вместо повторов «нужен допуск».
 * - не хватает только уровня — только про уровень;
 * - не хватает допуска — конкретное задание, NPC, место и действие (до принятия / в работе);
 * - после выполнения допуск уже есть, поэтому подсказки нет;
 * - null, если переход разрешён.
 */
export function boundaryRequirementHint(state: GameState, requirement: TravelRequirement | undefined): string | null {
  if (!requirement) return null;
  const missingPermits = (requirement.permits ?? []).filter((permit) => !state.world?.permits.includes(permit));
  const minLevel = requirement.minLevel ?? 0;
  const levelShort = minLevel > 0 && state.character.level < minLevel;
  if (missingPermits.length === 0) {
    return levelShort ? levelRequirementHint(state.character.level, minLevel) : null;
  }
  const parts = missingPermits.map((permit) => permitRequirementHint(state, permit));
  if (levelShort) parts.unshift(levelRequirementHint(state.character.level, minLevel));
  return parts.join(' ');
}

/** Текстовая карточка предмета: имя, слот/тип, требуемый уровень. */
export function itemFallbackText(def: ItemDef): string {
  const slot = def.slot ? SLOT_NAMES[def.slot] : def.kind === 'consumable' ? 'расходник' : def.kind === 'quest' ? 'предмет задания' : 'предмет';
  const req = def.requirements?.level ? ` · ур. ${def.requirements.level}` : '';
  return `${def.name} · ${slot}${req}`;
}

export function npcEmoji(npc: WorldNpcDef): string {
  if (npc.emoji) return npc.emoji;
  if (npc.roles.includes('representative')) return '🤝';
  if (npc.roles.includes('trader')) return '🧔';
  if (npc.roles.includes('healer')) return '🌿';
  return '👤';
}

export function enemyEmoji(enemy: EnemyDef): string {
  if (enemy.emoji) return enemy.emoji;
  if (enemy.behavior === 'aggressive') return '🪓';
  if (enemy.behavior === 'defensive') return '🗿';
  return '🔮';
}

export function npcRoleTitle(_npc: WorldNpcDef, role: string): string {
  switch (role) {
    case 'trader':
      return 'Лавка';
    case 'quest':
      return 'Задания';
    case 'healer':
      return 'Лечение';
    case 'representative':
      return 'Присяга';
    default:
      return role;
  }
}

export function dungeonEmoji(kind: string): string {
  switch (kind) {
    case 'combat':
      return '⚔';
    case 'chest':
      return '🧰';
    case 'hazard':
      return '⚠';
    case 'rest':
      return '🔥';
    case 'boss':
      return '👑';
    default:
      return '❔';
  }
}
