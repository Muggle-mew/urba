// task-28: РІРѕСЃРїСЂРѕРёР·РІРѕРґРёРјРѕРµ РёСЃСЃР»РµРґРѕРІР°РЅРёРµ Р±Р°Р»Р°РЅСЃР° v4 РїРѕРґ РѕРґРЅСѓ Р·РѕРЅСѓ (E-РѕР±С‹С‡РЅС‹Рµ, B-РєРѕРЅС‚СЂРѕР»СЊ, Р±РѕСЃСЃС‹, РїРѕРґР·РµРјРµР»СЊСЏ, РѕСЂСѓР¶РёРµ, smoke v2/v3).
// РўРѕР»СЊРєРѕ С‡С‚РµРЅРёРµ РґР°РЅРЅС‹С… Рё РІС‹Р·РѕРІС‹ РґРІРёР¶РєР°; РЅРёРєР°РєРёРµ РїСЂР°РІРёР»Р°/С‡РёСЃР»Р° Р·РґРµСЃСЊ РЅРµ РјРµРЅСЏСЋС‚СЃСЏ.
// Р—Р°РїСѓСЃРє: node scripts/run-one-zone-balance-research.mjs --suite e,b,bosses --seeds 200 --out .tmp/balance.json
// Р’СЃРµ seed'С‹ С„РёРєСЃРёСЂРѕРІР°РЅС‹; --seed-start Р·Р°РґР°С‘С‚ РґРёР°РїР°Р·РѕРЅ (1 = РєР°Р»РёР±СЂРѕРІРєР°; 3001/1001 = holdout).
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import {
  BALANCE,
  WORLD21_DUNGEONS,
  WORLD21_DUNGEON_BY_ID,
  WORLD21_ENCOUNTER_TABLES,
  WORLD21_ENEMY_BY_ID,
  WORLD21_ORDINARY_SPECIES,
} from '../packages/shared/src/index.ts';
import {
  applyDungeonDefeatWithXp,
  createBattle,
  createInitialState,
  createRng,
  createStageAInitialState,
  createWorldDungeonBattle,
  recalcDerived,
  resolveTurn,
  scaleWorldEnemy,
  worldAdvanceRoom,
  worldApplyVictoryRewards,
  worldCanDropRewardItem,
  worldCurrentRoom,
  worldEnterDungeon,
  worldMarkRoomResolved,
  worldOnEnemyKilled,
  worldResolveChest,
  worldResolveHazard,
  worldResolveRest,
} from '../packages/engine/src/index.ts';
import {
  alignHeroBuild,
  makeHero,
  setTactic,
  simulateFight,
  simulateWeapons,
  verifyXp,
} from './world21-simulation.ts';

export type Kit = 'series' | 'prev' | 'mixed' | 'old';
export type Tactic = 'smart' | 'fixed' | 'fixedAttack' | 'fixedDefense';
export type Mode = 'E' | 'B';

export interface ResearchOptions {
  suite: string[];
  seeds: number;
  seedStart: number;
  kits: Kit[];
  tactics: Tactic[];
  species?: string[];
  levels?: number[];
  levelsMode?: 'actual' | 'all';
  bossSeeds?: number;
  dungeonSeeds?: number;
  dungeonPolicy?: 'full' | 'none';
  weaponSeeds?: number;
  counterfactual?: boolean;
  primaryTactic?: Tactic;
  out?: string;
  quiet?: boolean;
}

const KIT_IDS: Kit[] = ['series', 'prev', 'mixed', 'old'];
const TACTICS: Tactic[] = ['smart', 'fixed', 'fixedAttack', 'fixedDefense'];
const SEED_START_BOSS = 1;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
function pct(part: number, total: number): number {
  return total === 0 ? 0 : (part / total) * 100;
}
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** Р РµР°Р»СЊРЅС‹Рµ СЏС‡РµР№РєРё СЂР°РІРЅРѕРіРѕ Р±РѕСЏ РёР· С‚Р°Р±Р»РёС† РІСЃС‚СЂРµС‡ v4 (fixedLevel / levelOneWhileHeroFirst / baseLevelВ±2). */
export function actualCells(): { species: string; levels: number[] }[] {
  const map = new Map<string, Set<number>>();
  for (const table of WORLD21_ENCOUNTER_TABLES) {
    for (const row of table.rows) {
      const set = map.get(row.species) ?? new Set<number>();
      if (row.fixedLevel !== undefined) {
        set.add(row.fixedLevel);
      } else {
        if (row.levelOneWhileHeroFirst) set.add(1);
        const lo = Math.max(1, row.baseLevel - 2);
        const hi = Math.min(30, row.baseLevel + 2);
        for (let level = lo; level <= hi; level++) set.add(level);
      }
      map.set(row.species, set);
    }
  }
  return [...map.entries()]
    .map(([species, set]) => ({ species, levels: [...set].sort((a, b) => a - b) }))
    .sort((a, b) => a.species.localeCompare(b.species));
}

