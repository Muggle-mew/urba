// NPC (пост-апокалипсис): скупщик, смотритель, медик и пятеро представителей фракций (#12).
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
  // ---------- Представители пяти фракций (#12): вход, выход и повторный вход ----------
  {
    id: 'npc_rep_ustav',
    name: 'Капитан Грань',
    locationId: 'loc_shelter12',
    role: 'representative',
    greeting:
      'Уставу неважно, кем ты был до пустоши. Важно, держишь ли ты слово. Закон — не клетка, а то, что не даёт нам сгинуть. Готов присягнуть порядку?',
    items: [],
    farewell: 'Держи слово — и Устав тебя не забудет.',
  },
  {
    id: 'npc_rep_pepel',
    name: 'Маклер Сажа',
    locationId: 'loc_salt',
    role: 'representative',
    greeting:
      'В этом мире всё продаётся, даже верность. Пепел не сулит чудес — только сделку. Крышки на стол, и посмотрим, чего ты стоишь.',
    items: [],
    farewell: 'Сделка есть сделка. Заходи, когда снова будет чем платить.',
  },
  {
    id: 'npc_rep_anarhiya',
    name: 'Вольная Искра',
    locationId: 'loc_salt_tract',
    role: 'representative',
    greeting:
      'Никаких хозяев и никаких уставов. Анархия — это когда никто не смеет тебе указывать. Если твоя воля совпадает с нашей — присягай свободе.',
    items: [],
    farewell: 'Свободы не дают — её берут. Не забывай об этом.',
  },
  {
    id: 'npc_rep_kontur',
    name: 'Мастер Реле',
    locationId: 'loc_kuznya',
    role: 'representative',
    greeting:
      'Плоть ошибается, машина считает. Контур не просит верить — он предлагает стать точнее. Готов присягнуть железу?',
    items: [],
    farewell: 'Держи контур замкнутым. Машина не любит сбоев.',
  },
  {
    id: 'npc_rep_oskolki',
    name: 'Собиратель Кремень',
    locationId: 'loc_old_city_ruins',
    role: 'representative',
    greeting:
      'Посмотри, что осталось от старого мира: пепел да бетон. Восстанавливать это — пустая трата сил. Осколки собирают то, что ещё можно унести. Присягнёшь — поделимся.',
    items: [],
    farewell: 'Старый мир сгорел. Не тащи его с собой.',
  },
];

export const NPC_BY_ID: Record<string, NpcDef> = Object.fromEntries(NPCS.map((n) => [n.id, n]));
