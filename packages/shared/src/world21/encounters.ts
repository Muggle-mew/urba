// #21: таблицы встреч по узлам. Уровень выбирается как baseLevel±2 (1–30);
// исключения: фиксированный рейдер 1 у Убежища и крыса 1 на Свалке, пока герой 1-го уровня.
import type { WorldEncounterTable } from './types';

export const WORLD21_ENCOUNTER_TABLES: WorldEncounterTable[] = [
  // Острог
  { nodeId: 'loc_shelter12', rows: [
    { species: 'en_raider', baseLevel: 1, fixedLevel: 1 },
  ] },
  { nodeId: 'loc_dump', rows: [
    { species: 'en_rad_rat', baseLevel: 3, levelOneWhileHeroFirst: true },
    { species: 'en_raider', baseLevel: 3 },
    { species: 'en_drone_guard', baseLevel: 6 },
  ] },
  { nodeId: 'loc_old_city_ruins', rows: [
    { species: 'en_rad_rat', baseLevel: 3 },
    { species: 'en_raider', baseLevel: 3 },
    { species: 'en_drone_guard', baseLevel: 6 },
    { species: 'en_chem_zombie', baseLevel: 8 },
  ] },
  { nodeId: 'loc_dead_forest', rows: [
    { species: 'en_raider', baseLevel: 3 },
    { species: 'en_drone_guard', baseLevel: 6 },
    { species: 'en_chem_zombie', baseLevel: 8 },
  ] },

  // Соль
  { nodeId: 'loc_salt_tract', rows: [
    { species: 'en_drone_guard', baseLevel: 12 },
    { species: 'en_scavenger', baseLevel: 14 },
    { species: 'en_chem_zombie', baseLevel: 16 },
  ] },
  { nodeId: 'loc_salt', rows: [
    { species: 'en_drone_guard', baseLevel: 12 },
    { species: 'en_psionic', baseLevel: 18 },
  ] },
  { nodeId: 'loc_chem_floodplain', rows: [
    { species: 'en_drone_guard', baseLevel: 12 },
    { species: 'en_scavenger', baseLevel: 14 },
    { species: 'en_chem_zombie', baseLevel: 16 },
    { species: 'en_psionic', baseLevel: 18 },
  ] },
  { nodeId: 'loc_glass_waste', rows: [
    { species: 'en_scavenger', baseLevel: 14 },
    { species: 'en_chem_zombie', baseLevel: 16 },
    { species: 'en_psionic', baseLevel: 18 },
  ] },

  // Кузня
  { nodeId: 'loc_slag_hills', rows: [
    { species: 'en_raider', baseLevel: 22 },
    { species: 'en_sec_turret', baseLevel: 24 },
    { species: 'en_welder', baseLevel: 26 },
  ] },
  { nodeId: 'loc_kuznya', rows: [
    { species: 'en_sec_turret', baseLevel: 24 },
    { species: 'en_psionic', baseLevel: 28 },
  ] },
  { nodeId: 'loc_rust_field', rows: [
    { species: 'en_raider', baseLevel: 22 },
    { species: 'en_sec_turret', baseLevel: 24 },
    { species: 'en_welder', baseLevel: 26 },
    { species: 'en_psionic', baseLevel: 28 },
  ] },
  { nodeId: 'loc_pit', rows: [
    { species: 'en_sec_turret', baseLevel: 24 },
    { species: 'en_welder', baseLevel: 26 },
    { species: 'en_psionic', baseLevel: 28 },
  ] },
];

export const WORLD21_ENCOUNTER_BY_NODE: Record<string, WorldEncounterTable> = Object.fromEntries(
  WORLD21_ENCOUNTER_TABLES.map((table) => [table.nodeId, table]),
);
