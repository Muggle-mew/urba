// Боевой движок (battleEngine): ходы, зоны, способности, связки, эффекты, ИИ, фазы босса.
// Чистые функции: не импортируют React и не трогают DOM. Числа — из @urba/shared (balance).
import {
  ABILITY_BY_ID,
  BALANCE,
  COMBO_BY_ID,
  ENEMY_BY_ID,
  NON_STRIKE_ABILITY_IDS,
  PLAYER_ABILITY_IDS,
  STAGE_A_SAVE_VERSION,
  ZONE_NAMES,
} from '@urba/shared';
import type {
  AbilityDef,
  ActiveEffect,
  AiAction,
  AttackZone,
  BattleRewards,
  BattleState,
  Combatant,
  EnemyBehavior,
  EnemyDef,
  GameState,
  LogTone,
  PlayerAction,
  Rng,
  TurnHistory,
} from '@urba/shared';
import { damagePipeline } from './damage';
import { recalcDerived } from './progression';
import { getPlayerLoadout } from './loadout';

const C = BALANCE.combat;

/**
 * Проверка выбора зон: непустой список без повторов из зон 1–4 в пределах лимита.
 * При действующем лимите 1 допустима ровно одна зона, поэтому пары (в т.ч. смежные)
 * больше не проходят; смежность отдельно не проверяется.
 */
export function isValidZoneSelection(zones: AttackZone[], max: number): boolean {
  if (!Array.isArray(zones) || zones.length < 1 || zones.length > max) return false;
  if (new Set(zones).size !== zones.length) return false;
  return zones.every((z) => z === 1 || z === 2 || z === 3 || z === 4);
}

/**
 * Переключение зоны в выборе. При лимите 1 выбор работает как переключатель:
 * нажатие на другую зону заменяет текущую, поэтому одна зона выбрана всегда.
 * При большем лимите зона добавляется до предела. Возвращает новый список.
 */
export function toggleZone(
  current: AttackZone[],
  zone: AttackZone,
  max: number,
): AttackZone[] {
  if (max <= 1) return [zone];
  if (current.includes(zone)) return current.filter((z) => z !== zone);
  const next = current.length < max ? [...current, zone] : [...current.slice(1), zone];
  return [...new Set(next)].sort((a, b) => a - b) as AttackZone[];
}

export function armorForAggressive(armor: Record<AttackZone, number>): AttackZone {
  let best: AttackZone = 1;
  for (const z of [2, 3, 4] as AttackZone[]) {
    if (armor[z] < armor[best]) best = z;
  }
  return best;
}

const ALL_ZONES: readonly AttackZone[] = [1, 2, 3, 4];

/**
 * Случайная зона из 1–4, отличная от excluded. «Иначе случайная» в решении автора
 * (02.01.2027) означает одну из трёх остальных зон: только тогда фактическая доля
 * предпочтительной зоны равна ровно p, а не p + (1−p)/4 (73,75% при p = 0.65).
 */
function randomOtherZone(excluded: AttackZone, rng: Rng): AttackZone {
  const others = ALL_ZONES.filter((z) => z !== excluded);
  return others[rng.int(0, others.length - 1)];
}

/**
 * Защита тактического ИИ на следующий ход: с вероятностью tacticalDefenseRepeatChance
 * защищается зона последней атаки игрока, иначе — равновероятно одна из трёх остальных
 * зон. Если атаки не было (зона неизвестна), выбирается случайная зона 1–4. Защита
 * самого первого хода без истории задаётся в resolveTurn значением по умолчанию [2].
 */
function chooseTacticalDefenseZone(lastAttackZone: AttackZone | undefined, rng: Rng): AttackZone {
  if (lastAttackZone === undefined) return rng.int(1, 4) as AttackZone;
  if (rng.chance(C.tacticalDefenseRepeatChance)) return lastAttackZone;
  return randomOtherZone(lastAttackZone, rng);
}

function pushLog(battle: BattleState, text: string, tone: LogTone = 'normal'): void {
  battle.log.push({ id: battle.log.length + 1, turn: battle.turn, text, tone });
}

