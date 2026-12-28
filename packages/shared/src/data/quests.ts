// Три задания разных типов: убить, принести, навестить. Награды не менялись.
import type { QuestDef } from '../types';

export const QUESTS: QuestDef[] = [
  {
    id: 'qst_raiders',
    npcId: 'npc_overseer',
    type: 'kill',
    title: 'Унять рейдеров',
    description: 'Рейдеры не дают жителям выйти за околицу. Победите трёх рейдеров на дороге у Убежища 12.',
    target: 'en_raider',
    count: 3,
    dialogue: [
      'Смотритель Мирон: «Три рейдера уже неделю грабят обозы. Каждый день их становится наглее.»',
      'Смотритель Мирон: «Срази трёх рейдеров — и я награжу тебя от имени всего Убежища.»',
    ],
    rewards: { exp: 120, gold: 40, itemId: 'p_small_stim' },
  },
  {
    id: 'qst_serum',
    npcId: 'npc_overseer',
    type: 'fetch',
    title: 'Сыворотка',
    description: 'Принесите одну ампулу сыворотки. Её охраняет Дрон-страж на дороге в пустошь.',
    target: 'q_serum',
    count: 1,
    dialogue: [
      'Смотритель Мирон: «У медика закончились препараты, а до пустоши мне не дойти.»',
      'Смотритель Мирон: «Ампулу стережёт Дрон-страж. Одолей его — и принеси ампулу мне, я знаю, кому её передать.»',
    ],
    rewards: { exp: 80, gold: 35, itemId: 'h_dust_helmet' },
  },
  {
    id: 'qst_visit_medic',
    npcId: 'npc_overseer',
    type: 'visit',
    title: 'Весточка медику',
    description: 'Навестите медика Веду в Мёртвом лесу и передайте ей поклон от смотрителя.',
    target: 'npc_medic',
    count: 1,
    dialogue: [
      'Смотритель Мирон: «В Мёртвом лесу держит пост медик Веда. Передай ей поклон от меня.»',
      'Смотритель Мирон: «Дорога неблизкая, но за услугу я отблагодарю.»',
    ],
    rewards: { exp: 60, gold: 25, itemId: 'p_antirad' },
  },
];

export const QUEST_BY_ID: Record<string, QuestDef> = Object.fromEntries(QUESTS.map((q) => [q.id, q]));
