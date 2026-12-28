// Города (3, равносторонний треугольник на карте мира). Координаты — проценты от контейнера карты.
import type { CityDef } from '../types';

export const CITIES: CityDef[] = [
  {
    id: 'city_ostrog',
    backgrounds: { landscape: 'assets/bg/city_ostrog_landscape.webp', portrait: 'assets/bg/city_ostrog_portrait.webp' },
    name: 'Острог',
    description:
      'Укреплённый форпост на краю пустоши. Военные держат порядок, а на складах хватает дешёвого оружия. Здесь же — базовые подземелья для новичков.',
    background:
      'radial-gradient(circle at 30% 20%, rgba(120, 160, 140, 0.25), transparent 50%), radial-gradient(circle at 80% 80%, rgba(90, 110, 90, 0.3), transparent 55%), linear-gradient(160deg, #16211f 0%, #0a1110 60%, #1a1510 100%)',
    levelRange: [1, 8],
    hubLocationId: 'loc_shelter12',
    locationIds: ['loc_shelter12', 'loc_old_city_ruins'],
    dungeonIds: ['dungeon_bunker'],
    mapX: 50,
    mapY: 18,
  },
  {
    id: 'city_salt',
    backgrounds: { landscape: 'assets/bg/city_salt_landscape.webp', portrait: 'assets/bg/city_salt_portrait.webp' },
    name: 'Соль',
    description:
      'Торговый порт на высохшем море. Контрабанда, наёмники и средний тир снаряжения. Под городом всё ещё работают Соляные шахты.',
    background:
      'radial-gradient(circle at 25% 25%, rgba(150, 190, 220, 0.22), transparent 50%), radial-gradient(circle at 85% 75%, rgba(60, 80, 110, 0.35), transparent 55%), linear-gradient(165deg, #121a26 0%, #0a0e16 60%, #171420 100%)',
    levelRange: [8, 15],
    hubLocationId: 'loc_salt',
    locationIds: ['loc_salt'],
    dungeonIds: ['dungeon_salt_mines'],
    mapX: 12,
    mapY: 84,
  },
  {
    id: 'city_kuznya',
    backgrounds: { landscape: 'assets/bg/city_kuznya_landscape.webp', portrait: 'assets/bg/city_kuznya_portrait.webp' },
    name: 'Кузня',
    description:
      'Промышленный город-завод. Металлургия, кибернетика, импланты и тяжёлое оружие. Дым закрывает небо, а под цехами работает старый Завод.',
    background:
      'radial-gradient(circle at 70% 20%, rgba(240, 130, 60, 0.28), transparent 50%), radial-gradient(circle at 15% 85%, rgba(120, 60, 30, 0.4), transparent 60%), linear-gradient(150deg, #201410 0%, #120b09 55%, #1c1210 100%)',
    levelRange: [8, 15],
    hubLocationId: 'loc_kuznya',
    locationIds: ['loc_kuznya'],
    dungeonIds: ['dungeon_factory'],
    mapX: 88,
    mapY: 84,
  },
];

export const CITY_BY_ID: Record<string, CityDef> = Object.fromEntries(CITIES.map((c) => [c.id, c]));