export function syntheticCells(): { species: string; levels: number[] }[] {
  return WORLD21_ORDINARY_SPECIES.map((enemy) => ({
    species: enemy.id,
    levels: Array.from({ length: 30 }, (_, index) => index + 1),
  }));
}

export interface ERow {
  species: string;
  enemyName: string;
  level: number;
  kit: Kit;
  tactic: Tactic;
  mode: Mode;
  seeds: number;
  seedStart: number;
  wins: number;
  defeats: number;
  draws: number;
  winPct: number;
  avgTurns: number;
  medianTurns: number;
  avgHpAfterWinPct: number;
  avgHpAfterAllPct: number;
  drawsPct: number;
}

function emptyStats() {
  return { wins: 0, defeats: 0, draws: 0, turns: 0, hpWin: 0, hpAll: 0, lengths: [] as number[] };
}

/** E: РіРµСЂРѕР№ СѓСЂРѕРІРЅСЏ L СЃ РєРѕРјРїР»РµРєС‚РѕРј, РІСЂР°Рі scaleWorldEnemy(species, L). B: РіРµСЂРѕСЋ РєРѕРїРёСЂСѓСЋС‚СЃСЏ Р±РѕРµРІС‹Рµ РїР°СЂР°РјРµС‚СЂС‹ РІСЂР°РіР°. */
export function runEOrB(options: ResearchOptions, mode: Mode): ERow[] {
  const cells = (options.levelsMode === 'all' ? syntheticCells() : actualCells())
    .filter((cell) => !options.species || options.species.includes(cell.species))
    .map((cell) => ({
      species: cell.species,
      levels: (options.levels ? cell.levels.filter((level) => options.levels!.includes(level)) : cell.levels),
    }))
    .filter((cell) => cell.levels.length > 0);
  const rows: ERow[] = [];
  // B РЅРµ Р·Р°РІРёСЃРёС‚ РѕС‚ РєРѕРјРїР»РµРєС‚Р° РіРµСЂРѕСЏ (РіРµСЂРѕР№ РїРѕР»СѓС‡Р°РµС‚ Р±РѕРµРІС‹Рµ РїР°СЂР°РјРµС‚СЂС‹ РІСЂР°РіР°), РЅРѕ СѓСЂРѕРІРµРЅСЊ/РіРµСЂРѕР№ РЅСѓР¶РµРЅ РґР»СЏ createBattle.
  const kits: Kit[] = mode === 'B' ? ['series'] : options.kits;
  for (const cell of cells) {
    const enemyName = WORLD21_ENEMY_BY_ID[cell.species]?.name ?? cell.species;
    for (const level of cell.levels) {
      const enemy = scaleWorldEnemy(cell.species, level);
      for (const kit of kits) {
        let hero;
        try {
          hero = makeHero(level, kit, 'loc_shelter12');
        } catch {
          continue; // РЅР°РїСЂРёРјРµСЂ, mixed/old РЅР° 1-Рј СѓСЂРѕРІРЅРµ С‚СЂРµР±СѓСЋС‚ В«РђРІС‚РѕРјР°С‚ +1В» (СѓСЂРѕРІРµРЅСЊ 2)
        }
        for (const tactic of options.tactics) {
          setTactic(tactic);
          const stats = emptyStats();
          for (let i = 0; i < options.seeds; i++) {
            const seed = options.seedStart + i;
            let battle = createBattle(hero, cell.species, seed, { enemy, rewards: enemy.rewards, rules: 'v4' });
            if (mode === 'B') {
              battle = {
                ...battle,
                player: {
                  ...structuredClone(battle.enemy),
                  name: battle.player.name,
                  abilities: battle.player.abilities,
                },
              };
            }
            const res = simulateFight(battle, seed);
            stats.lengths.push(res.turns);
            stats.turns += res.turns;
            stats.hpAll += res.hpAfter / res.maxHpAfter * 100;
            if (res.battle.status === 'victory') {
              stats.wins += 1;
              stats.hpWin += res.hpAfter / res.maxHpAfter * 100;
            } else if (res.battle.status === 'draw') {
              stats.draws += 1;
            } else {
              stats.defeats += 1;
            }
          }
          rows.push({
            species: cell.species,
            enemyName,
            level,
            kit,
            tactic,
            mode,
            seeds: options.seeds,
            seedStart: options.seedStart,
            wins: stats.wins,
            defeats: stats.defeats,
            draws: stats.draws,
            winPct: round1(pct(stats.wins, options.seeds)),
            avgTurns: round1(stats.turns / options.seeds),
            medianTurns: round1(median(stats.lengths)),
            avgHpAfterWinPct: stats.wins ? round1(stats.hpWin / stats.wins) : 0,
            avgHpAfterAllPct: round1(stats.hpAll / options.seeds),
            drawsPct: round1(pct(stats.draws, options.seeds)),
          });
        }
      }
    }
  }
  return rows;
}

