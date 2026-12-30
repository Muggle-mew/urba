import { describe, expect, it } from 'vitest';
import {
  ABILITIES,
  CITIES,
  CITY_BY_ID,
  COMBOS,
  DUNGEONS,
  DUNGEON_BY_ID,
  ENEMIES,
  ENEMY_BY_ID,
  FACTIONS,
  ITEMS,
  LOCATIONS,
  LOCATION_BY_ID,
  NPCS,
  NPC_BY_ID,
  QUESTS,
} from '@urba/shared';
import type { Faction } from '@urba/shared';
import {
  WORLD_MAP_LOCATIONS,
  isNeighbor,
  levelInRange,
  levelWarning,
  locationDungeons,
  startTravel,
  createInitialState,
} from '@urba/engine';

describe('карта мира: 3 города, 9 локаций, равносторонний треугольник', () => {
  it('нормальный: 3 города, 9 трактов, все локации с уровнями и координатами', () => {
    expect(CITIES).toHaveLength(3);
    const wild = LOCATIONS.filter((l) => l.nodeKind === 'wild');
    expect(wild).toHaveLength(9);
    // 3 города на карте мира + 9 трактов = 12 узлов (внутренняя локация Острога на карту не выводится).
    expect(WORLD_MAP_LOCATIONS).toHaveLength(12);
    expect(LOCATIONS.filter((l) => l.nodeKind === 'inner')).toHaveLength(1);
    for (const loc of LOCATIONS) {
      expect(loc.levelRange[0]).toBeLessThanOrEqual(loc.levelRange[1]);
      expect(loc.mapX).toBeGreaterThanOrEqual(0);
      expect(loc.mapX).toBeLessThanOrEqual(100);
      expect(loc.mapY).toBeGreaterThanOrEqual(0);
      expect(loc.mapY).toBeLessThanOrEqual(100);
    }
    for (const city of CITIES) {
      expect(city.levelRange[0]).toBeLessThanOrEqual(city.levelRange[1]);
      expect(LOCATION_BY_ID[city.hubLocationId]).toBeTruthy();
      expect(city.locationIds.length).toBeGreaterThan(0);
    }
  });

  it('нормальный: три стороны по 3 локации с диапазонами из ТЗ', () => {
    const expected: Record<string, [string, [number, number]][]> = {
      'Острог → Соль': [
        ['Свалка', [3, 5]],
        ['Пепелище', [5, 7]],
        ['Соляной тракт', [7, 9]],
      ],
      'Острог → Кузня': [
        ['Ржавое поле', [3, 5]],
        ['Мёртвый лес', [5, 7]],
        ['Шлаковые холмы', [7, 9]],
      ],
      'Соль → Кузня': [
        ['Химическая пойма', [12, 14]],
        ['Стеклянная пустошь', [14, 16]],
        ['Котлован', [16, 18]],
      ],
    };
    const wild = LOCATIONS.filter((l) => l.nodeKind === 'wild');
    const byRange = new Map(wild.map((l) => [`${l.levelRange[0]}-${l.levelRange[1]}|${l.name}`, l]));
    for (const side of Object.values(expected)) {
      for (const [name, range] of side) {
        const loc = byRange.get(`${range[0]}-${range[1]}|${name}`);
        expect(loc, `локация ${name} (${range[0]}–${range[1]})`).toBeTruthy();
      }
    }
    // Диапазоны городов.
    expect(CITY_BY_ID['city_ostrog'].levelRange).toEqual([1, 8]);
    expect(CITY_BY_ID['city_salt'].levelRange).toEqual([8, 15]);
    expect(CITY_BY_ID['city_kuznya'].levelRange).toEqual([8, 15]);
  });

  it('нормальный: граф дорог связный и симметричный; города равноудалены (равносторонний треугольник)', () => {
    for (const loc of LOCATIONS) {
      for (const n of loc.neighbors) {
        expect(LOCATION_BY_ID[n.id], `сосед ${n.id} у ${loc.id}`).toBeTruthy();
        expect(isNeighbor(n.id, loc.id), `обратная дорога ${n.id} → ${loc.id}`).toBe(true);
        expect(n.seconds).toBeGreaterThan(0);
      }
    }
    // Связность: BFS от стартовой локации достигает все локации.
    const seen = new Set<string>(['loc_shelter12']);
    const queue = ['loc_shelter12'];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const n of LOCATION_BY_ID[cur].neighbors) {
        if (!seen.has(n.id)) {
          seen.add(n.id);
          queue.push(n.id);
        }
      }
    }
    expect(seen.size).toBe(LOCATIONS.length);

    // Равносторонний треугольник городов: расстояния между городами равны.
    const dist = (aIdx: number, bIdx: number) =>
      Math.hypot(CITIES[aIdx].mapX - CITIES[bIdx].mapX, CITIES[aIdx].mapY - CITIES[bIdx].mapY);
    const d01 = dist(0, 1);
    const d12 = dist(1, 2);
    const d02 = dist(0, 2);
    expect(Math.abs(d01 - d12)).toBeLessThan(0.5);
    expect(Math.abs(d12 - d02)).toBeLessThan(0.5);
  });

  it('граничный: уровневая привязка работает (проверка диапазона и предупреждение)', () => {
    expect(levelInRange(4, [3, 5])).toBe(true);
    expect(levelInRange(3, [3, 5])).toBe(true);
    expect(levelInRange(5, [3, 5])).toBe(true);
    expect(levelInRange(2, [3, 5])).toBe(false);
    expect(levelInRange(6, [3, 5])).toBe(false);
    expect(levelWarning(2, [3, 5], 'Свалка')).toContain('рассчитана на уровни 3–5');
    expect(levelWarning(4, [3, 5], 'Свалка')).toBeNull();
    expect(levelWarning(9, [3, 5], 'Свалка')).toContain('нечего ловить');
  });

  it('нормальный: 4 подземелья с диапазонами и входами из корректных локаций', () => {
    expect(DUNGEONS).toHaveLength(4);
    const byName = new Map(DUNGEONS.map((d) => [d.name, d]));
    expect(byName.get('Бункер')!.levelRange).toEqual([1, 8]);
    expect(byName.get('Соляные шахты')!.levelRange).toEqual([8, 15]);
    expect(byName.get('Завод')!.levelRange).toEqual([8, 15]);
    expect(byName.get('Глубинный разлом')!.levelRange).toEqual([16, 20]);
    for (const d of DUNGEONS) {
      expect(LOCATION_BY_ID[d.locationId], `вход ${d.id} в ${d.locationId}`).toBeTruthy();
      expect(CITY_BY_ID[d.cityId]).toBeTruthy();
      expect(ENEMY_BY_ID[d.bossId]).toBeTruthy();
      for (const e of d.enemyPool) expect(ENEMY_BY_ID[e]).toBeTruthy();
      expect(locationDungeons(d.locationId).some((x) => x.id === d.id)).toBe(true);
      expect(DUNGEON_BY_ID[d.id]).toBeTruthy();
    }
  });

  it('ошибка: подземелье недоступно из чужой локации (startTravel не пускает), переходы в Руины — только из Убежища 12', () => {
    const state = createInitialState('ark', 'Тест', 0);
    // Из Убежища 12 можно попасть в Руины Старого города, а из Руин — в Бункер.
    const atRuins = startTravel(state, 'loc_old_city_ruins', 0);
    expect(atRuins.travel?.toId).toBe('loc_old_city_ruins');
    expect(locationDungeons('loc_old_city_ruins').map((d) => d.id)).toEqual(['dungeon_bunker']);
    expect(locationDungeons('loc_shelter12')).toHaveLength(0);
    // Из Убежища 12 нет прямой дороги к Соляным шахтам.
    expect(() => startTravel(state, 'loc_salt', 0)).toThrow();
  });
});