function addEffect(c: Combatant, effect: ActiveEffect): void {
  const existing = c.effects.find((e) => e.id === effect.id);
  if (existing) {
    existing.turnsLeft = Math.max(existing.turnsLeft, effect.turnsLeft);
    existing.value = Math.max(existing.value, effect.value);
  } else {
    c.effects.push({ ...effect });
  }
}

const EFFECT_NAMES: Record<string, string> = {
  bleed: 'Кровотечение',
  weaken: 'Подавление',
  guard: 'Бронепластины',
  hot: 'Регенерация',
  stun: 'Оглушение',
  focus: 'Прицеливание',
};

function makeEffect(id: string, turns: number, value: number): ActiveEffect {
  return {
    id,
    name: EFFECT_NAMES[id] ?? id,
    turnsLeft: turns,
    value,
    kind: id === 'bleed' ? 'dot' : id === 'weaken' || id === 'stun' ? 'debuff' : id === 'hot' ? 'hot' : 'buff',
  };
}

// ---------- Создание бойцов ----------

export function makePlayerCombatant(state: GameState): Combatant {
  const derived = recalcDerived(state.character, state.equipment);
  // v3 (#12): способности выдаются только по таблице AbilityUnlock; пока она пуста — их нет.
  // v2-состояния (старые тесты и контрольные образцы) сохраняют прежний набор.
  const abilities =
    state.version >= STAGE_A_SAVE_VERSION
      ? getPlayerLoadout(state.character.level).abilities
      : [...PLAYER_ABILITY_IDS];
  return {
    name: state.character.name,
    level: state.character.level,
    hp: Math.min(state.character.hp, derived.maxHp),
    maxHp: derived.maxHp,
    spirit: Math.min(state.character.spirit, derived.maxSpirit),
    maxSpirit: derived.maxSpirit,
    minDamage: derived.minDamage,
    maxDamage: derived.maxDamage,
    armor: derived.armor,
    critChance: derived.critChance,
    dodgeChance: derived.dodgeChance,
    parryChance: derived.parryChance,
    weaponMastery: derived.weaponMastery,
    damageMultiplier: derived.damageMultiplier,
    effects: [],
    abilities,
  };
}

export function makeEnemyCombatant(def: EnemyDef): Combatant {
  return {
    name: def.name,
    level: def.level,
    hp: def.maxHp,
    maxHp: def.maxHp,
    spirit: def.maxSpirit,
    maxSpirit: def.maxSpirit,
    minDamage: def.minDamage,
    maxDamage: def.maxDamage,
    armor: { ...def.armor },
    critChance: def.critChance,
    dodgeChance: def.dodgeChance,
    parryChance: def.parryChance,
    weaponMastery: def.weaponMastery,
    damageMultiplier: 1,
    effects: [],
    abilities: [...def.abilities],
  };
}

export interface CreateBattleOptions {
  /** #21: готовая карточка противника (масштабированная/новая); иначе поиск по старому ENEMY_BY_ID. */
  enemy?: EnemyDef;
  rewards?: BattleRewards;
  encounterId?: string;
  /** #21: версия правил боя (v4 — новый мир; без поля — прежнее поведение). */
  rules?: 'v3' | 'v4';
}

export function createBattle(
  state: GameState,
  enemyId: string,
  seed: number,
  options?: CreateBattleOptions,
): BattleState {
  // seed сохраняется вызывающим кодом для воспроизводимости серии бросков (в сохранение не пишется).
  void seed;
  const def = options?.enemy ?? ENEMY_BY_ID[enemyId];
  if (!def) throw new Error(`Неизвестный противник: ${enemyId}`);
  const isStageA = state.version >= STAGE_A_SAVE_VERSION;
  const battle: BattleState = {
    player: makePlayerCombatant(state),
    enemy: makeEnemyCombatant(def),
    enemyId,
    // У v3-героя связки тоже закрыты, пока таблица AbilityUnlock пуста. У v2 поле отсутствует.
    ...(isStageA ? { playerCombos: getPlayerLoadout(state.character.level).combos } : {}),
    behavior: def.behavior,
    turn: 1,
    status: 'ongoing',
    bossPhase: 1,
    ...(options?.enemy?.boss ? { boss: options.enemy.boss } : {}),
    ...(options?.encounterId ? { encounterId: options.encounterId } : {}),
    ...(options?.rules ? { rules: options.rules } : {}),
    log: [],
    history: [],
    rewards: options?.rewards ? { ...options.rewards } : { ...def.rewards },
  };
  pushLog(battle, `Бой начался: ${battle.player.name} против «${def.name}» (${behaviorTitle(def.behavior)}).`, 'system');
  return battle;
}