export interface BossRow {
  dungeonId: string;
  dungeonName: string;
  bossId: string;
  bossName: string;
  heroLevel: number;
  levelKind: 'min' | 'boss';
  kit: Kit;
  tactic: Tactic;
  seeds: number;
  seedStart: number;
  wins: number;
  defeats: number;
  draws: number;
  winPct: number;
  avgTurns: number;
  avgTurnsWins: number;
  avgHpAfterWinPct: number;
  phase2TriggeredPct: number;
  noPhaseWinPct?: number;
  deltaWinPct?: number;
}

export function runBosses(options: ResearchOptions): BossRow[] {
  const seeds = options.bossSeeds ?? options.seeds;
  const rows: BossRow[] = [];
  for (const dungeon of WORLD21_DUNGEONS) {
    const levels: { heroLevel: number; levelKind: 'min' | 'boss' }[] = [
      { heroLevel: dungeon.levelRange[0], levelKind: 'min' },
      { heroLevel: dungeon.levelRange[1], levelKind: 'boss' },
    ];
    for (const { heroLevel, levelKind } of levels) {
      for (const kit of options.kits) {
        let hero;
        try {
          hero = makeHero(heroLevel, kit, dungeon.locationId);
        } catch {
          continue;
        }
        for (const tactic of options.tactics) {
          setTactic(tactic);
          const stats = emptyStats();
          let winsTurns = 0;
          let phase2 = 0;
          let noPhaseWins = 0;
          for (let i = 0; i < seeds; i++) {
            const seed = SEED_START_BOSS + options.seedStart - 1 + i;
            let state = worldEnterDungeon(hero, dungeon.id, 900000 + seed, 0);
            state = { ...state, dungeon: { ...state.dungeon!, floor: 2, roomIndex: 3 } };
            const battle = createWorldDungeonBattle(state, seed);
            const res = simulateFight(battle, seed);
            stats.lengths.push(res.turns);
            stats.turns += res.turns;
            stats.hpAll += res.hpAfter / res.maxHpAfter * 100;
            if (res.phase2Triggered) phase2 += 1;
            if (res.battle.status === 'victory') {
              stats.wins += 1;
              winsTurns += res.turns;
              stats.hpWin += res.hpAfter / res.maxHpAfter * 100;
            } else if (res.battle.status === 'draw') {
              stats.draws += 1;
            } else {
              stats.defeats += 1;
            }
            if (options.counterfactual) {
              // simulateFight РєРѕРЅС‚СЂС„Р°РєС‚РЅРѕ СѓР±РёСЂР°РµС‚ С„Р°Р·Сѓ 2 (С‚Р° Р¶Рµ seed); РЅСѓР¶РЅРѕ РЅРѕРІРѕРµ СЃРѕСЃС‚РѕСЏРЅРёРµ Р±РѕСЏ.
              const noPhase = simulateFight(battle, seed, true);
              if (noPhase.battle.status === 'victory') noPhaseWins += 1;
            }
          }
          const winPct = round1(pct(stats.wins, seeds));
          rows.push({
            dungeonId: dungeon.id,
            dungeonName: dungeon.name,
            bossId: dungeon.bossId,
            bossName: WORLD21_ENEMY_BY_ID[dungeon.bossId]?.name ?? dungeon.bossId,
            heroLevel,
            levelKind,
            kit,
            tactic,
            seeds,
            seedStart: options.seedStart,
            wins: stats.wins,
            defeats: stats.defeats,
            draws: stats.draws,
            winPct,
            avgTurns: round1(stats.turns / seeds),
            avgTurnsWins: stats.wins ? round1(winsTurns / stats.wins) : 0,
            avgHpAfterWinPct: stats.wins ? round1(stats.hpWin / stats.wins) : 0,
            phase2TriggeredPct: round1(pct(phase2, seeds)),
            ...(options.counterfactual
              ? { noPhaseWinPct: round1(pct(noPhaseWins, seeds)), deltaWinPct: round2(winPct - pct(noPhaseWins, seeds)) }
              : {}),
          });
        }
      }
    }
  }
  return rows;
}

export interface DungeonRow {
  dungeonId: string;
  dungeonName: string;
  level: number;
  kit: Kit;
  tactic: Tactic;
  seeds: number;
  seedStart: number;
  policy: 'full' | 'none';
  clearedPct: number;
  reachedBossPct: number;
  attemptsAvg: number;
  defeatsAvg: number;
  defeatsAtBossAvg: number;
  defeatsBeforeBossAvg: number;
  timeAvgSec: number;
  timeMedianSec: number;
  turnsAvg: number;
  levelEndAvg: number;
  goldEndAvg: number;
  avgHpAfterClearPct: number;
  stalled: number;
}

