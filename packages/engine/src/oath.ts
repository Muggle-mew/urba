// #12. Присяга: предварительный расчёт (ничего не меняет) и подтверждение (чистая функция).
// Бонусы фракции не хранятся в stats/свободных очках — их динамически считает recalcDerived.
import {
  FACTION_REPS,
  LOCATION_BY_ID,
  NPC_BY_ID,
  OATH_RULES,
  STAGE_A_SAVE_VERSION,
  isStageAFaction,
  type CharacterState,
  type FactionId,
  type GameState,
} from '@urba/shared';
import { recalcDerived } from './progression';

export type Membership =
  | { factionId: null; hasSworn: boolean }
  | { factionId: FactionId; hasSworn: true };

/** Причины отказа предварительного расчёта присяги. */
export type OathRefusalReason =
  | 'legacy' // v2-герой или старый ID фракции: присяга доступна только новому герою v3
  | 'level' // уровень ниже OATH_RULES.minLevel (11)
  | 'representative' // NPC не представитель или не в текущей локации
  | 'leave-first' // герой уже в другой фракции: сначала выход у своего представителя
  | 'dungeon' // герой в подземелье: представитель оформляет присягу только вне его
  | 'gold'; // не хватает крышек на операцию

export type OathQuote =
  | { ok: false; reason: OathRefusalReason }
  | { ok: true; action: 'enter' | 'exit'; cost: number; next: Membership };

/** Подтверждение конкретного действия: защищает от повторного клика и устаревшего диалога. */
export interface OathIntent {
  action: 'enter' | 'exit';
  /**
   * Для входа — целевая фракция (должна совпасть с фракцией представителя).
   * Для выхода — `null` (нейтрал) или текущая фракция; можно не передавать.
   */
  factionId?: FactionId | null;
  /**
   * Цена, показанная игроку при открытии подтверждения. Если она изменилась
   * (например, старый бесплатный intent остался после выхода и повторного входа),
   * подтверждение отклоняется как устаревшее, а не списывает другую сумму.
   */
  cost?: number;
  /**
   * Ожидаемое состояние членства (`character.hasSworn`) на момент подтверждения.
   * Старый бесплатный intent первого входа после выхода больше не совпадает.
   */
  hasSworn?: boolean;
}

/** Коды отказа применения присяги: причины расчёта плюс занятость героя и устаревшее подтверждение. */
export type OathError = OathRefusalReason | 'travel' | 'battle' | 'intent';

export interface OathApplyResult {
  ok: boolean;
  /** При успехе — новое состояние; при отказе — исходное состояние без изменений. */
  state: GameState;
  /** Машиночитаемый код отказа; задан только при ok === false. */
  error?: OathError;
}

type OathHero = Membership & { level: number; locationId: string; gold: number };

type OathRefusal = Extract<OathQuote, { ok: false }>;
type OathApproval = Extract<OathQuote, { ok: true }>;

/**
 * Доступность и цена без проверки кошелька. `isNpcAvailable` — дополнительная проверка
 * контента для варианта с полным state: FACTION_REPS уже подтвердил, что NPC — представитель
 * именно этой локации.
 */
function draft(
  hero: OathHero,
  npcId: string,
  isNpcAvailable?: (npcId: string) => boolean,
): OathRefusal | OathApproval {
  if (hero.level < OATH_RULES.minLevel) return { ok: false, reason: 'level' };
  const rep = FACTION_REPS.find(r => r.npcId === npcId && r.locationId === hero.locationId);
  if (!rep || (isNpcAvailable && !isNpcAvailable(npcId))) {
    return { ok: false, reason: 'representative' };
  }
  if (hero.factionId !== null && hero.factionId !== rep.factionId) {
    return { ok: false, reason: 'leave-first' };
  }
  const leaving = hero.factionId !== null;
  const cost = leaving ? OATH_RULES.exitCost : hero.hasSworn ? OATH_RULES.reentryCost : 0;
  return {
    ok: true, action: leaving ? 'exit' : 'enter', cost,
    next: { factionId: leaving ? null : rep.factionId, hasSworn: true },
  };
}

function withGold(quote: OathRefusal | OathApproval, gold: number): OathQuote {
  if (!quote.ok) return quote;
  if (gold < quote.cost) return { ok: false, reason: 'gold' };
  return quote;
}

// Только предварительный расчёт. При подтверждении нужно заново проверить текущее состояние.
export function quoteOath(
  hero: OathHero,
  npcId: string,
): OathQuote {
  return withGold(draft(hero, npcId), hero.gold);
}

/**
 * Представитель есть в данных NPC и действительно стоит в этой локации.
 * Пока NPC не заведён в контенте, остаётся достаточно FACTION_REPS (проверен в draft).
 */
function representativeNpcHere(locationId: string, npcId: string): boolean {
  const npc = NPC_BY_ID[npcId];
  if (!npc) return true;
  if (npc.role !== 'representative' || npc.locationId !== locationId) return false;
  const location = LOCATION_BY_ID[locationId];
  return !location || location.npcs.includes(npcId);
}