export function behaviorTitle(behavior: EnemyBehavior): string {
  switch (behavior) {
    case 'aggressive':
      return 'агрессивный';
    case 'defensive':
      return 'защитный';
    case 'tactical':
      return 'тактический';
  }
}

// ---------- Удар ----------

export interface StrikeResult {
  hit: boolean;
  damage: number;
  crit: boolean;
  blocked: boolean;
  broken: boolean;
  dodged: boolean;
  parried: boolean;
}

/**
 * Один удар по зоне. Числовая часть вынесена в damagePipeline (packages/engine/src/damage.ts);
 * здесь — мутация состояния бойцов и запись в журнал (тексты сохранены как в прототипе).
 */
function strike(
  battle: BattleState,
  attacker: Combatant,
  defender: Combatant,
  zone: AttackZone,
  multiplier: number,
  defenderZones: AttackZone[],
  rng: Rng,
): StrikeResult {
  const zoneName = ZONE_NAMES[zone];
  const res = damagePipeline({ attacker, defender, zone, multiplier, defenderZones, rng });
  if (res.focusConsumed) {
    attacker.effects = attacker.effects.filter((e) => e.id !== 'focus');
  }

  if (res.dodged) {
    pushLog(battle, `${attacker.name} бьёт в зону «${zoneName}», но ${defender.name} уклоняется!`, 'normal');
    return { hit: false, damage: 0, crit: false, blocked: false, broken: false, dodged: true, parried: false };
  }
  if (res.parried) {
    pushLog(battle, `${attacker.name} бьёт в зону «${zoneName}», но ${defender.name} парирует удар!`, 'normal');
    return { hit: false, damage: 0, crit: false, blocked: false, broken: false, dodged: false, parried: true };
  }

  defender.hp = Math.max(0, defender.hp - res.damage);

  // Читаемое сообщение: «Имя → зона: N урона (КРИТ!). Цель блокирует (−50% урона). Блок пробит. Броня 2.»
  let text = `${attacker.name} → ${zoneName.toLowerCase()}: ${res.damage} урона`;
  if (res.crit) text += ' (КРИТ!)';
  text += '.';
  if (res.blocked) text += ` Цель блокирует (−${Math.round(C.blockReduction * 100)}% урона).`;
  if (res.broken) text += ' Блок пробит.';
  text += ` Броня ${res.armor}.`;
  pushLog(battle, text, res.crit ? 'crit' : 'damage');

  return {
    hit: true,
    damage: res.damage,
    crit: res.crit,
    blocked: res.blocked,
    broken: res.broken,
    dodged: false,
    parried: false,
  };
}

// ---------- Способности ----------

function spendSpirit(c: Combatant, cost: number): boolean {
  if (c.spirit < cost) return false;
  c.spirit -= cost;
  return true;
}

