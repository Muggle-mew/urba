// #21, фундамент: данные мира, граф/допуски, встречи, масштабирование, XP v4 и путешествия.
import { describe, expect, it } from 'vitest';
import {
  CITIES as LEGACY_CITIES, ENEMIES as LEGACY_ENEMIES, FACTION_REPS, ITEMS as LEGACY_ITEMS, LOCATIONS as LEGACY_LOCATIONS,
  NPCS as LEGACY_NPCS, QUESTS as LEGACY_QUESTS, WORLD21_BOSS_SPECIES, WORLD21_CITIES, WORLD21_CITY_BY_ID,
  WORLD21_DUNGEONS, WORLD21_ENCOUNTER_BY_NODE, WORLD21_ENEMIES, WORLD21_ENEMY_BY_ID, WORLD21_ITEMS,
  WORLD21_ITEM_BY_ID, WORLD21_LOCATIONS, WORLD21_LOCATION_BY_ID, WORLD21_MAX_LEVEL, WORLD21_NPCS,
  WORLD21_NPC_BY_ID, WORLD21_ORDINARY_SPECIES, WORLD21_QUESTS, WORLD21_QUEST_BY_ID, WORLD21_REGIONS,
  WORLD21_SERIES, WORLD21_SERIES_BY_ID, worldBossRewards, worldEnemyRewards, worldExpForLevel, worldK,
  worldShopStock, worldSeriesForLevel, type GameState,
} from '@urba/shared';
import {
  applyXp, createWorldEncounterBattle, createWorldInitialState, resolveWorldTravel, scaleWorldEnemy,
  startWorldTravel, worldArrive, worldEnsureEncounters, worldFindEncounter, worldFindPath,
  worldRegenerateEncounter, worldTravelError,
} from '@urba/engine';

function atLevel(state: GameState, level: number): GameState {
  return { ...state, character: { ...state.character, level, exp: 0, hp: 200, spirit: 40 } };
}
function at(state: GameState, node: string): GameState {
  return { ...state, locationId: node, travel: null };
}
function withPermits(state: GameState, permits: ('salt' | 'kuznya')[]): GameState {
  return { ...state, world: { ...state.world!, permits } };
}

describe('#21 · мир, карта и города', () => {
  it('12 узлов, 3 региона по 4 узла, 3 города; Пепелище больше не локация', () => {
    expect(WORLD21_REGIONS).toHaveLength(3);
    expect(WORLD21_LOCATIONS).toHaveLength(12);
    expect(WORLD21_CITIES).toHaveLength(3);
    expect(WORLD21_REGIONS.map((r) => r.locationIds.length)).toEqual([4, 4, 4]);
    expect(WORLD21_LOCATION_BY_ID['loc_ashfield']).toBeUndefined();
    expect(WORLD21_LOCATION_BY_ID['loc_dump']?.dungeonIds).toEqual(['dungeon_ashfield']);
    expect(WORLD21_CITIES.map((c) => c.levelRange)).toEqual([[1, 10], [10, 20], [20, 30]]);
    expect(WORLD21_CITY_BY_ID['city_ostrog']?.locationIds).toEqual(['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest']);
    // старые данные и города не изменены
    expect(LEGACY_LOCATIONS).toHaveLength(13);
    expect(LEGACY_CITIES).toHaveLength(3);
  });

  it('11 двусторонних дорог, только два условных перехода, времена 90/170/210', () => {
    const edges = new Set<string>();
    for (const loc of WORLD21_LOCATIONS) {
      for (const n of loc.neighbors) {
        edges.add([loc.id, n.id].sort().join('|'));
        expect(WORLD21_LOCATION_BY_ID[n.id]?.neighbors.some((x) => x.id === loc.id), `${loc.id}↔${n.id}`).toBe(true);
      }
    }
    expect(edges.size).toBe(11);
    const conditional = WORLD21_LOCATIONS.flatMap((loc) => loc.neighbors.filter((n) => n.requires).map((n) => `${loc.id}>${n.id}`));
    expect(conditional.sort()).toEqual(['loc_dead_forest>loc_salt_tract', 'loc_glass_waste>loc_slag_hills']);
    const state = createWorldInitialState('Проверка', 0, 1, 42);
    expect(worldFindPath(state, 'loc_shelter12', 'loc_salt_tract')).toBeNull();
    const saltReady = atLevel(withPermits(state, ['salt']), 10);
    expect(worldFindPath(saltReady, 'loc_shelter12', 'loc_salt')?.seconds).toBe(90);
    const all = atLevel(withPermits(state, ['salt', 'kuznya']), 20);
    expect(worldFindPath(all, 'loc_salt', 'loc_kuznya')?.seconds).toBe(80);
    expect(worldFindPath(all, 'loc_shelter12', 'loc_kuznya')?.seconds).toBe(170);
    expect(worldFindPath(all, 'loc_shelter12', 'loc_pit')?.seconds).toBe(210);
    // Пути по узлам: старые дороги убраны
    expect(LEGACY_LOCATIONS.find((l) => l.id === 'loc_shelter12')?.neighbors.some((n) => n.id === 'loc_rust_field')).toBe(true);
    expect(WORLD21_LOCATION_BY_ID['loc_shelter12']?.neighbors.some((n) => n.id === 'loc_rust_field')).toBe(false);
  });
});

