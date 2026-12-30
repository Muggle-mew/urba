// C1. Только исследовательский маршрут, без подключения клиента и сохранений.
import {
  addItemById, advanceRoom, applyDefeatWithXp, applyXp, buyItem, canDropRewardItem,
  consumeItem, createBattle, createInitialState, createRng, currentRoom, enterDungeon,
  equipItem, expForLevel, markRoomResolved, recalcDerivedFromState, resolveChest,
  resolveHazard, resolveRest, resolveTurn, spendStatPoint,
} from '../packages/engine/src/index.ts';
import { DUNGEON_BY_ID, FACTIONS, getItemDef, NPCS } from '../packages/shared/src/index.ts';
import type { Faction, GameState } from '../packages/shared/src/types.ts';

import { variantTurn } from './variants.ts';
import { prepareC0 } from './neutral-c0.ts';

export const factions = Object.keys(FACTIONS) as Faction[];
const bunker = DUNGEON_BY_ID.dungeon_bunker!;
export const trials = 3000;
export function prepare(faction: Faction | 'neutral', level: number, bought = true) {
  let game = faction === 'neutral' ? prepareC0('neutral') : createInitialState(faction, 'C1', 0, 0);
  for (let i = 1; i < level; i++) {
    game = applyXp(game, expForLevel(i)).state;
    game = spendStatPoint(spendStatPoint(game, 'strength'), 'dexterity');
  }
  const gear = bought ? ['w_assault_rifle', 'h_army_helmet'] : [];
  const cost = gear.reduce((sum, id) => sum + getItemDef(id)!.price, 0);
  const trader = NPCS.find(n => n.id === 'npc_scavenger')!;
  game = { ...game, gold: cost };
  for (const id of gear) {
    if (!trader.items.includes(id)) throw Error(id);
    const purchase = buyItem(game, id);
    if (!purchase.ok) throw Error(purchase.error);
    const equip = equipItem(purchase.state, purchase.state.inventory.find(i => i.id === id)!.uid);
    if (!equip.ok) throw Error(equip.error);
    game = equip.state;
  }
  const derived = recalcDerivedFromState(game);
  game.character.hp = derived.maxHp;
  game.character.spirit = derived.maxSpirit;
  game.locationId = bunker.locationId;
  return { game, derived, cost };
}

// Не позволяем числу ходов в комнате влиять на случайность в следующей.
// Комната 12 также используется для изолированной встречи. Нумерация с единицы.
export function roomSeed(seed: number, room: number, combat: boolean) {
  return (Math.imul(seed * 32 + room * 2 + Number(combat), 0x9e3779b1)) >>> 0;
}

export function trial(start: GameState, seed: number, full: boolean, heal: boolean, preFightStim = false, allowStim = true) {
  return simulate(start, seed, full, heal, preFightStim, allowStim, false).out;
}

export type Plan = 'unused' | 'strength' | 'dexterity' | 'mixed';
export function prepareNovice(level: number, bought: boolean, plan: Plan) {
  const base = prepare('neutral', level, bought);
  let game = base.game;
  for (let i = 0; i < 3 && plan !== 'unused'; i++) {
    game = spendStatPoint(game, plan === 'mixed' ? (i < 2 ? 'strength' : 'dexterity') : plan);
  }
  const derived = recalcDerivedFromState(game);
  game.character.hp = derived.maxHp;
  game.character.spirit = derived.maxSpirit;
  return { game, derived, cost: base.cost };
}

export function runRoute(start: GameState, seed: number, single: boolean, onVictory?: (state: GameState) => GameState) {
  return simulate(start, seed, true, false, false, true, single, onVictory);
}

type ChargeRun = { rule: 'base' | 'C2' | 'C3' | 'C5', reserve: boolean, paid: number, singles: number, missedHeal: number };

export function chargeTrial(start: GameState, seed: number, heal: boolean, rule: ChargeRun['rule'], reserve = false) {
  const stats = { rule, reserve, paid: 0, singles: 0, missedHeal: 0 };
  const { out } = simulate(start, seed, true, heal, true, true, false, undefined, stats);
  return { ...out, paid: stats.paid, singles: stats.singles, missedHeal: stats.missedHeal };
}