function applyAbility(
  battle: BattleState,
  caster: Combatant,
  target: Combatant,
  ability: AbilityDef,
  targetZones: AttackZone[],
  defenderZones: AttackZone[],
  rng: Rng,
): void {
  const zone = targetZones[0] ?? 2;
  switch (ability.kind) {
    case 'damage': {
      pushLog(battle, `${caster.name} применяет способность «${ability.name}»!`, 'effect');
      strike(battle, caster, target, zone, 1 + ability.value, defenderZones, rng);
      break;
    }
    case 'bleed': {
      pushLog(battle, `${caster.name} применяет способность «${ability.name}»!`, 'effect');
      const res = strike(battle, caster, target, zone, 1, defenderZones, rng);
      if (res.hit) {
        const turns = ability.turns ?? 3;
        addEffect(target, makeEffect('bleed', turns, ability.value));
        pushLog(battle, `${target.name} получает «Кровотечение» (${ability.value} урона за ход, ${turns} х.).`, 'effect');
      }
      break;
    }
    case 'guard': {
      const turns = ability.turns ?? 2;
      caster.effects = caster.effects.filter((e) => e.id !== 'guard');
      caster.effects.push({ id: 'guard', name: ability.name, turnsLeft: turns, value: ability.value, kind: 'buff' });
      pushLog(battle, `${caster.name} применяет «${ability.name}»: броня +${ability.value} на ${turns} х.`, 'effect');
      break;
    }
    case 'heal': {
      const heal = Math.round(caster.maxHp * ability.value);
      const before = caster.hp;
      caster.hp = Math.min(caster.maxHp, caster.hp + heal);
      pushLog(battle, `${caster.name} применяет «${ability.name}»: +${caster.hp - before} здоровья.`, 'heal');
      break;
    }
    case 'weaken': {
      const turns = ability.turns ?? 2;
      addEffect(target, makeEffect('weaken', turns, ability.value));
      pushLog(battle, `${caster.name} применяет «${ability.name}»: урон ${target.name} снижен на ${Math.round(ability.value * 100)}% на ${turns} х.`, 'effect');
      break;
    }
    case 'stun': {
      pushLog(battle, `${caster.name} применяет способность «${ability.name}»!`, 'effect');
      const res = strike(battle, caster, target, zone, 1, defenderZones, rng);
      if (res.hit) {
        const turns = ability.turns ?? 1;
        addEffect(target, makeEffect('stun', turns, 0));
        pushLog(battle, `${target.name} оглушён и пропустит следующий ход (${turns} х.).`, 'effect');
      }
      break;
    }
    case 'focus': {
      const turns = ability.turns ?? 2;
      addEffect(caster, makeEffect('focus', turns, ability.value));
      pushLog(
        battle,
        `${caster.name} применяет «${ability.name}»: шанс крита следующей атаки повышен на ${Math.round(ability.value * 100)}%.`,
        'effect',
      );
      break;
    }
  }
}

// ---------- ИИ противника ----------

function pickDamageAbility(enemy: Combatant): string | undefined {
  for (const id of enemy.abilities) {
    const a = ABILITY_BY_ID[id];
    if (a && a.kind === 'damage' && enemy.spirit >= a.spiritCost) return id;
  }
  return undefined;
}

function pickAbility(enemy: Combatant, kind: AbilityDef['kind']): string | undefined {
  for (const id of enemy.abilities) {
    const a = ABILITY_BY_ID[id];
    if (a && a.kind === kind && enemy.spirit >= a.spiritCost) return id;
  }
  return undefined;
}

/**
 * Действие врага. history — завершённые ходы до текущего: по ней выбирается атака
 * (tactical избегает зон, которые игрок защищал в последнем ходу истории).
 * currentPlayerAttackZones — фактическая атака игрока в только что завершившемся ходу;
 * resolveTurn передаёт её, чтобы защита на следующий ход (она попадёт в history[t]
 * и будет применена в ходу t+1) выбиралась по атаке хода t. Без параметра (прямой
 * вызов) защита tactical строится по последней записи history.
 *
 * Защита tactical (решение автора 02.01.2027): с вероятностью
 * tacticalDefenseRepeatChance — зона последней атаки игрока, иначе — равновероятно
 * одна из трёх остальных зон; если атаки не было — случайная зона 1–4.
 * Атака aggressive: с вероятностью aggressiveWeakZoneChance — зона минимальной брони
 * (armorForAggressive), иначе — равновероятно одна из трёх остальных зон.
 * Defensive не изменён: одна случайная атака и одна случайная защита.
 */