/** Доступность и цена присяги по полному состоянию игры (схема v3); кошелёк проверяет withGold. */
function draftForGame(state: GameState, npcId: string): OathRefusal | OathApproval {
  const faction = state.character.faction;
  // v2 (и любые не-v3) и старые ID не могут присягать: их бонусы уже зашиты в stats.
  if (state.version !== STAGE_A_SAVE_VERSION || !(faction === null || isStageAFaction(faction))) {
    return { ok: false, reason: 'legacy' };
  }
  // В подземелье представитель не оформляет присягу: сначала нужно покинуть его.
  if (state.dungeon) return { ok: false, reason: 'dungeon' };
  const level = state.character.level;
  const locationId = state.locationId;
  const gold = state.gold;
  // У членства hasSworn всегда true: факт присяги фиксируется в момент входа.
  const hero: OathHero = faction === null
    ? { factionId: null, hasSworn: state.character.hasSworn === true, level, locationId, gold }
    : { factionId: faction, hasSworn: true, level, locationId, gold };
  return draft(hero, npcId, id => representativeNpcHere(state.locationId, id));
}

/**
 * Предварительный расчёт присяги по полному состоянию игры (схема v3). Ничего не меняет.
 * Для v2-героев и старых ID фракций — отказ 'legacy'.
 * Уровень, локация, цена и прежняя присяга берутся из state, а не из переданных снаружи чисел.
 */
export function quoteOathForGame(state: GameState, npcId: string): OathQuote {
  return withGold(draftForGame(state, npcId), state.gold);
}

function intentMatches(
  intent: OathIntent,
  approval: OathApproval,
  currentFaction: FactionId | null,
  currentHasSworn: boolean,
): boolean {
  if (intent.action !== approval.action) return false;
  // Подтверждение привязано к показанной цене и состоянию членства: устаревший
  // бесплатный intent не должен молча списать 500 крышек после выхода.
  if (intent.cost !== undefined && intent.cost !== approval.cost) return false;
  if (intent.hasSworn !== undefined && intent.hasSworn !== currentHasSworn) return false;
  if (intent.factionId === undefined) return true;
  if (approval.action === 'enter') return intent.factionId === approval.next.factionId;
  // Выход: подтверждение могло быть привязано к уходящей фракции или к нейтралу.
  return intent.factionId === null || intent.factionId === currentFaction;
}

/**
 * Применяет присягу. Расценка и доступность заново считаются по текущему state;
 * входной объект не мутируется. Меняются только членство (faction/hasSworn), крышки
 * и — если новые максимумы ниже текущих — hp/spirit. stats и freePoints не трогаются:
 * бонусы фракции считает recalcDerived.
 *
 * Порядок отказов: travel → battle → legacy/level/representative/leave-first → intent → gold.
 * `intent` привязывает подтверждение к действию и фракции: старое подтверждение входа
 * после вступления (или выхода после выхода) отклоняется с 'intent' и ничего не меняет.
 * Поэтому двойной клик по «Вступить» не превращается в выход: при нехватке крышек на выход
 * он вернёт 'intent' (действие уже другое), а не 'gold'.
 *
 * `now` нужен для таймера восстановления HP: если присяга повысила максимум HP, а герой
 * был на старом максимуме, отсчёт восстановления начинается с момента присяги, а не с
 * прежней метки «полного» HP (иначе тики за время полного здоровья начислились бы сразу).
 */
export function applyOath(
  state: GameState,
  npcId: string,
  intent?: OathIntent,
  now: number = Date.now(),
): OathApplyResult {
  // Пока герой в пути или в незавершённом бою, представитель не оформляет присягу.
  if (state.travel) return { ok: false, state, error: 'travel' };
  if (state.battle?.status === 'ongoing') return { ok: false, state, error: 'battle' };

  const availability = draftForGame(state, npcId);
  if (!availability.ok) return { ok: false, state, error: availability.reason };

  const currentFaction = state.character.faction;
  const currentHasSworn = state.character.hasSworn === true;
  const factionForIntent: FactionId | null =
    currentFaction !== null && isStageAFaction(currentFaction) ? currentFaction : null;
  if (intent && !intentMatches(intent, availability, factionForIntent, currentHasSworn)) {
    return { ok: false, state, error: 'intent' };
  }
  if (state.gold < availability.cost) return { ok: false, state, error: 'gold' };

  const nextCharacter: CharacterState = {
    ...state.character,
    faction: availability.next.factionId,
    hasSworn: availability.next.hasSworn,
  };
  // Выход снижает максимум HP (Устав) или заряда (Контур): текущие значения ограничиваем.
  // Вход максимумы не снижает, поэтому hp/spirit остаются прежними и не растут.
  const oldDerived = recalcDerived(state.character, state.equipment);
  const derived = recalcDerived(nextCharacter, state.equipment);
  nextCharacter.hp = Math.min(state.character.hp, derived.maxHp);
  nextCharacter.spirit = Math.min(state.character.spirit, derived.maxSpirit);
  // Таймер восстановления:
  // 1) максимум HP вырос, а герой был на старом максимуме → отсчёт с момента присяги;
  // 2) выход ограничил HP новым (меньшим) максимумом → герой снова полон, отсчёт с этого момента;
  // 3) раненый герой сохраняет прежнюю метку — накопленные тики не теряются.
  if (derived.maxHp > oldDerived.maxHp && state.character.hp >= oldDerived.maxHp) {
    nextCharacter.hpUpdatedAt = now;
  } else if (state.character.hp > derived.maxHp && nextCharacter.hp >= derived.maxHp) {
    nextCharacter.hpUpdatedAt = now;
  }

  return {
    ok: true,
    state: {
      ...state,
      gold: state.gold - availability.cost,
      character: nextCharacter,
    },
  };
}
