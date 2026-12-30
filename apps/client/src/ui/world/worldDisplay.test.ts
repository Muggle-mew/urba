// #21 аудит UI: склонения, падежи NPC и единая подсказка закрытой границы.
import { describe, expect, it } from 'vitest';
import type { GameState, TravelRequirement, WorldPermit } from '@urba/shared';
import { createWorldInitialState, effectiveStats, recalcDerived } from '@urba/engine';
import {
  activeQuestsText,
  boundaryRequirementHint,
  goldText,
  npcDativeName,
  pluralRu,
} from './worldDisplay';

const SALT_ROAD: TravelRequirement = { permits: ['salt'], minLevel: 10 };
const KUZNYA_ROAD: TravelRequirement = { permits: ['salt', 'kuznya'], minLevel: 20 };

function worldState(
  level: number,
  permits: WorldPermit[],
  visited: string[],
  quests: GameState['quests'] = [],
): GameState {
  const base = createWorldInitialState('Проверка', 0, 1, 42);
  return {
    ...base,
    character: { ...base.character, level },
    locationId: visited[visited.length - 1] ?? base.locationId,
    quests,
    world: { ...base.world!, permits, visited },
  };
}

describe('#21 · склонения и счётчики', () => {
  it('крышки: 1 крышка, 2 крышки, 5 крышек, 11–14 и 21–24', () => {
    const forms = ['крышка', 'крышки', 'крышек'] as const;
    expect([1, 2, 3, 4, 5, 11, 12, 13, 14, 21, 22, 24, 25, 101, 111].map((n) => pluralRu(n, forms))).toEqual([
      'крышка', 'крышки', 'крышки', 'крышки', 'крышек', 'крышек', 'крышек', 'крышек', 'крышек',
      'крышка', 'крышки', 'крышки', 'крышек', 'крышка', 'крышек',
    ]);
    expect(goldText(0)).toBe('0 крышек');
    expect(goldText(1)).toBe('1 крышка');
    expect(goldText(2)).toBe('2 крышки');
    expect(goldText(5)).toBe('5 крышек');
    expect(goldText(11)).toBe('11 крышек');
    expect(goldText(24)).toBe('24 крышки');
    expect(goldText(150)).toBe('150 крышек');
  });

  it('активные задания: 1 активное, 2 активных, 5 активных, 11 активных', () => {
    expect(activeQuestsText(0)).toBe('0 активных');
    expect(activeQuestsText(1)).toBe('1 активное');
    expect(activeQuestsText(2)).toBe('2 активных');
    expect(activeQuestsText(5)).toBe('5 активных');
    expect(activeQuestsText(11)).toBe('11 активных');
    expect(activeQuestsText(21)).toBe('21 активное');
    expect(activeQuestsText(24)).toBe('24 активных');
  });
});

describe('#21 · дательный падеж NPC для «Вернитесь к …»', () => {
  it('все выдающие задания склоняются правильно', () => {
    expect(npcDativeName('npc_overseer', 'Смотритель Мирон')).toBe('Смотрителю Мирону');
    expect(npcDativeName('npc_scavenger', 'Скупщик Грэм')).toBe('Скупщику Грэму');
    expect(npcDativeName('npc_rada', 'Караванщица Рада')).toBe('Караванщице Раде');
    expect(npcDativeName('npc_levko', 'Торговец Левко')).toBe('Торговцу Левко');
    expect(npcDativeName('npc_nira', 'Химик Нира')).toBe('Химику Нире');
    expect(npcDativeName('npc_klim', 'Мастер Клим')).toBe('Мастеру Климу');
    expect(npcDativeName('npc_iva', 'Торговка Ива')).toBe('Торговке Иве');
  });

  it('имя находится и без ID; представители и неизвестный NPC — fallback', () => {
    expect(npcDativeName(undefined, 'Караванщица Рада')).toBe('Караванщице Раде');
    expect(npcDativeName('npc_rep_kontur', 'Мастер Реле')).toBe('Мастеру Реле');
    expect(npcDativeName('npc_rep_ustav', 'Капитан Грань')).toBe('Капитану Грани');
    expect(npcDativeName('npc_unknown', 'Загадочный Незнакомец')).toBe('NPC «Загадочный Незнакомец»');
    expect(npcDativeName(undefined, undefined)).toBe('выдавшему NPC');
  });
});