describe('#21 · встречи и подземелья', () => {
  it('12 таблиц встреч; внешние узлы 3–4 вида, города 1–2; виды существуют', () => {
    expect(Object.keys(WORLD21_ENCOUNTER_BY_NODE)).toHaveLength(12);
    for (const loc of WORLD21_LOCATIONS) {
      const table = WORLD21_ENCOUNTER_BY_NODE[loc.id];
      expect(table, loc.id).toBeTruthy();
      expect(table.rows.length, loc.id).toBe(loc.nodeKind === 'city' ? (loc.id === 'loc_shelter12' ? 1 : 2) : 3 + Number(table.rows.length === 4));
      for (const row of table.rows) {
        expect(WORLD21_ENEMY_BY_ID[row.species], `${loc.id}: ${row.species}`).toBeTruthy();
      }
      expect(table.rows.map((r) => r.species).sort()).toEqual([...loc.enemies].sort());
    }
    expect(WORLD21_ENCOUNTER_BY_NODE['loc_shelter12'].rows).toEqual([{ species: 'en_raider', baseLevel: 1, fixedLevel: 1 }]);
    expect(WORLD21_ENCOUNTER_BY_NODE['loc_dump'].rows[0]).toMatchObject({ species: 'en_rad_rat', levelOneWhileHeroFirst: true });
  });

  it('8 обычных видов и 5 боссов; старые пять сохраняют опорные статы', () => {
    expect(WORLD21_ENEMIES).toHaveLength(13);
    expect(WORLD21_ORDINARY_SPECIES).toHaveLength(8);
    expect(WORLD21_BOSS_SPECIES).toHaveLength(5);
    expect(LEGACY_ENEMIES).toHaveLength(6);
    for (const old of LEGACY_ENEMIES) {
      const def = WORLD21_ENEMY_BY_ID[old.id];
      expect(def, old.id).toBeTruthy();
      expect(def.maxHp).toBe(old.id === 'en_boss_psionic' ? 292 : old.maxHp);
      expect(def.level).toBe(old.id === 'en_boss_psionic' ? 10 : old.level);
    }
    expect(WORLD21_ENEMY_BY_ID['en_scavenger']).toMatchObject({ level: 14, baseLevel: 14, maxHp: 100, behavior: 'aggressive' });
    expect(WORLD21_ENEMY_BY_ID['en_chem_zombie']).toMatchObject({ level: 8, baseLevel: 8, maxHp: 76, behavior: 'tactical' });
    expect(WORLD21_ENEMY_BY_ID['en_welder']).toMatchObject({ level: 26, baseLevel: 26, maxHp: 174, behavior: 'defensive' });
    expect(WORLD21_BOSS_SPECIES.map((b) => [b.id, b.level])).toEqual([
      ['en_ash_keeper', 6], ['en_boss_psionic', 10], ['en_salt_baron', 19], ['en_smelter', 26], ['en_helios_zero', 30],
    ]);
    const expectedBossPhase: Record<string, [number, number]> = {
      en_ash_keeper: [3, 2],
      en_boss_psionic: [3, 3],
      en_salt_baron: [4, 3],
      en_smelter: [4, 3],
      en_helios_zero: [10, 5],
    };
    for (const boss of WORLD21_BOSS_SPECIES) {
      expect(boss.boss?.phaseAt).toBe(0.5);
      const [damageBonus, armorBonus] = expectedBossPhase[boss.id];
      expect(boss.boss?.phase2, boss.id).toMatchObject({ damageBonus, armorBonus });
      expect(boss.rewards).toMatchObject(worldBossRewards(boss.level));
    }
  });

  it('формула масштабирования: R старых видов — старый level; HP/урон/броня и минимумы', () => {
    const droneBase = WORLD21_ENEMY_BY_ID['en_drone_guard'];
    expect(droneBase.baseLevel).toBe(2);
    const drone6 = scaleWorldEnemy('en_drone_guard', 6);
    expect(drone6.level).toBe(6);
    expect(drone6.maxHp).toBe(156);
    expect([drone6.minDamage, drone6.maxDamage]).toEqual([17, 29]);
    expect(drone6.armor).toEqual({ 1: 4, 2: 5, 3: 4, 4: 3 });
    const drone12 = scaleWorldEnemy('en_drone_guard', 12);
    expect(drone12.maxHp).toBe(216);
    expect([drone12.minDamage, drone12.maxDamage]).toEqual([42, 71]);
    const rat1 = scaleWorldEnemy('en_rad_rat', 1);
    expect(rat1.maxHp).toBe(66);
    // task-28: урон задаётся целевой кривой по уровню/поведению; броня по-прежнему от Δ.
    expect([rat1.minDamage, rat1.maxDamage]).toEqual([7, 13]);
    const psionic18 = scaleWorldEnemy('en_psionic', 18);
    expect(psionic18.maxHp).toBe(242);
    expect([psionic18.minDamage, psionic18.maxDamage]).toEqual([48, 84]);
    expect(psionic18.armor).toEqual({ 1: 4, 2: 5, 3: 5, 4: 4 });
    const scavenger = scaleWorldEnemy('en_scavenger', 16);
    expect(scavenger.maxHp).toBe(220);
    expect([scavenger.minDamage, scavenger.maxDamage]).toEqual([42, 63]);
    expect(scavenger.rewards).toEqual({ exp: 120, gold: 42 });
    const scaledRat = scaleWorldEnemy('en_rad_rat', 1);
    expect(scaledRat.rewards).toEqual({ exp: 45, gold: 12, itemId: 'p_small_stim' });
    // Босс фиксирован независимо от переданного уровня
    const boss = scaleWorldEnemy('en_boss_psionic', 3);
    expect(boss).toMatchObject({ level: 10, maxHp: 292 });
    expect(boss.boss?.phase2).toMatchObject({ damageBonus: 3, armorBonus: 3 });
  });

  it('пять подземелий: базы этажей, боссы и диапазоны', () => {
    expect(WORLD21_DUNGEONS).toHaveLength(5);
    expect(WORLD21_DUNGEONS.map((d) => [d.id, d.levelRange, d.bossId, d.floorBaseLevels])).toEqual([
      ['dungeon_ashfield', [4, 6], 'en_ash_keeper', [4, 5, 6]],
      ['dungeon_bunker', [7, 10], 'en_boss_psionic', [7, 8, 9]],
      ['dungeon_salt_mines', [16, 19], 'en_salt_baron', [14, 16, 18]],
      ['dungeon_factory', [24, 26], 'en_smelter', [22, 24, 25]],
      ['dungeon_abyss', [28, 30], 'en_helios_zero', [28, 29, 30]],
    ]);
    for (const d of WORLD21_DUNGEONS) {
      expect(d.floors).toBe(3);
      expect(d.roomsPerFloor).toBe(4);
      expect(WORLD21_ENEMY_BY_ID[d.bossId]?.boss).toBeTruthy();
      for (const e of d.enemyPool) expect(WORLD21_ENEMY_BY_ID[e]?.boss).toBeFalsy();
    }
  });
});