export function aiChooseAction(
  enemy: Combatant,
  behavior: EnemyBehavior,
  history: TurnHistory[],
  playerArmor: Record<AttackZone, number>,
  rng: Rng,
  currentPlayerAttackZones?: AttackZone[],
): AiAction {
  const last = history.length > 0 ? history[history.length - 1] : undefined;

  // Одна зона у всех противников и боссов: атака и защита — всегда ровно по одной зоне,
  // пары и смежность не выбираются. Обычная атака и атакующая способность бьют в неё же.
  if (behavior === 'aggressive') {
    const weak = armorForAggressive(playerArmor);
    const target = rng.chance(C.aggressiveWeakZoneChance) ? weak : randomOtherZone(weak, rng);
    const attackZones: AttackZone[] = [target];
    const defenseZones: AttackZone[] = [rng.int(1, 4) as AttackZone];
    let abilityId: string | undefined;
    if (rng.chance(0.45)) abilityId = pickDamageAbility(enemy);
    return { attackZones, defenseZones, abilityId };
  }

  if (behavior === 'defensive') {
    const defenseZones: AttackZone[] = [rng.int(1, 4) as AttackZone];
    const attackZones: AttackZone[] = [rng.int(1, 4) as AttackZone];
    let abilityId: string | undefined;
    if (rng.chance(0.6)) abilityId = pickAbility(enemy, 'guard');
    if (!abilityId && rng.chance(0.25)) abilityId = pickDamageAbility(enemy);
    return { attackZones, defenseZones, abilityId };
  }

  // tactical: защита на следующий ход зависит от последней атаки игрока (см. JSDoc).
  // Пустой currentPlayerAttackZones (неатакующий приём) — это «атаки не было»,
  // а не отсутствие параметра, поэтому проверяем именно undefined.
  const attackForDefense = currentPlayerAttackZones ?? last?.playerAttackZones ?? [];
  // В истории нового формата зона одна; у старых сохранений с парой берём последнюю
  // атакованную зону — так прежний бой продолжает работать без экрана восстановления.
  const lastAttackZone =
    attackForDefense.length > 0 ? attackForDefense[attackForDefense.length - 1] : undefined;
  const defenseZones: AttackZone[] = [chooseTacticalDefenseZone(lastAttackZone, rng)];

  // Атака tactical по-прежнему выбирается по завершённой истории: открытые зоны — те,
  // что игрок не защищал в последнем ходу истории (history[t−1] на момент вызова
  // из resolveTurn). В task-27 эта часть не менялась.
  const playerDefended = last?.playerDefenseZones ?? [];
  const open = ([1, 2, 3, 4] as AttackZone[]).filter((z) => !playerDefended.includes(z));
  const pool = open.length > 0 ? open : ([1, 2, 3, 4] as AttackZone[]);
  const primary = pool[rng.int(0, pool.length - 1)];
  const attackZones: AttackZone[] = [primary];

  let abilityId: string | undefined;
  if (rng.chance(0.5)) abilityId = pickAbility(enemy, 'bleed');
  if (!abilityId && rng.chance(0.35)) abilityId = pickDamageAbility(enemy);

  return { attackZones, defenseZones, abilityId };
}

// ---------- Ход ----------

const NON_STRIKE_ABILITIES = new Set<string>(NON_STRIKE_ABILITY_IDS);

/** Проверка действия игрока; бросает Error при некорректных зонах/неизвестной связке. */
export function validatePlayerAction(action: PlayerAction): void {
  if (!isValidZoneSelection(action.defenseZones, C.defenseZonesMax)) {
    throw new Error('Некорректный выбор зон защиты: выберите одну зону');
  }
  if (action.comboId) {
    if (!COMBO_BY_ID[action.comboId]) throw new Error('Неизвестная связка');
    // Игрок обязан выбрать одну зону и для связки: все её шаги бьют в эту зону.
    if (!isValidZoneSelection(action.attackZones, C.attackZonesMax)) {
      throw new Error('Некорректный выбор зон атаки: выберите одну зону');
    }
    return;
  }
  if (action.abilityId && NON_STRIKE_ABILITIES.has(action.abilityId)) {
    // Защитным и поддерживающим приёмам зона атаки не нужна; для совместимости
    // допускаем пустой список или одну валидную зону.
    if (action.attackZones.length > 0 && !isValidZoneSelection(action.attackZones, C.attackZonesMax)) {
      throw new Error('Некорректный выбор зон атаки: выберите одну зону');
    }
    return;
  }
  if (!isValidZoneSelection(action.attackZones, C.attackZonesMax)) {
    throw new Error('Некорректный выбор зон атаки: выберите одну зону');
  }
}

