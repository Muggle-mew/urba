// NPC (пост-апокалипсис): скупщик, смотритель, медик.
import type { NpcRole } from '../types';

export interface NpcDef {
  id: string;
  name: string;
  /** Путь к спрайту NPC (PNG с прозрачностью). */
  icon?: string;
  locationId: string;
  role: NpcRole;
  greeting: string;
  /** Ассортимент скупщика (id предметов). */
  items: string[];
  /** Реплики при прощании/услуге. */
  farewell?: string;
}

export const NPCS: NpcDef[] = [
  {
    id: 'npc_scavenger',
    icon: 'assets/sprites/npc_scavenger.png',
    name: 'Скупщик Грэм',
    locationId: 'loc_shelter12',
    role: 'trader',
    greeting:
      'Подходи, путник! Есть и сталь, и стимуляторы, и щит, который выдержит удар рейдера. Плачу крышками и за твои трофеи.',
    items: [
      'w_sawed_shotgun',
      'w_assault_rifle',
      'w_survivor_rifle',
      'w_shadow_sniper',
      'h_army_helmet',
      'h_dust_helmet',
      'b_heavy_belt',
      'l_combat_greaves',
      's_scrap_shield',
      'p_small_stim',
      'p_field_medkit',
      'p_antirad',
    ],
    farewell: 'Заходи ещё — товар не залежится.',
  },
  {
    id: 'npc_overseer',
    icon: 'assets/sprites/npc_overseer.png',
    name: 'Смотритель Мирон',
    locationId: 'loc_shelter12',
    role: 'quest',
    greeting:
      'Слава инженерам, живой путник! Местным без тебя не управиться: рейдеры обнаглели, в пустошах разбросана сыворотка, а до медика я сам дойти не могу. Поможешь?',
    items: [],
    farewell: 'Ступай с миром. Убежище тебя не забудет.',
  },
  {
    id: 'npc_medic',
    icon: 'assets/sprites/npc_medic.png',
    name: 'Медик Веда',
    locationId: 'loc_dead_forest',
    role: 'healer',
    greeting:
      'Раны — дело поправимое, было бы чем платить. За крышки я залечу твои раны полностью. И береги голову, герой.',
    items: [],
    farewell: 'Пусть ни радиация, ни пепел тебя не тронут.',
  },
];

export const NPC_BY_ID: Record<string, NpcDef> = Object.fromEntries(NPCS.map((n) => [n.id, n]));