describe('#21 · предметы, серии и лавки', () => {
  it('52 новых + 26 старых = 78; серии 10×6; цены и выкуп 35%', () => {
    expect(WORLD21_ITEMS).toHaveLength(78);
    expect(new Set(WORLD21_ITEMS.map((i) => i.id)).size).toBe(78);
    expect(LEGACY_ITEMS).toHaveLength(26);
    expect(WORLD21_ITEMS.filter((i) => LEGACY_ITEMS.some((o) => o.id === i.id))).toHaveLength(26);
    expect(WORLD21_SERIES).toHaveLength(10);
    const seen = new Set<string>();
    for (const series of WORLD21_SERIES) {
      expect(series.itemIds).toHaveLength(6);
      for (const id of series.itemIds) {
        expect(seen.has(id), id).toBe(false);
        seen.add(id);
        expect(WORLD21_ITEM_BY_ID[id], id).toBeTruthy();
        // Новые вещи требуют уровень начала ряда; старые сохраняют прежние требования.
        if (!LEGACY_ITEMS.some((o) => o.id === id)) {
          expect(WORLD21_ITEM_BY_ID[id].requirements?.level).toBe(series.minLevel);
        }
      }
      const sum = series.itemIds.reduce((acc, id) => acc + WORLD21_ITEM_BY_ID[id].price, 0);
      expect(sum, series.title).toBe(series.priceSum);
    }
    expect(seen.size).toBe(60);
    // Старые цены не изменились
    expect(WORLD21_ITEM_BY_ID['w_rusty_pistol']?.price).toBe(10);
    expect(WORLD21_ITEM_BY_ID['w_psionic_mg']?.sellPrice).toBe(70);
    // Новые: выкуп floor(35%) целочисленно, включая 180 → 63
    for (const item of WORLD21_ITEMS.filter((i) => !LEGACY_ITEMS.some((o) => o.id === i.id))) {
      expect(item.sellPrice, item.id).toBe(Math.floor((item.price * 35) / 100));
      expect(item.icon).toBeUndefined();
    }
    expect(WORLD21_ITEM_BY_ID['gear_furnace_weapon']?.sellPrice).toBe(63);
  });

  it('серии по уровням и ассортимент лавок', () => {
    expect(worldSeriesForLevel(6)?.id).toBe('sborshchik');
    expect(worldSeriesForLevel(10)?.id).toBe('rassol');
    expect(worldSeriesForLevel(19)?.id).toBe('shlak');
    expect(worldSeriesForLevel(26)?.id).toBe('plavilshchik');
    expect(worldSeriesForLevel(30)?.id).toBe('gelios');
    expect(worldSeriesForLevel(31)).toBeUndefined();
    // Грэм и Левко на 10-м продают «Рассол»; на 19-м Шлак уже есть у Левко; на 20-м — у Левко и Ивы.
    for (const seller of ['npc_scavenger', 'npc_levko']) {
      expect(worldShopStock(seller, 10)).toContain('gear_brine_weapon');
    }
    expect(worldShopStock('npc_levko', 19)).toContain('gear_slag_weapon');
    expect(worldShopStock('npc_scavenger', 19)).not.toContain('gear_slag_weapon');
    expect(worldShopStock('npc_levko', 20)).toContain('gear_slag_weapon');
    expect(worldShopStock('npc_iva', 20)).toContain('gear_slag_weapon');
    expect(worldShopStock('npc_scavenger', 1)).toContain('w_rusty_pistol');
    expect(worldShopStock('npc_scavenger', 1)).not.toContain('gear_brine_weapon');
  expect(worldShopStock('npc_scavenger', 30)).toContain('gear_brine_weapon');
  expect(worldShopStock('npc_levko', 30)).toContain('gear_slag_weapon');
  // Патрульный револьвер — старая альтернатива из проекта; в v4 он должен быть у Грэма, а не пропадать.
  expect(worldShopStock('npc_scavenger', 1)).toContain('w_patrol_revolver');
    expect(worldShopStock('npc_iva', 30)).toContain('gear_sun_weapon');
    expect(WORLD21_SERIES_BY_ID['rassol'].sellers).toEqual(['npc_scavenger', 'npc_levko']);
  });
});