function cloneBattle(battle: BattleState): BattleState {
  // BattleState — чистые данные (без Map/Date/функций), поэтому JSON-клон эквивалентен structuredClone
  // и не требует DOM-библиотеки в пакете движка.
  return JSON.parse(JSON.stringify(battle)) as BattleState;
}

function finishTurn(battle: BattleState, rng: Rng, historyEntry: TurnHistory): BattleState {
  // Эффекты конца хода обоих бойцов
  for (const c of [battle.player, battle.enemy]) {
    if (c.hp <= 0) continue;
    for (const eff of c.effects) {
      if (eff.kind === 'dot' && eff.value > 0) {
        const dmg = Math.round(eff.value);
        c.hp = Math.max(0, c.hp - dmg);
        pushLog(battle, `${c.name} теряет ${dmg} здоровья от эффекта «${eff.name}».`, 'effect');
      } else if (eff.kind === 'hot' && eff.value > 0) {
        const heal = Math.round(eff.value);
        const before = c.hp;
        c.hp = Math.min(c.maxHp, c.hp + heal);
        pushLog(battle, `${c.name} восстанавливает ${c.hp - before} здоровья от эффекта «${eff.name}».`, 'heal');
      }
      eff.turnsLeft -= 1;
    }
    c.effects = c.effects.filter((e) => e.turnsLeft > 0);
  }

  battle.history.push(historyEntry);

  if (battle.enemy.hp <= 0 && battle.player.hp <= 0) {
    battle.status = 'defeat';
    pushLog(battle, 'Оба бойца падают без сил...', 'system');
    return battle;
  }
  if (battle.enemy.hp <= 0) {
    battle.status = 'victory';
    pushLog(battle, `Победа! ${battle.enemy.name} повержен.`, 'system');
    return battle;
  }
  if (battle.player.hp <= 0) {
    battle.status = 'defeat';
    pushLog(battle, `${battle.player.name} падает без сил... Поражение.`, 'system');
    return battle;
  }

  // Вторая фаза босса: включается при падении HP ниже порога.
  const bossDef = battle.boss ?? ENEMY_BY_ID[battle.enemyId]?.boss;
  if (bossDef && battle.bossPhase === 1 && battle.enemy.hp <= battle.enemy.maxHp * bossDef.phaseAt) {
    battle.bossPhase = 2;
    battle.enemy.minDamage += bossDef.phase2.damageBonus;
    battle.enemy.maxDamage += bossDef.phase2.damageBonus;
    for (const z of [1, 2, 3, 4] as AttackZone[]) {
      battle.enemy.armor[z] += bossDef.phase2.armorBonus;
    }
    pushLog(battle, bossDef.phase2.message, 'crit');
  }

  // Восстановление духа
  const regen = C.spiritRegenPerTurn;
  for (const c of [battle.player, battle.enemy]) {
    c.spirit = Math.min(c.maxSpirit, c.spirit + regen);
  }

  battle.turn += 1;
  if (battle.turn > C.maxTurns) {
    battle.status = 'draw';
    pushLog(battle, 'Слишком долгий бой. Противники расходятся.', 'system');
  }
  void rng;
  return battle;
}

