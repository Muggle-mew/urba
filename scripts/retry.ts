// Серии повторных входов в Бункер. Вне клиента, без доступа к хранилищу.
import {
  addItemById, applyRecovery, buyItem, consumeItem, expForLevel, recalcDerivedFromState,
  resolveTravel, spendStatPoint, startTravel,
} from '../packages/engine/src/index.ts';
import { BALANCE, DUNGEON_BY_ID, ENEMY_BY_ID, getItemDef, NPCS, QUEST_BY_ID, STARTING_RESOURCES } from '../packages/shared/src/index.ts';
import type { GameState } from '../packages/shared/src/types.ts';
import { prepareNovice, runRoute } from './bunker.ts';

export const seriesCount = 1000;
export const maxAttempts = 5;
const bunker = DUNGEON_BY_ID.dungeon_bunker;
const stimId = 'p_small_stim';
const countStim = (g: GameState) => g.inventory.filter(i => i.id === stimId).length;

export function entry(level: number, bought: boolean) {
  const { game, cost } = prepareNovice(level, bought, 'mixed');
  let threshold = 0;
  for (let i = 1; i < level; i++) threshold += expForLevel(i);
  // Унять рейдеров + продажа всех выпавших шлемов. Начисления до входа в Бункер.
  const raider = ENEMY_BY_ID.en_raider.rewards;
  const quest = QUEST_BY_ID.qst_raiders.rewards;
  const raids = Math.ceil((threshold - quest.exp) / raider.exp);
  const sale = getItemDef(raider.itemId!)!.sellPrice;
  game.gold = STARTING_RESOURCES.gold + quest.gold + raids * (raider.gold + sale) - cost;
  game.character.exp = quest.exp + raids * raider.exp - threshold;
  if (!addItemById(game, getItemDef(stimId)!, 'quest-stim')) throw Error('Не выдан стимулятор');
  return game;
}

// Окно результата боя: все уже имеющиеся расходники на HP, включая текущую добычу.
// Сначала крупнейшая доза без переполнения, иначе минимальная доступная.
export function healFromBag(state: GameState) {
  let game = state;
  let small = 0, kits = 0;
  const max = recalcDerivedFromState(game).maxHp;
  while (game.character.hp < max) {
    const missing = max - game.character.hp;
    const items = game.inventory.filter(i => (i.use?.hp ?? 0) > 0)
      .sort((a, b) => b.use!.hp! - a.use!.hp!);
    const item = items.find(i => i.use!.hp! <= missing) ?? items.at(-1);
    if (!item) break;
    const used = consumeItem(game, item.uid);
    if (!used.ok) throw Error(used.error);
    if (item.id === stimId) small++;
    else if (item.id === 'p_field_medkit') kits++;
    else throw Error('Неучтённый лечебный предмет: ' + item.id);
    game = used.state;
  }
  return { game, small, kits };
}

export function returnAfterLoss(state: GameState) {
  if (state.dungeon || state.travel) throw Error('Поражение должно завершить поход');
  let game = state;
  while (game.character.freePoints >= 2) {
    game = spendStatPoint(spendStatPoint(game, 'strength'), 'dexterity');
  }
  let spent = 0;
  if (!countStim(game)) {
    if (!NPCS.some(n => n.locationId === game.locationId && n.items.includes(stimId))) throw Error('Нет торговца');
    const purchase = buyItem(game, stimId);
    spent = game.gold - purchase.state.gold;
    game = purchase.state;
  }
  const noStim = Number(!countStim(game));
  const missing = recalcDerivedFromState(game).maxHp - game.character.hp;
  const interval = Math.max(100, BALANCE.recovery.intervalMs / BALANCE.timeScale);
  const recoverMs = Math.ceil(missing / BALANCE.recovery.hpPerTick) * interval;
  // Отсчёт от возрождения. HP восстанавливается и во время дороги.
  const now = game.character.hpUpdatedAt;
  const walking = startTravel(game, bunker.locationId, now);
  const elapsed = Math.max(walking.travel!.endsAt - now, recoverMs);
  const arrived = resolveTravel(walking, now + elapsed);
  if (!arrived.arrived) throw Error('Не дошли до Бункера');
  game = applyRecovery(arrived.state, now + elapsed);
  return { game, spent, noStim, seconds: elapsed / 1000 };
}