describe('#21 · NPC, задания и допуски', () => {
  it('13 NPC: 3 старых + 5 представителей + 5 местных; роли и локации', () => {
    expect(WORLD21_NPCS).toHaveLength(13);
    expect(LEGACY_NPCS).toHaveLength(8);
    const ids = WORLD21_NPCS.map((n) => n.id);
    for (const rep of FACTION_REPS) {
      expect(ids).toContain(rep.npcId);
      expect(WORLD21_NPC_BY_ID[rep.npcId]).toMatchObject({ locationId: rep.locationId, factionId: rep.factionId });
    }
    expect(WORLD21_NPCS.filter((n) => n.roles.includes('trader')).map((n) => n.id).sort()).toEqual(['npc_iva', 'npc_levko', 'npc_scavenger']);
    expect(WORLD21_NPC_BY_ID['npc_scavenger'].roles).toEqual(['trader', 'quest']);
    for (const npc of WORLD21_NPCS) {
      expect(WORLD21_LOCATION_BY_ID[npc.locationId]?.npcs, npc.id).toContain(npc.id);
    }
    expect(WORLD21_NPC_BY_ID['npc_rada']).toMatchObject({ locationId: 'loc_salt' });
    expect(WORLD21_NPC_BY_ID['npc_iva']).toMatchObject({ locationId: 'loc_kuznya' });
  });

  it('17 заданий: 6+6+5, старые ID, суммы наград, условия и уникальные объекты', () => {
    expect(WORLD21_QUESTS).toHaveLength(17);
    expect(WORLD21_QUESTS.map((q) => q.code)).toEqual(['О1', 'О2', 'О3', 'О4', 'О5', 'О6', 'С1', 'С2', 'С3', 'С4', 'С5', 'С6', 'К1', 'К2', 'К3', 'К4', 'К5']);
    expect(LEGACY_QUESTS).toHaveLength(3);
    expect(WORLD21_QUEST_BY_ID['qst_raiders']).toMatchObject({ npcId: 'npc_overseer', type: 'kill', target: 'en_raider', count: 3 });
    expect(WORLD21_QUEST_BY_ID['qst_serum']).toMatchObject({ type: 'fetch', target: 'q_serum' });
    expect(WORLD21_QUEST_BY_ID['qst_visit_medic']).toMatchObject({ type: 'visit', target: 'npc_medic', minLevel: 7 });
    expect(WORLD21_QUESTS.reduce((s, q) => s + q.rewards.exp, 0)).toBe(3870);
    expect(WORLD21_QUESTS.reduce((s, q) => s + q.rewards.gold, 0)).toBe(1364);
    for (const q of WORLD21_QUESTS) {
      expect(WORLD21_NPC_BY_ID[q.npcId], q.id).toBeTruthy();
      expect(WORLD21_LOCATION_BY_ID[WORLD21_NPC_BY_ID[q.npcId].locationId], q.id).toBeTruthy();
      if (q.type === 'kill') {
        expect(WORLD21_ENEMY_BY_ID[q.target!], q.id).toBeTruthy();
        expect(WORLD21_ENEMY_BY_ID[q.target!].boss, q.id).toBeFalsy();
      }
      if (q.type === 'fetch') expect(WORLD21_ITEM_BY_ID[q.target!], q.id).toBeTruthy();
      if (q.type === 'visit') expect(WORLD21_NPC_BY_ID[q.target!], q.id).toBeTruthy();
      if (q.type === 'inspect') {
        expect(q.objects?.length, q.id).toBe(q.count);
        for (const obj of q.objects ?? []) {
          expect(WORLD21_LOCATION_BY_ID[obj.locationId], `${q.id}: ${obj.id}`).toBeTruthy();
        }
      }
      if (q.type === 'post') {
        expect(q.actionLocationId, q.id).toBeTruthy();
        expect(q.grantsPermit, q.id).toBeTruthy();
        for (const loc of q.requiresVisited ?? []) expect(WORLD21_LOCATION_BY_ID[loc], `${q.id}: ${loc}`).toBeTruthy();
      }
    }
    const objectIds = WORLD21_QUESTS.flatMap((q) => q.objects ?? []).map((o) => o.id);
    expect(new Set(objectIds).size).toBe(objectIds.length);
    expect(WORLD21_QUEST_BY_ID['qst_water_seal']).toMatchObject({ grantsPermit: 'salt', actionLocationId: 'loc_dead_forest' });
    expect(WORLD21_QUEST_BY_ID['qst_cargo']).toMatchObject({ grantsPermit: 'kuznya', actionLocationId: 'loc_glass_waste' });
  });
});

