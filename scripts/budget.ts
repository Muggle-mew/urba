// Экономика до Бункера. Только вызовы движка на новых состояниях.
import {
  acceptQuest, addItemById, applyDefeatWithXp, applyRecovery, applyXp, buyItem,
  completeQuest, consumeItem, createBattle, createRng, equipItem, getQuestState,
  onEnemyKilled, recalcDerivedFromState, resolveTurn, sellItem, spendStatPoint,
} from '../packages/engine/src/index.ts';
import { BALANCE, getItemDef, NPCS } from '../packages/shared/src/index.ts';
import type { GameState } from '../packages/shared/src/types.ts';
import { prepareC0 } from './neutral-c0.ts';
import { actionFor } from './combat-research.ts';

export const policies = ['save', 'keep', 'fast'] as const;
const stim = 'p_small_stim';
const vendor = NPCS.find(n => n.id === 'npc_scavenger')!;
const quest = 'qst_raiders';
const gear = ['w_assault_rifle', 'h_army_helmet'];
const price = (id: string) => getItemDef(id)!.price;
const kitCost = gear.reduce((s, id) => s + price(id), 0);
const countStim = (game: GameState) => game.inventory.filter(i => i.id === stim).length;

function checked(result: { ok: boolean; error?: string; state: GameState }) {
  if (!result.ok) throw Error(result.error);
  return result.state;
}

export function loadout(snapshot: GameState) {
  let game = snapshot;
  for (const id of gear) {
    if (!vendor.items.includes(id)) throw Error(id);
    const purchase = buyItem(game, id);
    if (!purchase.ok) return null;
    const item = purchase.state.inventory.find(i => i.id === id)!;
    const equipped = equipItem(purchase.state, item.uid);
    if (!equipped.ok) return null;
    game = equipped.state;
  }
  return game;
}

const missing = (game: GameState) => recalcDerivedFromState(game).maxHp - game.character.hp;
function waitForHealth(game: GameState) {
  const { hpPerTick, intervalMs } = BALANCE.recovery;
  const ms = Math.ceil(missing(game) / hpPerTick) * Math.max(100, intervalMs / BALANCE.timeScale);
  return { game: applyRecovery(game, game.character.hpUpdatedAt + ms), seconds: ms / 1000 };
}

export function budget(seed: number, tactic: 'T1' | 'T2', policy: typeof policies[number], mixed = false) {
  let game = checked(acceptQuest(prepareC0('neutral'), quest));
  if (mixed) {
    for (const stat of ['strength', 'strength', 'dexterity'] as const) game = spendStatPoint(game, stat);
  }
  let wins = 0, defeats = 0, draws = 0, turns = 0, lost = 0, sales = 0, spent = 0, used = 0, wait = 0;
  let firstKit = 0;
  const checkpoints: ReturnType<typeof remember>[] = [];
  const remember = () => {
    const equipped = loadout(game);
    const remaining = game.gold - kitCost;
    return {
      level: game.character.level, exp: game.character.exp, gold: game.gold, remaining,
      ready: Number(equipped !== null), spare: Number(!!equipped && buyItem(equipped, stim).ok),
      stim: countStim(game), wins, defeats, draws, turns, lost, sales, spent, used,
      wait: wait + waitForHealth(game).seconds,
      kitWait: equipped ? wait + waitForHealth(equipped).seconds : null,
      firstKit, freePoints: game.character.freePoints,
    };
  };
  for (let fight = 1; fight <= 200; fight++) {
    const rest = waitForHealth(game);
    wait += rest.seconds;
    game = rest.game;
    const level = game.character.level;
    const fightSeed = seed + 10000 * (fight - 1);
    const rng = createRng(fightSeed);
    let battle = createBattle(game, 'en_raider', fightSeed);
    battle.player.abilities = [];
    while (battle.status === 'ongoing') battle = resolveTurn(battle, actionFor(tactic, battle.turn), rng);
    turns += battle.history.length;
    game = { ...game, character: { ...game.character, hp: battle.player.hp, spirit: battle.player.spirit, hpUpdatedAt: 0 } };
    const { itemId, gold, exp } = battle.rewards;
    if (battle.status === 'victory') {
      wins++;
      game = applyXp(game, exp).state;
      game.gold += gold;
      if (itemId) {
        const uid = 'drop-' + fight;
        if (!addItemById(game, getItemDef(itemId)!, uid)) throw Error('Нет места для добычи');
        if (policy !== 'keep') {
          const after = checked(sellItem(game, uid));
          sales += after.gold - game.gold;
          game = after;
        }
      }
      game = onEnemyKilled(game, battle.enemyId);
      if (getQuestState(game, quest)?.status === 'completed') game = checked(completeQuest(game, quest));
    } else if (battle.status === 'defeat') {
      defeats++;
      const after = applyDefeatWithXp(game, exp, 0).state;
      lost += game.gold - after.gold;
      game = after;
    } else draws++;
    for (let l = level; l < game.character.level; l++) {
      game = spendStatPoint(spendStatPoint(game, 'strength'), 'dexterity');
    }
    if (!firstKit && game.gold >= kitCost && game.character.level >= 2 && loadout(game)) firstKit = fight;
    if (policy === 'fast') {
      while (missing(game) >= getItemDef(stim)!.use!.hp!) {
        if (countStim(game) === 1) {
          if (!vendor.items.includes(stim)) throw Error(stim);
          const bought = buyItem(game, stim);
          if (!bought.ok) break;
          spent += game.gold - bought.state.gold;
          game = bought.state;
        }
        game = checked(consumeItem(game, game.inventory.find(i => i.id === stim)!.uid));
        used++;
      }
    }
    if (game.character.level > level && game.character.level >= 4) checkpoints.push(remember());
    if (game.character.level >= 6) return checkpoints;
  }
  throw Error('За 200 попыток уровень 6 не достигнут');
}
