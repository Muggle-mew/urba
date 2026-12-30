// #21: 13 постоянных NPC (3 старых + 5 представителей #12 + 5 местных).
import type { WorldNpcDef } from './types';

export const WORLD21_NPCS: WorldNpcDef[] = [
  // ---------- Старые NPC ----------
  {
    id: 'npc_scavenger', icon: 'assets/sprites/npc_scavenger.png', name: 'Скупщик Грэм',
    locationId: 'loc_shelter12', role: 'trader', roles: ['trader', 'quest'], title: 'Скупщик',
    greeting:
      'Подходи, путник! Есть сталь, стимуляторы и щит, который выдержит удар рейдера. Есть и дело: в Руинах остались фильтры, за них заплачу.',
    items: [
      'w_sawed_shotgun', 'w_assault_rifle', 'w_survivor_rifle', 'w_shadow_sniper',
      'h_army_helmet', 'h_dust_helmet', 'b_heavy_belt', 'l_combat_greaves', 's_scrap_shield',
      'p_small_stim', 'p_field_medkit', 'p_antirad',
    ],
    farewell: 'Заходи ещё — товар не залежится.',
  },
  {
    id: 'npc_overseer', icon: 'assets/sprites/npc_overseer.png', name: 'Смотритель Мирон',
    locationId: 'loc_shelter12', role: 'quest', roles: ['quest'], title: 'Смотритель',
    greeting:
      'Слава инженерам, живой путник! Местным без тебя не управиться: рейдеры обнаглели, в пустошах разбросана сыворотка, а до Веды не дозваться. Поможешь?',
    items: [], farewell: 'Ступай с миром. Убежище тебя не забудет.',
  },
  {
    id: 'npc_medic', icon: 'assets/sprites/npc_medic.png', name: 'Медик Веда',
    locationId: 'loc_dead_forest', role: 'healer', roles: ['healer'], title: 'Медик',
    greeting:
      'Раны — дело поправимое, было бы чем платить. За крышки я залечу твои раны полностью. И береги голову, герой.',
    items: [], farewell: 'Пусть ни радиация, ни пепел тебя не тронут.',
  },

  // ---------- Представители пяти фракций (#12) ----------
  {
    id: 'npc_rep_ustav', emoji: '🤝', name: 'Капитан Грань', locationId: 'loc_shelter12',
    role: 'representative', roles: ['representative'], factionId: 'ustav', title: 'Представитель Устава',
    greeting:
      'Уставу неважно, кем ты был до пустоши. Важно, держишь ли ты слово. Закон — не клетка, а то, что не даёт нам сгинуть. Готов присягнуть порядку?',
    items: [], farewell: 'Держи слово — и Устав тебя не забудет.',
  },
  {
    id: 'npc_rep_pepel', emoji: '🤝', name: 'Маклер Сажа', locationId: 'loc_salt',
    role: 'representative', roles: ['representative'], factionId: 'pepel', title: 'Представитель Пепла',
    greeting:
      'В этом мире всё продаётся, даже верность. Пепел не сулит чудес — только сделку. Крышки на стол, и посмотрим, чего ты стоишь.',
    items: [], farewell: 'Сделка есть сделка. Заходи, когда снова будет чем платить.',
  },
  {
    id: 'npc_rep_anarhiya', emoji: '🤝', name: 'Вольная Искра', locationId: 'loc_salt_tract',
    role: 'representative', roles: ['representative'], factionId: 'anarhiya', title: 'Представитель Анархии',
    greeting:
      'Никаких хозяев и никаких уставов. Анархия — это когда никто не смеет тебе указывать. Если твоя воля совпадает с нашей — присягай свободе.',
    items: [], farewell: 'Свободы не дают — её берут. Не забывай об этом.',
  },
  {
    id: 'npc_rep_kontur', emoji: '🤝', name: 'Мастер Реле', locationId: 'loc_kuznya',
    role: 'representative', roles: ['representative'], factionId: 'kontur', title: 'Представитель Контура',
    greeting:
      'Плоть ошибается, машина считает. Контур не просит верить — он предлагает стать точнее. Готов присягнуть железу?',
    items: [], farewell: 'Держи контур замкнутым. Машина не любит сбоев.',
  },
  {
    id: 'npc_rep_oskolki', emoji: '🤝', name: 'Собиратель Кремень', locationId: 'loc_old_city_ruins',
    role: 'representative', roles: ['representative'], factionId: 'oskolki', title: 'Представитель Осколков',
    greeting:
      'Посмотри, что осталось от старого мира: пепел да бетон. Восстанавливать это — пустая трата сил. Осколки собирают то, что ещё можно унести. Присягнёшь — поделимся.',
    items: [], farewell: 'Старый мир сгорел. Не тащи его с собой.',
  },

  // ---------- Пять местных NPC ----------
  {
    id: 'npc_rada', emoji: '🧭', name: 'Караванщица Рада', locationId: 'loc_salt',
    role: 'quest', roles: ['quest'], title: 'Караванщица',
    greeting:
      'Я вожу грузы через пустошь и знаю цену каждой пломбе. Нужны глаза на тракте, маяк в стекле и человек, который сверит груз для литейной? Тогда поговорим.',
    items: [], farewell: 'Дорога не ждёт. Возвращайся с выполненным поручением.',
  },
  {
    id: 'npc_levko', emoji: '🧔', name: 'Торговец Левко', locationId: 'loc_salt',
    role: 'trader', roles: ['trader', 'quest'], title: 'Торговец',
    greeting:
      'Соль, сталь, слухи — всё продаётся. А ещё мне мешает ложный сигнал: разберись с дронами на тракте, и я отблагодарю.',
    items: [], farewell: 'Заходи, товар не залежится.',
  },
  {
    id: 'npc_nira', emoji: '🧪', name: 'Химик Нира', locationId: 'loc_salt',
    role: 'quest', roles: ['quest'], title: 'Химик',
    greeting:
      'Вода в пойме отравлена, а мне нужны пробы — из трубы и из заводи. И ещё: падальщики мешают водозабору. Поможешь — не забуду.',
    items: [], farewell: 'Береги руки и не пей из поймы.',
  },
  {
    id: 'npc_klim', emoji: '🔧', name: 'Мастер Клим', locationId: 'loc_kuznya',
    role: 'quest', roles: ['quest'], title: 'Мастер',
    greeting:
      'Пропал караван, турели сбились с цепи, а из Котлована лезет какой-то сигнал. Работы много; выбери, с чего начнём.',
    items: [], farewell: 'Машина не любит спешки. Возвращайся.',
  },
  {
    id: 'npc_iva', emoji: '👩‍🔧', name: 'Торговка Ива', locationId: 'loc_kuznya',
    role: 'trader', roles: ['trader', 'quest'], title: 'Торговка',
    greeting:
      'Заводская серия — не рынок: беру дорого, но вещь честная. Ищу детали и журнал смены; заплачу и крышками, и товаром.',
    items: [], farewell: 'Заходи, у меня не залежится.',
  },
];

export const WORLD21_NPC_BY_ID: Record<string, WorldNpcDef> = Object.fromEntries(
  WORLD21_NPCS.map((npc) => [npc.id, npc]),
);
