// #21: небольшие подписи и заглушки для нового мира. Иконок у новых вещей/видов пока нет —
// показываем текст («Щит „Рассол“ · щит · ур. 10»), а не одинаковые эмодзи.
import { SLOT_NAMES } from '@urba/shared';
import type { EnemyDef, ItemDef, WorldNpcDef, WorldPermit } from '@urba/shared';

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