describe('#21 · опыт и уровни v4', () => {
  it('пороги 1–29, сумма 37 930, максимум 30', () => {
    expect(WORLD21_MAX_LEVEL).toBe(30);
    expect([1, 2, 3, 9, 10, 19, 20, 29].map((l) => worldExpForLevel(l))).toEqual([180, 200, 275, 680, 720, 1620, 1680, 2960]);
    expect([1, 2, 3, 9, 10, 29].map((l) => worldK(l))).toEqual([4, 4, 5, 8, 8, 16]);
    let sum = 0;
    for (let l = 1; l < WORLD21_MAX_LEVEL; l++) sum += worldExpForLevel(l);
    expect(sum).toBe(37930);
    expect(worldEnemyRewards(1)).toEqual({ exp: 45, gold: 12 });
    expect(worldEnemyRewards(29)).toEqual({ exp: 185, gold: 68 });
    expect(worldBossRewards(10)).toEqual({ exp: 360, gold: 90 });
  });

  it('applyXp для v4: перенос остатка, 30-й максимум, старые схемы не затронуты', () => {
    let state = createWorldInitialState('Опыт', 0, 1, 7);
    expect(state.version).toBe(4);
    state = applyXp(state, 179).state;
    expect(state.character).toMatchObject({ level: 1, exp: 179 });
    state = applyXp(state, 1).state;
    expect(state.character).toMatchObject({ level: 2, exp: 0, freePoints: 5 });
    state = applyXp(state, 199).state;
    expect(state.character).toMatchObject({ level: 2, exp: 199 });
    state = applyXp(state, 100000).state;
    expect(state.character.level).toBe(30);
    expect(state.character.exp).toBe(0);
    // v3-герой сохраняет старую шкалу и максимум 20
    const v3 = atLevel(createWorldInitialState('Старый', 0, 1, 8), 1);
    const oldState = { ...v3, version: 3, world: undefined, pendingRewards: undefined };
    expect(applyXp(oldState, 100).state.character.level).toBe(2);
    expect(applyXp(atLevel(oldState, 20), 99999).state.character.level).toBe(20);
  });
});