function simulate(start: GameState, seed: number, full: boolean, heal: boolean,
  preFightStim: boolean, allowStim: boolean, single: boolean, onVictory?: (state: GameState) => GameState,
  charge?: ChargeRun) {
  let game = full ? enterDungeon(start, bunker.id, seed, 0) : start;
  const out = {
    reached: 0, phase2: 0, victory: 0, defeat: 0, draw: 0, bossDraw: 0,
    turns: 0, bossTurns: 0, fights: 0, heals: 0, stim: 0, hpAtBoss: 0, chargeAtBoss: 0,
    levelAtBoss: 0, goldLost: 0, xp: 0, gold: 0, hp: 0, charge: 0, cleared: 0,
  };
  const useStim = () => {
    if (!allowStim || out.stim || recalcDerivedFromState(game).maxHp - game.character.hp < 30) return;
    const stim = start.inventory.find(i => i.id === 'p_small_stim');
    if (!stim) return;
    const used = consumeItem(game, stim.uid);
    if (!used.ok) throw Error(used.error);
    game = used.state;
    out.stim++;
  };
  for (let index = full ? 1 : 12; index <= 12; index++) {
    const room = full ? currentRoom(game)! : { kind: 'boss', enemyId: bunker.bossId };
    const boss = room.kind === 'boss';
    if (room.enemyId) {
      if (preFightStim) useStim();
      if (boss) {
        out.reached++;
        out.hpAtBoss = game.character.hp;
        out.chargeAtBoss = game.character.spirit;
        out.levelAtBoss = game.character.level;
      }
      const id = roomSeed(seed, index, true);
      const rng = createRng(id);
      let battle = createBattle(game, room.enemyId, id);
      if (!heal) battle.player.abilities = [];
      out.fights++;
      while (battle.status === 'ongoing') {
        const p = battle.player;
        const use = heal && p.hp * 5 <= 2 * p.maxHp && p.spirit >= 5;
        if (use) out.heals++;
        // Аптечка заменяет атаку целиком. За этот ход цену пары не берём.
        if (charge && !use) {
          const shortage = heal && p.hp * 5 <= 2 * p.maxHp && p.spirit < 5;
          if (shortage) charge.missedHeal++;
          const save = charge.reserve && shortage;
          const turn = variantTurn(battle, { attackZones: save ? [1] : [1, 2], defenseZones: [2, 3] }, charge.rule, rng);
          charge.paid += turn.paid;
          charge.singles += Number(save || turn.fallback);
          battle = turn.next;
          continue;
        }
        battle = resolveTurn(battle, {
          attackZones: single ? [2] : [1, 2], defenseZones: [2, 3], abilityId: use ? 'ab_medkit' : undefined,
        }, rng);
      }
      out.turns += battle.history.length;
      if (boss) {
        out.bossTurns = battle.history.length;
        out.phase2 = Number(battle.bossPhase === 2);
      }
      game = { ...game, character: { ...game.character, hp: battle.player.hp, spirit: battle.player.spirit } };
      const { exp, gold, itemId } = battle.rewards;
      if (battle.status === 'defeat') {
        const result = applyDefeatWithXp(game, exp, 0);
        out.goldLost = game.gold - result.state.gold;
        out.xp += result.rewards.exp;
        game = result.state;
        out.defeat++;
        break;
      }
      if (battle.status === 'draw') {
        out.draw++;
        out.bossDraw = Number(boss);
        break;
      }
      out.xp += exp;
      game = applyXp(game, exp).state;
      game.gold += gold;
      if (itemId && canDropRewardItem(game, itemId)) {
        game = { ...game, inventory: [...game.inventory] };
        addItemById(game, getItemDef(itemId)!, 'room-' + index);
      }
      if (boss) {
        out.victory++;
        out.cleared++;
        break;
      }
      game = markRoomResolved(game);
      // Единственная доступная точка использования предмета — окно итога схватки.
      if (onVictory) game = onVictory(game);
      else if (!preFightStim) useStim();
    } else {
      const rng = createRng(roomSeed(seed, index, false));
      const event = room.kind === 'rest' ? resolveRest(game) :
        room.kind === 'chest' ? resolveChest(game, rng) : resolveHazard(game, rng);
      if (!event.ok) throw Error(event.error);
      game = event.state;
    }
    out.cleared++;
    const next = advanceRoom(game);
    if (!next.ok) throw Error(next.error);
    game = next.state;
  }
  out.hp = game.character.hp;
  out.charge = game.character.spirit;
  out.gold = game.gold - start.gold;
  return { game, out };
}