export function retry(level: number, bought: boolean, single: boolean, n = seriesCount, allItems = false) {
  const initial = entry(level, bought);
  const rows = Array.from({ length: maxAttempts }, (_, i) => ({
    level, gear: bought ? 'bought' : 'start', tactic: single ? 'T1' : 'T2', attempt: i + 1,
    initialGold: initial.gold, initialExp: initial.character.exp, starts: 0, reached: 0,
    won: 0, lost: 0, draws: 0, turns: 0, xp: 0, earned: 0, penalty: 0, consumed: 0,
    goldAfterLoss: 0, hpAfterLoss: 0, levelAfterLoss: 0, stimAfterLoss: 0,
    xpOnLoss: 0, chargeOnLoss: 0, poorerAfterLoss: 0, purchases: 0, purchaseCost: 0, noStimNext: 0, returnSeconds: 0,
    medkits: 0, returnSmall: 0, returnKits: 0, finalKits: 0,
    finalGold: 0, finalLevel: 0, finalCharge: 0, finalStim: 0,
  }));
  for (let seed = 1; seed <= n; seed++) {
    let game = structuredClone(initial);
    let balance = game.gold;
    for (const row of rows) {
      // В модели отдельного похода UID лута основан на номере комнаты. Между
      // походами нормализуем их, иначе расход одного предмета удалит его тёзок.
      game.inventory = game.inventory.map((item, i) => ({ ...item, uid: 'carry-' + i }));
      const healVictory = (state: GameState) => {
        const healed = healFromBag(state);
        row.consumed += healed.small;
        row.medkits += healed.kits;
        return healed.game;
      };
      const result = runRoute(game, seed + (row.attempt - 1) * seriesCount, single, allItems ? healVictory : undefined);
      const out = result.out;
      game = result.game;
      if (out.heals || out.victory + out.defeat + out.draw !== 1) throw Error('Нарушен протокол');
      row.starts++;
      row.reached += out.reached;
      row.won += out.victory;
      row.lost += out.defeat;
      row.draws += out.draw;
      row.turns += out.turns;
      row.xp += out.xp;
      row.earned += out.gold + out.goldLost;
      row.penalty += out.goldLost;
      row.consumed += out.stim;
      balance += out.gold;
      if (out.defeat) {
        row.goldAfterLoss += game.gold;
        row.xpOnLoss += out.xp;
        row.chargeOnLoss += game.character.spirit;
        row.hpAfterLoss += game.character.hp;
        row.levelAfterLoss += game.character.level;
        row.stimAfterLoss += countStim(game);
        row.poorerAfterLoss += Number(out.gold < 0);
        if (row.attempt < maxAttempts) {
          if (allItems) {
            const healed = healFromBag(game);
            row.returnSmall += healed.small;
            row.returnKits += healed.kits;
            game = healed.game;
          }
          const next = returnAfterLoss(game);
          row.purchases += Number(next.spent > 0);
          row.purchaseCost += next.spent;
          row.noStimNext += next.noStim;
          row.returnSeconds += next.seconds;
          balance -= next.spent;
          game = next.game;
          continue;
        }
      }
      if (game.gold !== balance) throw Error('Баланс крышек не сошёлся');
      row.finalGold += game.gold;
      row.finalLevel += game.character.level;
      row.finalCharge += game.character.spirit;
      row.finalStim += countStim(game);
      row.finalKits += game.inventory.filter(i => i.id === 'p_field_medkit').length;
      break;
    }
  }
  return rows;
}