export function resolveTurn(battleInput: BattleState, action: PlayerAction, rng: Rng): BattleState {
  if (battleInput.status !== 'ongoing') return battleInput;
  validatePlayerAction(action);

  const battle = cloneBattle(battleInput);
  const { player, enemy } = battle;
  const startTurn = battle.turn;

  // Защита противника на текущий ход t — та, что выбрана в конце хода t−1 и записана
  // в history[t−1].enemyDefenseZones. Тактический ИИ в конце хода t−1 (см. вызов
  // aiChooseAction с actualPlayerAttackZones) выбрал её по фактической атаке игрока
  // в ходу t−1, поэтому на ходу t защита соответствует последней атаке t−1; лага
  // в два хода больше нет. На первом ходу истории нет: по умолчанию защищена одна
  // зона «грудь» [2]. Старые пары в history применяются как есть (совместимость),
  // но новый ИИ всегда выбирает ровно одну зону.
  const lastHistory = battle.history[battle.history.length - 1];
  const enemyDefenseNow: AttackZone[] =
    lastHistory && lastHistory.enemyDefenseZones.length > 0 ? [...lastHistory.enemyDefenseZones] : [2];

  // ---- Ход игрока ----
  const combo = action.comboId ? COMBO_BY_ID[action.comboId] : undefined;
  const abilityDef = !combo && action.abilityId ? ABILITY_BY_ID[action.abilityId] : undefined;
  let playerUsedAbilityId: string | undefined;
  let actualPlayerAttackZones: AttackZone[] = [...action.attackZones];

  // Доступность специальных действий проверяем по данным боя: v2 — старый набор,
  // v3 — только то, что открыто таблицей. Недоступный приём/связка не тратит заряд
  // и не срабатывает: ход выполняется обычной атакой по выбранной зоне.
  const comboUsable = Boolean(combo && (battle.playerCombos === undefined || battle.playerCombos.includes(combo.id)));
  const abilityUsable = Boolean(abilityDef && player.abilities.includes(abilityDef.id));
  if (Boolean(action.comboId || action.abilityId) && !comboUsable && !abilityUsable) {
    if (!isValidZoneSelection(action.attackZones, C.attackZonesMax)) {
      throw new Error('Навык недоступен: выберите одну зону обычной атаки');
    }
  }

  if (combo && comboUsable && player.spirit >= combo.spiritCost) {
    player.spirit -= combo.spiritCost;
    pushLog(battle, `${player.name} использует связку «${combo.name}»!`, 'effect');
    // Все шаги связки бьют в одну выбранную игроком зону; attackZone шага игнорируется.
    const comboZone = action.attackZones[0];
    actualPlayerAttackZones = [comboZone];
    let lastHit = false;
    for (let i = 0; i < combo.steps.length; i++) {
      const step = combo.steps[i];
      if (step.needDamage && !lastHit) {
        const skipText =
          i === 1
            ? 'Второй выстрел отменён: первый не достиг цели.'
            : `Шаг ${i + 1} связки отменён: предыдущий удар не достиг цели.`;
        pushLog(battle, skipText, 'normal');
        continue;
      }
      const res = strike(battle, player, enemy, comboZone, step.multiplier, enemyDefenseNow, rng);
      lastHit = res.hit;
      if (res.hit && step.effectId && step.effectTurns) {
        addEffect(enemy, makeEffect(step.effectId, step.effectTurns, step.effectValue ?? 0));
        const effectName = EFFECT_NAMES[step.effectId] ?? step.effectId;
        const effectDetail =
          step.effectId === 'bleed'
            ? `${step.effectValue ?? 0} урона за ход, ${step.effectTurns} х.`
            : `${step.effectTurns} х.`;
        pushLog(
          battle,
          `${enemy.name} получает «${effectName}» (${effectDetail}).`,
          'effect',
        );
      }
    }
  } else if (abilityDef && abilityUsable && player.spirit >= abilityDef.spiritCost) {
    spendSpirit(player, abilityDef.spiritCost);
    playerUsedAbilityId = abilityDef.id;
    applyAbility(battle, player, enemy, abilityDef, action.attackZones, enemyDefenseNow, rng);
    // Неатакующий приём не бьёт ни по одной зоне: в историю идёт пустой список,
    // чтобы тактический ИИ не считал выбранную в UI зону «последней атакой».
    if (NON_STRIKE_ABILITIES.has(abilityDef.id)) actualPlayerAttackZones = [];
  } else {
    // Обычная атака (в т.ч. фолбэк, если не хватило духа): одна выбранная зона.
    for (const zone of action.attackZones) {
      strike(battle, player, enemy, zone, 1, enemyDefenseNow, rng);
    }
  }

  if (enemy.hp <= 0) {
    battle.history.push({
      playerAttackZones: actualPlayerAttackZones,
      playerDefenseZones: action.defenseZones,
      enemyAttackZones: [],
      enemyDefenseZones: [],
    });
    battle.turn = startTurn;
    battle.status = 'victory';
    pushLog(battle, `Победа! ${enemy.name} повержен.`, 'system');
    return battle;
  }

  // ---- Ход противника ----
  // Атака врага в ходу t выбирается по завершённой истории (до хода t). Защита на
  // ход t+1 — по фактической атаке игрока в ходу t: передаём её отдельным параметром,
  // чтобы не сдвигать выбор атаки и не менять смысл history. Результат попадёт в
  // history[t].enemyDefenseZones (finishTurn) и будет применён в resolveTurn хода t+1.
  const ai = aiChooseAction(
    enemy,
    battle.behavior,
    battle.history,
    player.armor,
    rng,
    actualPlayerAttackZones,
  );
  const enemyUsedAbilityId = ai.abilityId;
  const enemyAbility = ai.abilityId ? ABILITY_BY_ID[ai.abilityId] : undefined;

  if (enemy.effects.some((e) => e.id === 'stun')) {
    pushLog(battle, `${enemy.name} оглушён и пропускает ход!`, 'effect');
  } else if (enemyAbility && enemy.spirit >= enemyAbility.spiritCost) {
    spendSpirit(enemy, enemyAbility.spiritCost);
    applyAbility(battle, enemy, player, enemyAbility, ai.attackZones, action.defenseZones, rng);
  } else {
    for (const zone of ai.attackZones) {
      strike(battle, enemy, player, zone, 1, action.defenseZones, rng);
    }
  }

  void playerUsedAbilityId;
  void enemyUsedAbilityId;

  return finishTurn(battle, rng, {
    playerAttackZones: actualPlayerAttackZones,
    playerDefenseZones: action.defenseZones,
    enemyAttackZones: ai.attackZones,
    enemyDefenseZones: ai.defenseZones,
  });
}

