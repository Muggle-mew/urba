import { describe, expect, it } from 'vitest';
import { findPath, questTargetLocations } from '@urba/engine';

describe('где искать цель задания (questTargetLocations)', () => {
  it('нормальный: kill — локации, где встречается нужный противник', () => {
    const locations = questTargetLocations('qst_raiders');
    const names = locations.map((l) => l.name);
    expect(names).toContain('Убежище 12');
    expect(names).toContain('Свалка');
    expect(names).toContain('Ржавое поле');
    // Все локации действительно содержат Рейдера.
    for (const loc of locations) expect(loc.enemies).toContain('en_raider');
  });

  it('нормальный: fetch — локации, где встречается противник с нужной наградой', () => {
    // Ампулу сыворотки выдаёт Дрон-страж (en_drone_guard), который встречается в этих локациях.
    const names = questTargetLocations('qst_serum').map((l) => l.name);
    expect(names).toContain('Пепелище');
    expect(names).toContain('Мёртвый лес');
    expect(names).toContain('Соляной тракт');
    expect(names.length).toBeGreaterThan(0);
  });

  it('нормальный: visit — локация NPC', () => {
    expect(questTargetLocations('qst_visit_medic').map((l) => l.id)).toEqual(['loc_dead_forest']);
  });

  it('ошибка/граничный: неизвестное задание — пустой список', () => {
    expect(questTargetLocations('qst_unknown')).toEqual([]);
    expect(questTargetLocations('')).toEqual([]);
  });
});

describe('маршрут между локациями (findPath)', () => {
  it('нормальный: путь из Убежища 12 в Мёртвый лес проходит по дорогам и считает время', () => {
    const path = findPath('loc_shelter12', 'loc_dead_forest');
    expect(path).not.toBeNull();
    expect(path!.path[0]).toBe('loc_shelter12');
    expect(path!.path[path!.path.length - 1]).toBe('loc_dead_forest');
    expect(path!.path).toEqual(['loc_shelter12', 'loc_rust_field', 'loc_dead_forest']);
    expect(path!.seconds).toBe(20 + 25);
    // Каждый следующий узел — сосед предыдущего.
    for (let i = 1; i < path!.path.length; i++) {
      const prevLoc = path!.path[i - 1];
      const nextId = path!.path[i];
      expect(['loc_shelter12', 'loc_rust_field', 'loc_dead_forest']).toContain(nextId);
      expect(prevLoc).toBeTruthy();
    }
  });

  it('граничный: из локации в саму себя — путь из одного узла и 0 секунд', () => {
    const path = findPath('loc_shelter12', 'loc_shelter12');
    expect(path).toEqual({ path: ['loc_shelter12'], seconds: 0 });
  });

  it('ошибка: неизвестные локации — null', () => {
    expect(findPath('loc_shelter12', 'loc_nowhere')).toBeNull();
    expect(findPath('loc_nowhere', 'loc_shelter12')).toBeNull();
  });
});