describe('#21 · одна подсказка закрытой границы', () => {
  it('Соль на 10-м уровне без О6: конкретное задание, NPC, место и действие', () => {
    const hint = boundaryRequirementHint(worldState(10, [], ['loc_dead_forest']), SALT_ROAD);
    expect(hint).toBeTruthy();
    expect(hint).toContain('Нужен допуск Соли');
    expect(hint).toContain('О6 «Водяная печать»');
    expect(hint).toContain('у Смотрителя Мирона');
    expect(hint).toContain('в локации «Убежище 12»');
    expect(hint).toContain('пост «Предъявить водяную печать»');
    expect(hint).toContain('в локации «Мёртвый лес»');
    expect(hint).not.toContain('Для перехода нужно');
    expect(hint?.match(/допуск Соли/g)).toHaveLength(1);
  });

  it('О6 в работе: пост и недостающие места, без «возьмите задание»', () => {
    const state = worldState(
      10,
      [],
      ['loc_shelter12', 'loc_dead_forest'],
      [{ id: 'qst_water_seal', status: 'active', progress: 0, marks: [] }],
    );
    const hint = boundaryRequirementHint(state, SALT_ROAD);
    expect(hint).toContain('Задание О6 «Водяная печать» в работе');
    expect(hint).toContain('выполните пост «Предъявить водяную печать» в локации «Мёртвый лес»');
    expect(hint).toContain('Сначала посетите: Свалка, Руины Старого города');
    expect(hint).not.toContain('возьмите задание');
    expect(hint).not.toContain('Нужен допуск');
  });

  it('О6 в работе и все места посещены: без списка «Сначала посетите»', () => {
    const state = worldState(
      10,
      [],
      ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest'],
      [{ id: 'qst_water_seal', status: 'active', progress: 0, marks: [] }],
    );
    const hint = boundaryRequirementHint(state, SALT_ROAD);
    expect(hint).toContain('Задание О6 «Водяная печать» в работе');
    expect(hint).not.toContain('Сначала посетите');
  });

  it('О6 выполнено и допуск есть: подсказки нет', () => {
    const state = worldState(
      10,
      ['salt'],
      ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest'],
      [{ id: 'qst_water_seal', status: 'rewarded', progress: 1, marks: [] }],
    );
    expect(boundaryRequirementHint(state, SALT_ROAD)).toBeNull();
  });

  it('Кузня на 20-м уровне с допуском Соли без С6: Рада, Соль, пост в Стеклянной пустоши', () => {
    const state = worldState(20, ['salt'], ['loc_salt', 'loc_glass_waste']);
    const hint = boundaryRequirementHint(state, KUZNYA_ROAD);
    expect(hint).toBeTruthy();
    expect(hint).toContain('Нужен допуск Кузни');
    expect(hint).toContain('С6 «Груз для литейной»');
    expect(hint).toContain('у Караванщицы Рады');
    expect(hint).toContain('в локации «Соль»');
    expect(hint).toContain('пост «Сверить груз»');
    expect(hint).toContain('в локации «Стеклянная пустошь»');
    expect(hint).not.toContain('допуск Соли');
    expect(hint?.match(/допуск Кузни/g)).toHaveLength(1);
  });

  it('С6 в работе: пост и недостающие тракт/пойма', () => {
    const state = worldState(
      20,
      ['salt'],
      ['loc_salt', 'loc_glass_waste'],
      [{ id: 'qst_cargo', status: 'active', progress: 0, marks: [] }],
    );
    const hint = boundaryRequirementHint(state, KUZNYA_ROAD);
    expect(hint).toContain('Задание С6 «Груз для литейной» в работе');
    expect(hint).toContain('выполните пост «Сверить груз» в локации «Стеклянная пустошь»');
    expect(hint).toContain('Сначала посетите: Соляной тракт, Химическая пойма');
    expect(hint).not.toContain('возьмите задание');
  });

  it('С6 выполнено и оба допуска есть: подсказки нет', () => {
    const state = worldState(
      20,
      ['salt', 'kuznya'],
      ['loc_salt', 'loc_salt_tract', 'loc_chem_floodplain', 'loc_glass_waste'],
      [{ id: 'qst_cargo', status: 'rewarded', progress: 1, marks: [] }],
    );
    expect(boundaryRequirementHint(state, KUZNYA_ROAD)).toBeNull();
  });

  it('не хватает только уровня на границе Кузни: только про уровень', () => {
    const hint = boundaryRequirementHint(worldState(11, ['salt', 'kuznya'], ['loc_glass_waste']), KUZNYA_ROAD);
    expect(hint).toBe('Для перехода нужен 20-й уровень, а у героя сейчас 11-й.');
    expect(hint).not.toContain('допуск');
    expect(hint).not.toContain('С6');
    expect(hint).not.toContain('О6');
  });

  it('не хватает только уровня на дороге в Соль: только про уровень', () => {
    const hint = boundaryRequirementHint(worldState(9, ['salt'], ['loc_dead_forest']), SALT_ROAD);
    expect(hint).toBe('Для перехода нужен 10-й уровень, а у героя сейчас 9-й.');
    expect(hint).not.toContain('допуск');
  });

  it('не хватает и уровня, и допусков: уровень и обе цепочки, каждая по разу', () => {
    const hint = boundaryRequirementHint(worldState(11, [], ['loc_glass_waste']), KUZNYA_ROAD);
    expect(hint).toContain('нужен 20-й уровень');
    expect(hint).toContain('О6 «Водяная печать»');
    expect(hint).toContain('С6 «Груз для литейной»');
    expect(hint?.match(/допуск Соли/g)).toHaveLength(1);
    expect(hint?.match(/допуск Кузни/g)).toHaveLength(1);
  });

  it('нет требования — нет подсказки', () => {
    expect(boundaryRequirementHint(worldState(10, [], []), undefined)).toBeNull();
    expect(boundaryRequirementHint(worldState(10, ['salt'], []), { permits: ['salt'] })).toBeNull();
  });
});

describe('#21 · Контур: суммарный +4 к максимуму заряда', () => {
  it('+2 от бонуса фракции и ещё +2 от +1 интеллекта (по recalcDerived)', () => {
    const base = createWorldInitialState('Проверка', 0, 1, 42);
    const konturCharacter = { ...base.character, faction: 'kontur' as const };
    const neutral = recalcDerived(base.character, base.equipment);
    const kontur = recalcDerived(konturCharacter, base.equipment);
    const neutralStats = effectiveStats(base.character, base.equipment);
    const konturStats = effectiveStats(konturCharacter, base.equipment);
    expect(konturStats.intelligence - neutralStats.intelligence).toBe(1);
    expect(kontur.maxSpirit - neutral.maxSpirit).toBe(4);
    expect(kontur.maxHp - neutral.maxHp).toBe(0);
  });
});
