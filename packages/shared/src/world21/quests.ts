// #21: 17 заданий (6 + 6 + 5). Старые ID qst_raiders, qst_serum, qst_visit_medic сохранены.
import type { WorldQuestDef } from './types';

export const WORLD21_QUESTS: WorldQuestDef[] = [
  // ---------- Острог (6: О1…О6) ----------
  {
    id: 'qst_raiders', code: 'О1', npcId: 'npc_overseer', type: 'kill', minLevel: 1,
    title: 'Унять рейдеров',
    description: 'Рейдеры не дают жителям выйти за околицу. Победите трёх рейдеров — на окраине Убежища 12 или в пустошах.',
    target: 'en_raider', count: 3,
    dialogue: [
      'Смотритель Мирон: «Три рейдера уже неделю грабят обозы. На окраине Убежища всегда есть один — для начала хватит.»',
      'Смотритель Мирон: «Срази трёх рейдеров — и я награжу тебя от имени всего Убежища.»',
    ],
    rewards: { exp: 120, gold: 40, itemId: 'p_small_stim' },
  },
  {
    id: 'qst_stretcher', code: 'О2', npcId: 'npc_overseer', type: 'inspect', minLevel: 1,
    title: 'След на Свалке',
    description: 'Осмотрите брошенные носилки на Свалке и верните Мирону найденный жетон.',
    count: 1,
    objects: [{ id: 'obj_stretcher', locationId: 'loc_dump', label: 'Осмотреть носилки' }],
    dialogue: [
      'Смотритель Мирон: «На Свалке нашли чьи-то носилки. Кто-то уходил оттуда живым — или его уносили.»',
      'Смотритель Мирон: «Дойди до Свалки, осмотри носилки и принеси мне жетон.»',
    ],
    rewards: { exp: 90, gold: 24 },
  },
  {
    id: 'qst_serum', code: 'О3', npcId: 'npc_overseer', type: 'fetch', minLevel: 3,
    title: 'Сыворотка',
    description: 'Принесите одну ампулу сыворотки. Её охраняет Дрон-страж на дороге в пустошь.',
    target: 'q_serum', count: 1,
    dialogue: [
      'Смотритель Мирон: «У медика закончились препараты, а до пустоши мне не дойти.»',
      'Смотритель Мирон: «Ампулу стережёт Дрон-страж. Одолей его — и принеси ампулу мне, я знаю, кому её передать.»',
    ],
    rewards: { exp: 80, gold: 35, itemId: 'h_dust_helmet' },
    rewardAlternatives: [
      { itemId: 's_scrap_shield', hint: 'в пустой слот «Щит»' },
      { itemId: 'b_scrap_belt', hint: 'в пустой слот «Живот»' },
      { itemId: 'p_field_medkit', count: 1, hint: 'расходник' },
    ],
  },
  {
    id: 'qst_filters', code: 'О4', npcId: 'npc_scavenger', type: 'inspect', minLevel: 5,
    title: 'Чистый воздух',
    description: 'Заберите по фильтру из вентиляции и подвала в Руинах Старого города.',
    count: 2,
    objects: [
      { id: 'obj_ruins_vent', locationId: 'loc_old_city_ruins', label: 'Снять фильтр из вентиляции' },
      { id: 'obj_ruins_basement', locationId: 'loc_old_city_ruins', label: 'Забрать фильтр из подвала' },
    ],
    dialogue: [
      'Скупщик Грэм: «Фильтры в Убежище — на вес золота, а в Руинах их ещё можно найти.»',
      'Скупщик Грэм: «Один в вентиляции, другой в подвале. Принеси оба — заплачу.»',
    ],
    rewards: { exp: 130, gold: 40 },
  },
  {
    id: 'qst_visit_medic', code: 'О5', npcId: 'npc_overseer', type: 'visit', minLevel: 7,
    title: 'Весточка медику',
    description: 'Навестите медика Веду в Мёртвом лесу и передайте ей поклон от смотрителя, затем вернитесь к Мирону.',
    target: 'npc_medic', count: 1, locationId: 'loc_dead_forest',
    dialogue: [
      'Смотритель Мирон: «В Мёртвом лесу держит пост медик Веда. Передай ей поклон от меня.»',
      'Смотритель Мирон: «Дорога неблизкая, но за услугу я отблагодарю.»',
    ],
    rewards: { exp: 60, gold: 25, itemId: 'p_antirad' },
  },
  {
    id: 'qst_water_seal', code: 'О6', npcId: 'npc_overseer', type: 'post', minLevel: 10,
    title: 'Водяная печать',
    description: 'Возьмите лист у Мирона, посетите Свалку, Руины и Мёртвый лес и предъявите водяную печать на посту в Мёртвом лесу. Открывает постоянный допуск в Соль.',
    count: 1,
    actionLocationId: 'loc_dead_forest', actionLabel: 'Предъявить водяную печать',
    requiresVisited: ['loc_dump', 'loc_old_city_ruins', 'loc_dead_forest'],
    grantsPermit: 'salt',
    dialogue: [
      'Смотритель Мирон: «Хочешь в Соль — нужна водяная печать. Лист я дам, но сначала докажи, что знаешь дорогу.»',
      'Смотритель Мирон: «Посети Свалку, Руины и Мёртвый лес, затем предъяви печать на посту в лесу. Дальше — Соляной тракт.»',
    ],
    rewards: { exp: 270, gold: 90 },
  },

  // ---------- Соль (6: С1…С6) ----------
  {
    id: 'qst_salt_price', code: 'С1', npcId: 'npc_rada', type: 'inspect', minLevel: 10,
    title: 'Цена соли',
    description: 'Сверьте номер пломбы с накладной на Соляном тракте и вернитесь к Раде.',
    count: 1,
    objects: [{ id: 'obj_salt_tract_seal', locationId: 'loc_salt_tract', label: 'Сверить номер пломбы' }],
    dialogue: [
      'Караванщица Рада: «Караван ушёл с одним номером пломбы, а накладная говорит о другом. Проверь на тракте.»',
      'Караванщица Рада: «На Соляном тракте стоит ящик с пломбой. Сверь номер и вернись.»',
    ],
    rewards: { exp: 180, gold: 60 },
  },
  {
    id: 'qst_false_signal', code: 'С2', npcId: 'npc_levko', type: 'kill', minLevel: 12,
    title: 'Ложный сигнал',
    description: 'Победите двух Дронов-стражей на Соляном тракте: их сигнал сбивает караваны.',
    target: 'en_drone_guard', count: 2, locationId: 'loc_salt_tract',
    dialogue: [
      'Торговец Левко: «Дроны на тракте подают ложный сигнал, и мои люди не могут провести груз.»',
      'Торговец Левко: «Сбей двух — и я отблагодарю. Считаются только победы на самом тракте.»',
    ],
    rewards: { exp: 200, gold: 68 },
  },
  {
    id: 'qst_dead_water', code: 'С3', npcId: 'npc_nira', type: 'inspect', minLevel: 14,
    title: 'Мёртвая вода',
    description: 'Возьмите пробы воды у трубы и в заводи Химической поймы, затем вернитесь к Нире.',
    count: 2,
    objects: [
      { id: 'obj_chem_pipe', locationId: 'loc_chem_floodplain', label: 'Взять пробу у трубы' },
      { id: 'obj_chem_backwater', locationId: 'loc_chem_floodplain', label: 'Взять пробу в заводи' },
    ],
    dialogue: [
      'Химик Нира: «Мне нужны две пробы из поймы: у трубы и в заводи. По ним я пойму, чем отравлена вода.»',
      'Химик Нира: «Обе пробы — в Химической пойме. Возьми и принеси.»',
    ],
    rewards: { exp: 220, gold: 76 },
  },
  {
    id: 'qst_night_graze', code: 'С4', npcId: 'npc_nira', type: 'kill', minLevel: 16,
    title: 'Ночной выпас',
    description: 'Победите трёх радиоактивных падальщиков в Химической пойме.',
    target: 'en_scavenger', count: 3, locationId: 'loc_chem_floodplain',
    dialogue: [
      'Химик Нира: «Падальщики повадились к водозабору. Три штуки — и можно будет поставить новые фильтры.»',
      'Химик Нира: «Считаются только падальщики в пойме. Не трогай дронов зря.»',
    ],
    rewards: { exp: 240, gold: 84 },
  },
  {
    id: 'qst_reflection', code: 'С5', npcId: 'npc_rada', type: 'inspect', minLevel: 18,
    title: 'Отражение',
    description: 'Включите маяк в Стеклянной пустоши и запишите удалённый сигнал Котлована на месте, не переходя в Кузню.',
    count: 2,
    objects: [
      { id: 'obj_glass_beacon', locationId: 'loc_glass_waste', label: 'Включить маяк' },
      { id: 'obj_glass_signal', locationId: 'loc_glass_waste', label: 'Записать удалённый сигнал' },
    ],
    dialogue: [
      'Караванщица Рада: «Маяк в Стеклянной пустоши ловит сигнал из Котлована. Включи его и запиши, что услышишь.»',
      'Караванщица Рада: «Переходить в Кузню не нужно — всё делается на месте, в пустоши.»',
    ],
    rewards: { exp: 260, gold: 92 },
  },
  {
    id: 'qst_cargo', code: 'С6', npcId: 'npc_rada', type: 'post', minLevel: 20,
    title: 'Груз для литейной',
    description: 'Возьмите накладную у Рады, посетите тракт, пойму и пустошь и сверьте груз на посту в Стеклянной пустоши. Открывает постоянный допуск в Кузню.',
    count: 1,
    actionLocationId: 'loc_glass_waste', actionLabel: 'Сверить груз',
    requiresVisited: ['loc_salt_tract', 'loc_chem_floodplain', 'loc_glass_waste'],
    grantsPermit: 'kuznya',
    dialogue: [
      'Караванщица Рада: «Груз для литейной пойдёт через пустошь. Нужна накладная и человек, который сверит пломбы на посту.»',
      'Караванщица Рада: «Пройди тракт, пойму и пустошь, затем сверь груз на посту. С этого начнётся дорога в Кузню.»',
    ],
    rewards: { exp: 420, gold: 150 },
  },

  // ---------- Кузня (5: К1…К5) ----------
  {
    id: 'qst_cold_caravan', code: 'К1', npcId: 'npc_klim', type: 'inspect', minLevel: 20,
    title: 'Остывший караван',
    description: 'Найдите телегу в Шлаковых холмах и сверьте клеймо, затем вернитесь к Климу.',
    count: 1,
    objects: [{ id: 'obj_slag_cart', locationId: 'loc_slag_hills', label: 'Сверить клеймо на телеге' }],
    dialogue: [
      'Мастер Клим: «Караван не дошёл до Кузни. Найди телегу в Шлаковых холмах и сверь клеймо.»',
      'Мастер Клим: «По клейму я пойму, чей это груз и куда он шёл.»',
    ],
    rewards: { exp: 280, gold: 100 },
  },
  {
    id: 'qst_three_rivets', code: 'К2', npcId: 'npc_iva', type: 'inspect', minLevel: 22,
    title: 'Три заклёпки',
    description: 'Осмотрите три разных остова в Шлаковых холмах и вернитесь к Иве.',
    count: 3,
    objects: [
      { id: 'obj_slag_skeleton_1', locationId: 'loc_slag_hills', label: 'Осмотреть первый остов' },
      { id: 'obj_slag_skeleton_2', locationId: 'loc_slag_hills', label: 'Осмотреть второй остов' },
      { id: 'obj_slag_skeleton_3', locationId: 'loc_slag_hills', label: 'Осмотреть третий остов' },
    ],
    dialogue: [
      'Торговка Ива: «На холмах три старых остова; в каждом своя заклёпка. Мне нужны все три.»',
      'Торговка Ива: «Не хватай одну и ту же дважды — осмотри все три.»',
    ],
    rewards: { exp: 300, gold: 108 },
  },
  {
    id: 'qst_blind_spot', code: 'К3', npcId: 'npc_klim', type: 'kill', minLevel: 24,
    title: 'Слепой сектор',
    description: 'Уничтожьте две охранные турели на Ржавом поле.',
    target: 'en_sec_turret', count: 2, locationId: 'loc_rust_field',
    dialogue: [
      'Мастер Клим: «На Ржавом поле две турели прикрывают старую диспетчерскую. Сними их.»',
      'Мастер Клим: «Считаются только турели на самом Ржавом поле.»',
    ],
    rewards: { exp: 320, gold: 116 },
  },
  {
    id: 'qst_last_shift', code: 'К4', npcId: 'npc_iva', type: 'inspect', minLevel: 26,
    title: 'Последняя смена',
    description: 'Заберите журнал из диспетчерской на Ржавом поле и вернитесь к Иве.',
    count: 1,
    objects: [{ id: 'obj_rust_journal', locationId: 'loc_rust_field', label: 'Забрать журнал смены' }],
    dialogue: [
      'Торговка Ива: «В диспетчерской на Ржавом поле остался журнал смены. Без него я не пойму, что случилось с заводом.»',
      'Торговка Ива: «Журнал в диспетчерской. Принеси его целым.»',
    ],
    rewards: { exp: 340, gold: 124 },
  },
  {
    id: 'qst_helios_frequency', code: 'К5', npcId: 'npc_klim', type: 'inspect', minLevel: 28,
    title: 'Частота Гелиоса',
    description: 'Поставьте приёмник в Котловане и найдите вход в Глубинный разлом, затем вернитесь к Климу.',
    count: 2,
    objects: [
      { id: 'obj_pit_receiver', locationId: 'loc_pit', label: 'Поставить приёмник' },
      { id: 'obj_pit_entrance', locationId: 'loc_pit', label: 'Найти вход в Глубинный разлом' },
    ],
    dialogue: [
      'Мастер Клим: «В Котловане слышен сигнал «Гелиоса». Поставь приёмник и найди вход в разлом.»',
      'Мастер Клим: «Разлом и так доступен, но с приёмником ты услышишь больше. Если уже слышал маяк — считай, полдела сделано.»',
    ],
    rewards: { exp: 360, gold: 132 },
  },
];

export const WORLD21_QUEST_BY_ID: Record<string, WorldQuestDef> = Object.fromEntries(
  WORLD21_QUESTS.map((quest) => [quest.id, quest]),
);