describe('контент: количество и ссылочная целостность', () => {
  it('нормальный: 6 противников, 26 предметов, 10 способностей, 3 связки, 8 NPC, 3 задания; уникальные id', () => {
    expect(ENEMIES).toHaveLength(6);
    expect(ITEMS).toHaveLength(26);
    expect(ABILITIES).toHaveLength(10);
    expect(COMBOS).toHaveLength(3);
    // #12: три прежних NPC и пять представителей фракций.
    expect(NPCS).toHaveLength(8);
    expect(QUESTS).toHaveLength(3);
    const ids = (arr: { id: string }[]) => arr.map((x) => x.id);
    for (const arr of [ENEMIES, ITEMS, ABILITIES, COMBOS, NPCS, QUESTS, LOCATIONS, CITIES, DUNGEONS]) {
      const list = ids(arr as { id: string }[]);
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it('нормальный: все ссылки между данными валидны', () => {
    for (const enemy of ENEMIES) {
      for (const ab of enemy.abilities) expect(ABILITIES.some((a) => a.id === ab), `${enemy.id}: способность ${ab}`).toBe(true);
      if (enemy.rewards.itemId) expect(ITEMS.some((i) => i.id === enemy.rewards.itemId), `${enemy.id}: награда ${enemy.rewards.itemId}`).toBe(true);
      expect(Object.keys(FACTIONS)).toContain('ark');
      expect(enemy.armor[1]).toBeGreaterThanOrEqual(0);
    }
    for (const item of ITEMS) {
      if (item.upgradesTo) expect(ITEMS.some((i) => i.id === item.upgradesTo), `${item.id}: улучшение ${item.upgradesTo}`).toBe(true);
    }
    for (const loc of LOCATIONS) {
      for (const e of loc.enemies) expect(ENEMY_BY_ID[e], `${loc.id}: противник ${e}`).toBeTruthy();
      for (const n of loc.npcs) expect(NPC_BY_ID[n], `${loc.id}: NPC ${n}`).toBeTruthy();
      if (loc.cityId) expect(CITY_BY_ID[loc.cityId], `${loc.id}: город ${loc.cityId}`).toBeTruthy();
    }
    for (const npc of NPCS) {
      expect(LOCATION_BY_ID[npc.locationId], `${npc.id}: локация ${npc.locationId}`).toBeTruthy();
      for (const it of npc.items) expect(ITEMS.some((i) => i.id === it), `${npc.id}: товар ${it}`).toBe(true);
    }
    for (const q of QUESTS) {
      expect(NPC_BY_ID[q.npcId], `${q.id}: NPC ${q.npcId}`).toBeTruthy();
      if (q.rewards.itemId) expect(ITEMS.some((i) => i.id === q.rewards.itemId)).toBe(true);
      if (q.type === 'kill') expect(ENEMY_BY_ID[q.target], `${q.id}: цель ${q.target}`).toBeTruthy();
      if (q.type === 'fetch') expect(ITEMS.some((i) => i.id === q.target), `${q.id}: цель ${q.target}`).toBeTruthy();
      if (q.type === 'visit') expect(NPC_BY_ID[q.target], `${q.id}: цель ${q.target}`).toBeTruthy();
    }
    // 5 фракций.
    expect(Object.keys(FACTIONS)).toEqual(['ark', 'ash', 'rusted', 'anarchy', 'circuit']);
    for (const f of Object.keys(FACTIONS) as Faction[]) {
      expect(FACTIONS[f].name.length).toBeGreaterThan(0);
    }
  });

  it('ошибка/целостность: старых названий сеттинга в данных не осталось', () => {
    const dump = JSON.stringify({ ABILITIES, COMBOS, ENEMIES, ITEMS, LOCATIONS, NPCS, QUESTS, CITIES, DUNGEONS, FACTIONS });
    const oldPhrases = [
      'Тихий Приют',
      'Тихом Приюте',
      'Сумеречный лес',
      'Руины Забытого Ордена',
      'Руины Предков',
      'Купец Грэм',
      'Староста Мирон',
      'Целительница Веда',
      'Разбойник-головорез',
      'Страж руин',
      'Теневой адепт',
      'Хранитель руин',
      'Мощный удар',
      'Кровавый разрез',
      'Каменная кожа',
      'Проклятие слабости',
      'Оглушающий удар',
      'Ржавый кортик',
      'Стёганая куртка',
      'Малое зелье лечения',
    ];
    for (const w of oldPhrases) {
      expect(dump.includes(w), `в данных осталось «${w}»`).toBe(false);
    }
    // Отдельные старые слова проверяем по границам кириллических слов,
    // чтобы не ловить «воздух» (содержит «дух») и «Светошумовая» (содержит «Свет»).
    const oldWordPatterns = [
      /(?<![А-Яа-яЁё])дух(а|у|ом|е)?(?![А-Яа-яЁё])/i,
      /золот/i,
      /(?<![А-Яа-яЁё])молитва(?![А-Яа-яЁё])/i,
      /(?<![А-Яа-яЁё])свет(?![А-Яа-яЁё])/i,
      /(?<![А-Яа-яЁё])тьма(?![А-Яа-яЁё])/i,
      /(?<![А-Яа-яЁё])хаос(?![А-Яа-яЁё])/i,
    ];
    for (const re of oldWordPatterns) {
      expect(re.test(dump), `в данных осталось слово по шаблону ${re}`).toBe(false);
    }
  });
});