// ---------- Краткая сводка последнего хода (для мобильного интерфейса) ----------

export interface LastTurnReport {
  /** Номер последнего завершённого хода (turn последней не-системной записи лога). */
  turn: number;
  /** Суммарный урон, нанесённый игроком за этот ход (удары и тики эффектов по врагу). */
  dealt: number;
  /** Суммарный урон, полученный игроком за этот ход (удары и тики эффектов по игроку). */
  received: number;
  /** Тексты всех не-системных записей этого хода в порядке появления. */
  lines: string[];
  /** Подмножество lines с заметными событиями (уклонение, парирование, блок, отмена шага, оглушение). */
  notes: string[];
}

const STRIKE_LINE_RE = /^(.+?) → .+?: (\d+) урона/;
const EFFECT_TICK_LINE_RE = /^(.+?) теряет (\d+) здоровья от эффекта/;
const REPORT_NOTE_MARKERS = [
  'уклоняется',
  'парирует',
  'блокирует',
  'Блок пробит',
  'отменён',
  'оглушён',
  'пропускает ход',
];

/**
 * Краткий итог последнего завершённого обмена ходов. Чистая функция: battle и его лог не мутируются.
 * Если в логе нет ни одной не-системной записи — null.
 */
export function summarizeLastTurn(battle: BattleState): LastTurnReport | null {
  const entries = battle.log.filter((entry) => entry.tone !== 'system');
  if (entries.length === 0) return null;

  const turn = entries[entries.length - 1].turn;
  const lines = entries.filter((entry) => entry.turn === turn).map((entry) => entry.text);
  const playerName = battle.player.name;
  const enemyName = battle.enemy.name;
  let dealt = 0;
  let received = 0;

  for (const line of lines) {
    const strike = STRIKE_LINE_RE.exec(line);
    if (strike) {
      const damage = Number(strike[2]);
      if (strike[1] === playerName) dealt += damage;
      else if (strike[1] === enemyName) received += damage;
      continue;
    }
    const tick = EFFECT_TICK_LINE_RE.exec(line);
    if (tick) {
      const damage = Number(tick[2]);
      if (tick[1] === enemyName) dealt += damage;
      else if (tick[1] === playerName) received += damage;
    }
  }

  const notes = lines.filter((line) => REPORT_NOTE_MARKERS.some((marker) => line.includes(marker)));
  return { turn, dealt, received, lines, notes };
}

/** Группа «battleEngine» — точка входа для будущего серверного использования (чистые функции). */
export const battleEngine = {
  createBattle,
  resolveTurn,
  aiChooseAction,
  validatePlayerAction,
  isValidZoneSelection,
  toggleZone,
  makePlayerCombatant,
  makeEnemyCombatant,
};