describe('#21 · старт, дороги, встречи и бой', () => {
  it('новая игра v4: нейтрал, Убежище, встреча с рейдером 1-го уровня', () => {
    const state = createWorldInitialState('Новичок', 0, 1234, 99);
    expect(state).toMatchObject({ version: 4, locationId: 'loc_shelter12', gold: 40, pendingRewards: [] });
    expect(state.character).toMatchObject({ level: 1, faction: null, hasSworn: false, hp: 76, spirit: 30 });
    expect(state.world).toMatchObject({ schema: 1, seed: 99, permits: [], visited: ['loc_shelter12'] });
    const cards = state.world!.encounters['loc_shelter12'];
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ species: 'en_raider', nodeId: 'loc_shelter12', level: 1 });
  });

  it('Свалка: пока герой 1-го уровня, крыса гарантированно 1-го уровня; остальные в диапазоне', () => {
    let state = createWorldInitialState('Крыса', 0, 1, 5);
    state = worldArrive(at(state, 'loc_dump'), 'loc_dump');
    const cards = state.world!.encounters['loc_dump'];
    expect(cards.map((c) => c.species)).toEqual(['en_rad_rat', 'en_raider', 'en_drone_guard']);
    expect(cards.find((c) => c.species === 'en_rad_rat')?.level).toBe(1);
    for (const c of cards) expect(c.level).toBeGreaterThanOrEqual(1);
    // На 5-м уровне новая карточка крысы уже не обязана быть 1-й
    const high = atLevel(state, 5);
    const regen = worldRegenerateEncounter(high, 'enc_dump_rad_rat_1');
    const newRat = regen.world!.encounters['loc_dump'].find((c) => c.species === 'en_rad_rat')!;
    expect(newRat.id).not.toBe('enc_dump_rad_rat_1');
    expect(newRat.level).toBeGreaterThanOrEqual(1);
    expect(newRat.level).toBeLessThanOrEqual(5);
  });

  it('дороги: условия вперёд, свободный возврат, таймеры и посещение', () => {
    let state = createWorldInitialState('Путник', 0, 1000, 11);
    expect(worldTravelError(state, 'loc_salt')).toMatch(/не является соседней/);
    expect(startWorldTravel(state, 'loc_dump', 1000).travel?.endsAt).toBe(11000);
    state = startWorldTravel(state, 'loc_dump', 1000);
    expect(worldTravelError(state, 'loc_old_city_ruins')).toMatch(/уже идёт/);
    expect(resolveWorldTravel(state, 10999).arrived).toBe(false);
    const arrival = resolveWorldTravel(state, 11000);
    expect(arrival.arrived).toBe(true);
    expect(arrival.state.locationId).toBe('loc_dump');
    expect(arrival.state.travel).toBeNull();
    expect(arrival.state.world!.visited).toEqual(['loc_shelter12', 'loc_dump']);
    expect(arrival.state.world!.encounters['loc_dump']).toHaveLength(3);
    // Без печати и уровня в Соль не пускают
    const atForest = at(state, 'loc_dead_forest');
    expect(worldTravelError(atForest, 'loc_salt_tract')).toMatch(/допуск Соли/);
    expect(worldTravelError(atForest, 'loc_salt_tract')).toMatch(/уровень 10/);
    const allowed = atLevel(withPermits(atForest, ['salt']), 10);
    expect(worldTravelError(allowed, 'loc_salt_tract')).toBeNull();
    expect(startWorldTravel(allowed, 'loc_salt_tract', 0).travel?.toId).toBe('loc_salt_tract');
    // Обратно из Соляного тракта — свободно, даже без допуска
    const back = at(state, 'loc_salt_tract');
    expect(worldTravelError(back, 'loc_dead_forest')).toBeNull();
    // В Кузню — оба допуска и 20-й уровень
    const glass = at(state, 'loc_glass_waste');
    expect(worldTravelError(glass, 'loc_slag_hills')).toMatch(/допуск Соли/);
    const glass20 = atLevel(withPermits(glass, ['salt']), 20);
    expect(worldTravelError(glass20, 'loc_slag_hills')).toMatch(/допуск Кузни/);
    const both = atLevel(withPermits(glass, ['salt', 'kuznya']), 20);
    expect(worldTravelError(both, 'loc_slag_hills')).toBeNull();
  });

  it('карточка заменяется после исхода, повторный ID ничего не меняет', () => {
    let state = createWorldInitialState('Бой', 0, 1, 21);
    const cards = state.world!.encounters['loc_shelter12'];
    const id = cards[0].id;
    expect(worldFindEncounter(state, id)?.encounter.level).toBe(1);
    const battle = createWorldEncounterBattle(state, id, 123);
    expect(battle).toMatchObject({ enemyId: 'en_raider', encounterId: id });
    expect(battle.enemy).toMatchObject({ level: 1, maxHp: scaleWorldEnemy('en_raider', 1).maxHp });
    expect(battle.rewards).toEqual({ exp: 45, gold: 12, itemId: 'h_dust_helmet' });
    expect(battle.player.abilities).toEqual([]);
    expect(battle.playerCombos).toEqual([]);
    const after = worldRegenerateEncounter(state, id);
    expect(worldFindEncounter(after, id)).toBeUndefined();
    expect(after.world!.encounters['loc_shelter12']).toHaveLength(1);
    expect(after.world!.encounters['loc_shelter12'][0].id).not.toBe(id);
    expect(after.world!.encounters['loc_shelter12'][0]).toMatchObject({ species: 'en_raider', level: 1 });
    expect(worldRegenerateEncounter(after, id)).toBe(after);
  });

  it('сбойная карточка не создаёт бой; ensure идемпотентен', () => {
    let state = createWorldInitialState('Ошибка', 0, 1, 31);
    expect(() => createWorldEncounterBattle(state, 'enc_unknown', 1)).toThrow(/не найдена/);
    const again = worldEnsureEncounters(state, 'loc_shelter12');
    expect(again).toBe(state);
  });
});