function mixSeed(a: number, b: number, salt: number): number {
  let h = (Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * РџРѕС…РѕРґ СЃ СЂРµС‚СЂР°СЏРјРё (task-26 + task-28): РїРѕСЂР°Р¶РµРЅРёРµ РІ РїРѕРґР·РµРјРµР»СЊРµ РЅРµ РІС‹РєРёРґС‹РІР°РµС‚ РёР· РїРѕС…РѕРґР°,
 * РєРѕРјРЅР°С‚Р° РЅРµ Р·Р°РєСЂС‹РІР°РµС‚СЃСЏ, HP = 25%, РѕРїС‹С‚ = 10%; РјРѕР¶РЅРѕ РїРѕРІС‚РѕСЂСЏС‚СЊ С‚РѕРіРѕ Р¶Рµ РїСЂРѕС‚РёРІРЅРёРєР°.
 * РџРѕР»РёС‚РёРєР° РІРѕСЃСЃС‚Р°РЅРѕРІР»РµРЅРёСЏ:
 *   full вЂ” РїРµСЂРµРґ РєР°Р¶РґРѕР№ РїРѕРїС‹С‚РєРѕР№ Р¶РґС‘Рј РІРѕСЃСЃС‚Р°РЅРѕРІР»РµРЅРёСЏ РґРѕ РїРѕР»РЅРѕРіРѕ HP (1 HP Р·Р° 5 СЃ; РІРЅРµ Р±РѕСЏ);
 *   none вЂ” РЅРµ Р¶РґС‘Рј, РїРѕРІС‚РѕСЂСЏРµРј СЃ С‚РµРєСѓС‰РёРј HP (РїРѕСЃР»Рµ РїРѕСЂР°Р¶РµРЅРёСЏ 25%).
 * Р’СЂРµРјСЏ = С…РѕРґС‹Г—5 СЃ + РѕР¶РёРґР°РЅРёРµ РІРѕСЃСЃС‚Р°РЅРѕРІР»РµРЅРёСЏ; РЅРµР±РѕРµРІС‹Рµ РєРѕРјРЅР°С‚С‹ Рё РїРµСЂРµС…РѕРґС‹ РЅРµ СѓС‡РёС‚С‹РІР°СЋС‚СЃСЏ.
 * РџРѕРїС‹С‚РєР° РѕРіСЂР°РЅРёС‡РµРЅР° 100 РЅР° РєРѕРјРЅР°С‚Сѓ (РёРЅР°С‡Рµ p=0,5% РґР°С‘С‚ СЃРѕС‚РЅРё Р±РѕС‘РІ); stalled вЂ” РЅРµ СѓР»РѕР¶РёР»РёСЃСЊ.
 */
export function runDungeons(options: ResearchOptions): DungeonRow[] {
  const seeds = options.dungeonSeeds ?? options.seeds;
  const policy = options.dungeonPolicy ?? 'full';
  const SEC_PER_TURN = 5;
  const SEC_PER_HP = BALANCE.recovery.intervalMs / 1000 / BALANCE.recovery.hpPerTick;
  const MAX_ATTEMPTS_PER_ROOM = 100;
  const rows: DungeonRow[] = [];
  for (const dungeon of WORLD21_DUNGEONS) {
    for (const level of [dungeon.levelRange[0], dungeon.levelRange[1]]) {
      for (const kit of options.kits) {
        for (const tactic of options.tactics) {
          setTactic(tactic);
          let cleared = 0;
          let reached = 0;
          let attemptsTotal = 0;
          let defeatsTotal = 0;
          let atBossTotal = 0;
          let beforeBossTotal = 0;
          let turnsTotal = 0;
          let timeTotal = 0;
          let levelTotal = 0;
          let goldTotal = 0;
          let hpAfterTotal = 0;
          let clearedCount = 0;
          let stalled = 0;
          const runTimes: number[] = [];
          for (let i = 0; i < seeds; i++) {
            const seed = options.seedStart + i;
            let state = makeHero(level, kit, dungeon.locationId);
            state = worldEnterDungeon(state, dungeon.id, seed, 0);
            let ordinal = 0;
            let outcome: 'cleared' | 'stalled' = 'stalled';
            let reachedThis = false;
            let attempts = 0;
            let defeats = 0;
            let atBoss = 0;
            let beforeBoss = 0;
            let turns = 0;
            let timeSec = 0;
            for (let guard = 0; guard < 40; guard++) {
              if (!state.dungeon) break;
              const room = worldCurrentRoom(state);
              if (!room) break;
              if (room.kind === 'combat' || room.kind === 'boss') {
                const isBoss = room.kind === 'boss';
                if (isBoss) {
                  reachedThis = true;
                }
                let roomWon = false;
                for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_ROOM; attempt++) {
                  attempts += 1;
                  if (policy === 'full') {
                    const derived = recalcDerived(state.character, state.equipment);
                    const missing = Math.max(0, derived.maxHp - state.character.hp);
                    if (missing > 0) {
                      timeSec += missing * SEC_PER_HP;
                      state = { ...state, character: { ...state.character, hp: derived.maxHp } };
                    }
                  }
                  const battleSeed = mixSeed(seed, ordinal * 1000 + attempt, 1);
                  const battle = createWorldDungeonBattle(state, battleSeed);
                  const res = simulateFight(battle, battleSeed);
                  turns += res.turns;
                  timeSec += res.turns * SEC_PER_TURN;
                  state = {
                    ...state,
                    character: {
                      ...state.character,
                      hp: Math.max(0, res.battle.player.hp),
                      spirit: res.battle.player.spirit,
                      hpUpdatedAt: 0,
                    },
                  };
                  if (res.battle.status === 'victory') {
                    const applied = worldApplyVictoryRewards(state, res.battle, {
                      canDropItem: (s, itemId) => worldCanDropRewardItem(s, itemId),
                    });
                    state = alignHeroBuild(applied.state);
                    state = worldOnEnemyKilled(state, res.battle.enemyId, undefined);
                    state = worldMarkRoomResolved(state);
                    roomWon = true;
                    break;
                  }
                  if (res.battle.status === 'defeat') {
                    defeats += 1;
                    if (isBoss) atBoss += 1;
                    else beforeBoss += 1;
                    const defeated = applyDungeonDefeatWithXp(state, res.battle.rewards.exp, 0);
                    state = alignHeroBuild(defeated.state);
                  }
                  // РќРёС‡СЊСЏ РЅРµ Р·Р°РєСЂС‹РІР°РµС‚ РєРѕРјРЅР°С‚Сѓ Рё РЅРµ РґР°С‘С‚ РѕРїС‹С‚Р°; РїСЂРѕР±СѓРµРј РµС‰С‘ СЂР°Р·.
                }
                if (!roomWon) {
                  outcome = 'stalled';
                  break;
                }
              } else if (room.kind === 'chest') {
                state = worldResolveChest(state, createRng(mixSeed(seed, ordinal, 2))).state;
              } else if (room.kind === 'hazard') {
                state = worldResolveHazard(state, createRng(mixSeed(seed, ordinal, 3))).state;
              } else {
                state = worldResolveRest(state).state;
              }
              const adv = worldAdvanceRoom(state);
              if (!adv.ok) break;
              state = adv.state;
              if (adv.completed) {
                outcome = 'cleared';
                break;
              }
              ordinal += 1;
            }
            attemptsTotal += attempts;
            defeatsTotal += defeats;
            atBossTotal += atBoss;
            beforeBossTotal += beforeBoss;
            turnsTotal += turns;
            timeTotal += timeSec;
            runTimes.push(timeSec);
            levelTotal += state.character.level;
            goldTotal += state.gold;
            if (reachedThis) reached += 1;
            if (outcome === 'cleared') {
              cleared += 1;
              clearedCount += 1;
              const derived = recalcDerived(state.character, state.equipment);
              hpAfterTotal += derived.maxHp > 0 ? state.character.hp / derived.maxHp * 100 : 0;
            } else {
              stalled += 1;
              if (!reachedThis) {
                // РЅРµ РґРѕС€С‘Р» РґРѕ Р±РѕСЃСЃР° вЂ” СЌС‚Рѕ С‚РѕР¶Рµ stalled; РѕС‚РґРµР»СЊРЅРѕРіРѕ СЃС‡С‘С‚С‡РёРєР° РЅРµС‚
              }
            }
          }
          rows.push({
            dungeonId: dungeon.id,
            dungeonName: dungeon.name,
            level,
            kit,
            tactic,
            seeds,
            seedStart: options.seedStart,
            policy,
            clearedPct: round1(pct(cleared, seeds)),
            reachedBossPct: round1(pct(reached, seeds)),
            attemptsAvg: round1(attemptsTotal / seeds),
            defeatsAvg: round1(defeatsTotal / seeds),
            defeatsAtBossAvg: round1(atBossTotal / seeds),
            defeatsBeforeBossAvg: round1(beforeBossTotal / seeds),
            timeAvgSec: round1(timeTotal / seeds),
            timeMedianSec: round1(median(runTimes)),
            turnsAvg: round1(turnsTotal / seeds),
            levelEndAvg: round1(levelTotal / seeds),
            goldEndAvg: round1(goldTotal / seeds),
            avgHpAfterClearPct: clearedCount ? round1(hpAfterTotal / clearedCount) : 0,
            stalled,
          });
        }
      }
    }
  }
  return rows;
}

export interface AcceptanceIssue {
  key: string;
  species?: string;
  boss?: string;
  level?: number;
  heroLevel?: number;
  kit?: string;
  tactic?: string;
  winPct: number;
  expected: string;
}

export interface Acceptance {
  e: { checked: number; passed: number; issues: AcceptanceIssue[] };
  eOther: { checked: number; passed: number; issues: AcceptanceIssue[] };
  b: { checked: number; passed: number; issues: AcceptanceIssue[] };
  bosses: { checked: number; passed: number; issues: AcceptanceIssue[] };
}

/** РџСЂРѕРІРµСЂРєР° С†РµР»РµР№ Р°РІС‚РѕСЂР° (02.01.2027) РїРѕ РѕСЃРЅРѕРІРЅРѕРјСѓ РєРѕРјРїР»РµРєС‚Сѓ В«СЃРµСЂРёСЏВ» Рё РѕСЃРЅРѕРІРЅРѕР№ С‚Р°РєС‚РёРєРµ. */
export function evaluateAcceptance(
  eRows: ERow[],
  bRows: ERow[],
  bossRows: BossRow[],
  primaryTactic: Tactic,
): Acceptance {
  const issues: Acceptance['e'] = { checked: 0, passed: 0, issues: [] };
  const otherAcc: Acceptance['eOther'] = { checked: 0, passed: 0, issues: [] };
  const series = eRows.filter((row) => row.tactic === primaryTactic && row.mode === 'E');
  for (const row of series) {
    if (row.kit === 'series') {
      const expected = row.level <= 3 ? '55вЂ“80%' : '40вЂ“58%';
      const ok = row.level <= 3 ? row.winPct >= 55 && row.winPct <= 80 : row.winPct >= 40 && row.winPct <= 58;
      issues.checked += 1;
      if (ok && row.drawsPct <= 2) issues.passed += 1;
      else issues.issues.push({ key: 'E', species: row.species, level: row.level, kit: row.kit, tactic: row.tactic, winPct: row.winPct, expected });
    } else {
      const ok = row.winPct >= 30 && row.winPct <= 65 && row.winPct > 0 && row.winPct < 100 && row.drawsPct <= 2;
      otherAcc.checked += 1;
      if (ok) otherAcc.passed += 1;
      else otherAcc.issues.push({ key: 'E-other', species: row.species, level: row.level, kit: row.kit, tactic: row.tactic, winPct: row.winPct, expected: '30вЂ“65%' });
    }
  }
  const bAcc: Acceptance['b'] = { checked: 0, passed: 0, issues: [] };
  for (const row of bRows.filter((row) => row.tactic === primaryTactic && row.mode === 'B')) {
    // B вЂ” РєРѕРЅС‚СЂРѕР»СЊ: РЅРµ РґРѕРїСѓСЃРєР°РµРј 0% Рё 100% Рё 60-С…РѕРґРѕРІС‹С… РЅРёС‡СЊРёС…; С†РµР»СЊ РїРѕ B РЅРµ Р·Р°РґР°РЅР°.
    const ok = row.winPct > 0 && row.winPct < 100 && row.drawsPct <= 5;
    bAcc.checked += 1;
    if (ok) bAcc.passed += 1;
    else bAcc.issues.push({ key: 'B-control', species: row.species, level: row.level, kit: row.kit, tactic: row.tactic, winPct: row.winPct, expected: '>0%, <100%, РЅРёС‡СЊРё в‰¤5%' });
  }
  const bossAcc: Acceptance['bosses'] = { checked: 0, passed: 0, issues: [] };
  for (const row of bossRows.filter((row) => row.tactic === primaryTactic && row.kit === 'series')) {
    const early = row.dungeonId === 'dungeon_ashfield' || row.dungeonId === 'dungeon_bunker';
    // Р РµС€РµРЅРёРµ 02.01.2027: РґР»СЏ СЂР°РЅРЅРёС… 6/10 С†РµР»СЊ 40вЂ“58% Р·Р°РґР°РЅР° РЅР° СЃРІРѕС‘Рј СѓСЂРѕРІРЅРµ; РјРёРЅРёРјР°Р»СЊРЅС‹Р№ СѓСЂРѕРІРµРЅСЊ вЂ” СЃРїСЂР°РІРѕС‡РЅРѕ.
    if (early && row.levelKind === 'min') continue;
    const expected = early ? '40вЂ“58%' : row.levelKind === 'boss' ? '40вЂ“58%' : '15вЂ“35%';
    const ok = early ? row.winPct >= 40 && row.winPct <= 58 : row.levelKind === 'boss' ? row.winPct >= 40 && row.winPct <= 58 : row.winPct >= 15 && row.winPct <= 35;
    bossAcc.checked += 1;
    if (ok && row.draws / row.seeds * 100 <= 2) bossAcc.passed += 1;
    else bossAcc.issues.push({ key: 'boss', boss: row.bossId, heroLevel: row.heroLevel, kit: row.kit, tactic: row.tactic, winPct: row.winPct, expected });
  }
  return { e: issues, eOther: otherAcc, b: bAcc, bosses: bossAcc };
}

/** v2/v3 smoke: РґРІРёР¶РѕРє СЂР°Р±РѕС‚Р°РµС‚ РїРѕСЃР»Рµ РїСЂР°РІРѕРє, Р±РѕР№ РЅРµ РїР°РґР°РµС‚, XP-РјРѕРґРµР»СЊ РЅРµ РёР·РјРµРЅРёР»Р°СЃСЊ. */
export function runSmoke(options: ResearchOptions) {
  const seeds = Math.min(options.seeds, 300);
  const v2 = { wins: 0, draws: 0, defects: 0 };
  const game2 = createInitialState('rusted', 'РЎРјРѕСѓРє', 0, 0);
  for (let seed = 1; seed <= seeds; seed++) {
    let battle = createBattle(game2, 'en_raider', seed);
    const rng = createRng(seed);
    while (battle.status === 'ongoing') {
      battle = resolveTurn(battle, { attackZones: [2], defenseZones: [2] }, rng);
    }
    if (battle.status === 'victory') v2.wins += 1;
    if (battle.status === 'draw') v2.draws += 1;
  }
  const v3 = { wins: 0, draws: 0, hp: 0, maxHp: 0 };
  const game3 = createStageAInitialState('РЎРјРѕСѓРє', 0, 0);
  for (let seed = 1; seed <= seeds; seed++) {
    let battle = createBattle(game3, 'en_raider', seed);
    const rng = createRng(seed);
    while (battle.status === 'ongoing') {
      battle = resolveTurn(battle, { attackZones: [2], defenseZones: [2] }, rng);
    }
    if (battle.status === 'victory') v3.wins += 1;
    if (battle.status === 'draw') v3.draws += 1;
    v3.hp += battle.player.hp;
    v3.maxHp += battle.player.maxHp;
  }
  const xp = verifyXp();
  return {
    seeds,
    v2: { wins: v2.wins, draws: v2.draws, winPct: round1(pct(v2.wins, seeds)) },
    v3: { wins: v3.wins, draws: v3.draws, winPct: round1(pct(v3.wins, seeds)), avgHp: round1(v3.hp / seeds), avgMaxHp: round1(v3.maxHp / seeds) },
    xp: { wins: xp.full.none.wins, gates: xp.full.gates.wins, all: xp.full.all.wins, checksFailed: Object.entries(xp.checks).filter(([, value]) => !value).map(([key]) => key) },
  };
}

export interface ResearchResult {
  meta: {
    sha: string;
    node: string;
    generatedAt: string;
    seedStart: number;
    seeds: number;
    bossSeeds: number;
    dungeonSeeds: number;
    kits: Kit[];
    tactics: Tactic[];
    primaryTactic: Tactic;
    suite: string[];
    levelsMode: string;
    counterfactual: boolean;
  };
  acceptance?: Acceptance;
  e?: ERow[];
  b?: ERow[];
  bosses?: BossRow[];
  dungeons?: DungeonRow[];
  weapons?: ReturnType<typeof simulateWeapons>;
  smoke?: ReturnType<typeof runSmoke>;
}

export function runResearch(options: ResearchOptions): ResearchResult {
  const primaryTactic = options.primaryTactic ?? 'smart';
  const want = (name: string) => options.suite.includes('all') || options.suite.includes(name);
  let sha = 'unknown';
  try {
    sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8' }).trim();
  } catch {
    // РІРЅРµ git вЂ” sha РѕСЃС‚Р°С‘С‚СЃСЏ unknown
  }
  const result: ResearchResult = {
    meta: {
      sha,
      node: process.version,
      generatedAt: new Date().toISOString(),
      seedStart: options.seedStart,
      seeds: options.seeds,
      bossSeeds: options.bossSeeds ?? options.seeds,
      dungeonSeeds: options.dungeonSeeds ?? options.seeds,
      kits: options.kits,
      tactics: options.tactics,
      primaryTactic,
      suite: options.suite,
      levelsMode: options.levelsMode ?? 'actual',
      counterfactual: Boolean(options.counterfactual),
    },
  };
  if (want('e')) result.e = runEOrB(options, 'E');
  if (want('b')) result.b = runEOrB(options, 'B');
  if (want('bosses')) result.bosses = runBosses(options);
  if (want('dungeons')) result.dungeons = runDungeons(options);
  if (want('weapons')) result.weapons = simulateWeapons(options.weaponSeeds ?? options.seeds);
  if (want('smoke')) result.smoke = runSmoke(options);
  if (result.e || result.b || result.bosses) {
    result.acceptance = evaluateAcceptance(result.e ?? [], result.b ?? [], result.bosses ?? [], primaryTactic);
  }
  return result;
}

export function summarize(result: ResearchResult): string[] {
  const lines: string[] = [];
  lines.push(`SHA ${result.meta.sha}; seedStart ${result.meta.seedStart}; seeds ${result.meta.seeds}; tactics ${result.meta.tactics.join(',')}; kits ${result.meta.kits.join(',')}; primary ${result.meta.primaryTactic}`);
  if (result.e) {
    const rows = result.e.filter((row) => row.tactic === result.meta.primaryTactic);
    const series = rows.filter((row) => row.kit === 'series');
    const other = rows.filter((row) => row.kit !== 'series');
    lines.push(`E series: ${series.length} cells; ${Math.min(...series.map((r) => r.winPct))}вЂ“${Math.max(...series.map((r) => r.winPct))}%; turns ${round1(series.reduce((a, r) => a + r.avgTurns, 0) / Math.max(1, series.length))}; HPwin ${round1(series.reduce((a, r) => a + r.avgHpAfterWinPct, 0) / Math.max(1, series.length))}%`);
    if (other.length) lines.push(`E other kits: ${other.length} cells; ${Math.min(...other.map((r) => r.winPct))}вЂ“${Math.max(...other.map((r) => r.winPct))}%`);
    const fails = rows.filter((r) => r.kit === 'series' && ((r.level <= 3 && (r.winPct < 55 || r.winPct > 80)) || (r.level >= 4 && (r.winPct < 40 || r.winPct > 58))));
    if (fails.length) {
      lines.push(`E series failures (${fails.length}): ` + fails.map((r) => `${r.enemyName} L${r.level}=${r.winPct}%`).join('; '));
    }
  }
  if (result.b) {
    const rows = result.b.filter((row) => row.tactic === result.meta.primaryTactic);
    if (rows.length) lines.push(`B control: ${rows.length} cells; ${Math.min(...rows.map((r) => r.winPct))}вЂ“${Math.max(...rows.map((r) => r.winPct))}%; mean ${round1(rows.reduce((a, r) => a + r.winPct, 0) / rows.length)}%; draws>5%: ${rows.filter((r) => r.drawsPct > 5).length}`);
  }
  if (result.bosses) {
    const rows = result.bosses.filter((row) => row.tactic === result.meta.primaryTactic && row.kit === 'series');
    lines.push('Bosses (series): ' + rows.map((r) => `${r.bossName} ${r.levelKind}${r.heroLevel}=${r.winPct}%/${r.avgTurns}t`).join('; '));
    const fails = rows.filter((r) => {
      const early = r.dungeonId === 'dungeon_ashfield' || r.dungeonId === 'dungeon_bunker';
      const ok = early ? r.winPct >= 40 && r.winPct <= 58 : r.levelKind === 'boss' ? r.winPct >= 40 && r.winPct <= 58 : r.winPct >= 15 && r.winPct <= 35;
      return !ok;
    });
    if (fails.length) lines.push(`Boss failures (${fails.length}): ` + fails.map((r) => `${r.bossName} ${r.levelKind}${r.heroLevel}=${r.winPct}%`).join('; '));
  }
  if (result.dungeons) {
    const rows = result.dungeons.filter((row) => row.tactic === result.meta.primaryTactic && row.kit === 'series');
    lines.push('Dungeons (series, СЂРµС‚СЂР°Рё): ' + rows.map((r) => `${r.dungeonName} L${r.level}: cleared ${r.clearedPct}%, РїРѕРїС‹С‚РѕРє ${r.attemptsAvg}, РїРѕСЂР°Р¶РµРЅРёР№ ${r.defeatsAvg}, РІСЂРµРјСЏ ${(r.timeAvgSec / 60).toFixed(1)} РјРёРЅ`).join('; '));
  }
  if (result.weapons) {
    for (const scenario of result.weapons.scenarios) {
      const wins = scenario.weapons.map((w) => w.winPct);
      lines.push(`Weapons ${scenario.scenario.label}: ${Math.min(...wins)}вЂ“${Math.max(...wins)}%`);
    }
  }
  if (result.smoke) {
    lines.push(`Smoke v2 ${result.smoke.v2.winPct}% (${result.smoke.v2.wins}/${result.smoke.seeds}); v3 ${result.smoke.v3.winPct}% (${result.smoke.v3.wins}/${result.smoke.seeds}); XP ${result.smoke.xp.wins}/${result.smoke.xp.gates}/${result.smoke.xp.all}, failed ${result.smoke.xp.checksFailed.length}`);
  }
  if (result.acceptance) {
    const a = result.acceptance;
    lines.push(`Acceptance: E series ${a.e.passed}/${a.e.checked}, E other (30вЂ“65%) ${a.eOther.passed}/${a.eOther.checked}, B-control ${a.b.passed}/${a.b.checked}, bosses ${a.bosses.passed}/${a.bosses.checked}`);
  }
  return lines;
}
