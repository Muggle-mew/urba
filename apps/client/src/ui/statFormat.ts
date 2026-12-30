// Общие помощники для экранов характеристик: единый формат чисел/процентов,
// подписи бонусов фракции, предпросмотр вложения очка и сравнение предметов.
// Используется в InventoryScreen, HeroPanel, CreateScreen и NpcDialogScreen,
// чтобы одни и те же значения выглядели одинаково на всех экранах.
import {
  ALL_ZONES,
  BALANCE,
  ZONE_NAMES,
  factionConfig,
  factionGenitive,
  stageAStatBonus,
} from '@urba/shared';
import type {
  CharacterState,
  CharacterStats,
  DerivedStats,
  EquipSlot,
  EquipmentState,
  FactionRef,
  GameState,
  InventoryItem,
  ItemDef,
  StatKey,
} from '@urba/shared';
import { recalcDerived, statName, totalStats } from '@urba/engine';

/** Порядок характеристик в интерфейсе. */
export const STAT_KEYS: StatKey[] = ['strength', 'dexterity', 'intuition', 'intelligence'];

/** Названия характеристик в родительном падеже для строки «Бонус фракции: +1 сила». */
const STAT_BONUS_LABELS: Record<StatKey, string> = {
  strength: 'сила',
  dexterity: 'ловкость',
  intuition: 'интуиция',
  intelligence: 'интеллект',
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Число характеристики: целое — без дробной части, иначе один знак после запятой. */
export function formatNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Диапазон урона: 5.5–11, 6–12, 2–4. */
export function formatDamageRange(min: number, max: number): string {
  return `${formatNumber(min)}–${formatNumber(max)}`;
}

/** Шанс в долях единицы → проценты с одним десятичным знаком: 0.054 → «5.4%», 0.22 → «22.0%». */
export function formatChance(chance: number): string {
  const percent = Math.round(chance * 1000) / 10;
  return `${percent.toFixed(1)}%`;
}

/** Дробный бонус → проценты со знаком: 0.1 → «+10%». */
export function formatPercentBonus(fraction: number): string {
  const percent = Math.round(fraction * 1000) / 10;
  return `${percent > 0 ? '+' : ''}${formatNumber(percent)}%`;
}

/** Разница шансов в процентных пунктах: 0.15 → «+15 п.п.». */
export function formatPercentagePoints(delta: number): string {
  const points = Math.round(delta * 1000) / 10;
  return `${points > 0 ? '+' : ''}${formatNumber(points)} п.п.`;
}

/**
 * Бонус к характеристике от надетой экипировки (только базовые сила/ловкость/интуиция/интеллект).
 * Базовое значение хранится в character.stats и уже включает бонус фракции; экипировка показывается отдельно.
 */
export function equipmentStatBonus(stats: CharacterStats, equipment: EquipmentState, stat: StatKey): number {
  const total = totalStats(stats, equipment);
  return total[stat] - stats[stat];
}

/** Прибавка к характеристике от новой фракции (#12); у нейтрала и старых ID — 0. */
export function factionStatBonus(faction: FactionRef | undefined, stat: StatKey): number {
  return stageAStatBonus(faction)[stat];
}

/**
 * Строки о фракционных бонусах, которые не видны в самих характеристиках:
 * — Осколки: «Базовый урон 5–10 · бонус Осколков +10%» (урон в derived — до фракционного множителя);
 * — Пепел (#12): «Крит 7.0% → 22.0% (+15 п.п.)» (база = итог минус critBonus, с зажимом);
 * — Устав/Контур/Анархия/Осколки: прибавки к HP/заряду и характеристикам.
 * Для нейтрала и новых фракций #12 работает тот же расчёт по factionConfig;
 * старые v2-ID (Ковчег, Пепел-урон, Ржавые) остаются для контрольных образцов.
 */
export function factionBonusLines(faction: FactionRef | undefined, derived: DerivedStats): string[] {
  const cfg = factionConfig(faction);
  const lines: string[] = [];
  const genitive = factionGenitive(faction);

  if (cfg.damageMultiplier !== 1) {
    lines.push(
      `Базовый урон ${formatDamageRange(derived.minDamage, derived.maxDamage)} · бонус ${genitive} ${formatPercentBonus(cfg.damageMultiplier - 1)}`,
    );
  }
  if (cfg.critBonus !== 0) {
    const baseCrit = clamp(derived.critChance - cfg.critBonus, 0, BALANCE.combat.maxChance);
    lines.push(
      `Крит ${formatChance(baseCrit)} → ${formatChance(derived.critChance)} (${formatPercentagePoints(derived.critChance - baseCrit)})`,
    );
  }

  const parts: string[] = [];
  for (const key of STAT_KEYS) {
    const value = cfg.statBonus[key] ?? 0;
    if (value !== 0) parts.push(`${value > 0 ? '+' : ''}${formatNumber(value)} ${STAT_BONUS_LABELS[key]}`);
  }
  if (cfg.hpBonus !== 0) parts.push(`${cfg.hpBonus > 0 ? '+' : ''}${formatNumber(cfg.hpBonus)} здоровья`);
  if (cfg.spiritBonus !== 0) parts.push(`${cfg.spiritBonus > 0 ? '+' : ''}${formatNumber(cfg.spiritBonus)} к запасу заряда`);
  if (parts.length > 0) lines.push(`Бонус фракции: ${parts.join(', ')}`);

  return lines;
}

/** Эффект расходника строками: «Восстанавливает 30 здоровья», «+15 ед. заряда». */
export function itemEffectLines(item: ItemDef): string[] {
  const lines: string[] = [];
  if (item.use?.hp) lines.push(`Восстанавливает ${formatNumber(item.use.hp)} здоровья`);
  if (item.use?.spirit) lines.push(`+${formatNumber(item.use.spirit)} ед. заряда`);
  return lines;
}

/** Изменение одного показателя при сравнении экипировки. */
export interface ComparisonRow {
  label: string;
  cur: string;
  next: string;
  /** 1 — показатель вырос, −1 — снизился. Строки без видимых изменений не создаются. */
  better: number;
}

/**
 * Сравнивает два набора производных характеристик. В список попадают только показатели,
 * у которых отличается отображаемое значение (поэтому «5% → 5%» при росте ловкости не появится).
 */
function diffDerivedRows(cur: DerivedStats, next: DerivedStats): ComparisonRow[] {
  const rows: ComparisonRow[] = [];

  const push = (label: string, curValue: number, nextValue: number, format: (value: number) => string) => {
    const curText = format(curValue);
    const nextText = format(nextValue);
    if (curText === nextText) return;
    rows.push({
      label,
      cur: curText,
      next: nextText,
      better: nextValue > curValue ? 1 : nextValue < curValue ? -1 : 0,
    });
  };

  push('Урон мин.', cur.minDamage, next.minDamage, formatNumber);
  push('Урон макс.', cur.maxDamage, next.maxDamage, formatNumber);
  for (const zone of ALL_ZONES) {
    push(`Броня: ${ZONE_NAMES[zone]}`, cur.armor[zone] ?? 0, next.armor[zone] ?? 0, formatNumber);
  }
  push('Макс. здоровье', cur.maxHp, next.maxHp, formatNumber);
  push('Макс. заряд', cur.maxSpirit, next.maxSpirit, formatNumber);
  push('Крит', cur.critChance, next.critChance, formatChance);
  push('Уклонение', cur.dodgeChance, next.dodgeChance, formatChance);
  push('Парирование', cur.parryChance, next.parryChance, formatChance);

  return rows;
}

/** Предмет, который «примеряем» в слот (uid для расчёта не важен). */
function asPreviewItem(item: ItemDef, slot: EquipSlot): InventoryItem {
  return { ...item, slot, uid: 'preview' };
}

/**
 * Что изменится, если надеть предмет в его слот вместо текущего (для сумки и торговца).
 * Для расходников и квестовых предметов возвращает пустой список — для них есть itemEffectLines.
 */
export function buildComparisonRows(game: GameState, item: ItemDef): ComparisonRow[] {
  if (!item.slot || item.kind === 'consumable' || item.kind === 'quest') return [];
  const current = recalcDerived(game.character, game.equipment);
  const nextEquipment: EquipmentState = { ...game.equipment, [item.slot]: asPreviewItem(item, item.slot) };
  const next = recalcDerived(game.character, nextEquipment);
  return diffDerivedRows(current, next);
}

/** Что изменится, если снять предмет из слота (для выбранного надетого предмета). */
export function buildUnequipComparisonRows(game: GameState, slot: EquipSlot): ComparisonRow[] {
  const current = recalcDerived(game.character, game.equipment);
  const nextEquipment: EquipmentState = { ...game.equipment };
  delete nextEquipment[slot];
  const next = recalcDerived(game.character, nextEquipment);
  return diffDerivedRows(current, next);
}

/** Предварительный расчёт прибавки за одно свободное очко. */
export interface StatPointPreview {
  stat: StatKey;
  statLabel: string;
  from: number;
  to: number;
  changes: string[];
  /** Готовая строка: «Сила 6 → 7: здоровье 80 → 84, урон 5.5–11 → 6–12, парирование 4.1% → 4.4%». */
  summary: string;
}

/**
 * Считает, что изменится при вложении одного очка в базовую характеристику:
 * здоровье/урон/парирование (сила), уклонение (ловкость), крит (интуиция), запас заряда (интеллект).
 * Ничего не мутирует и не тратит очко — только предпросмотр.
 */
export function buildStatPointPreview(
  character: Pick<CharacterState, 'stats' | 'level' | 'faction'>,
  equipment: EquipmentState,
  stat: StatKey,
): StatPointPreview {
  const from = character.stats[stat];
  const to = from + 1;
  const before = recalcDerived(character, equipment);
  const after = recalcDerived(
    { ...character, stats: { ...character.stats, [stat]: to } },
    equipment,
  );

  const changes: string[] = [];
  if (before.maxHp !== after.maxHp) changes.push(`здоровье ${before.maxHp} → ${after.maxHp}`);
  if (before.minDamage !== after.minDamage || before.maxDamage !== after.maxDamage) {
    changes.push(
      `урон ${formatDamageRange(before.minDamage, before.maxDamage)} → ${formatDamageRange(after.minDamage, after.maxDamage)}`,
    );
  }
  if (before.maxSpirit !== after.maxSpirit) changes.push(`запас заряда ${before.maxSpirit} → ${after.maxSpirit}`);
  const critFrom = formatChance(before.critChance);
  const critTo = formatChance(after.critChance);
  if (critFrom !== critTo) changes.push(`крит ${critFrom} → ${critTo}`);
  const dodgeFrom = formatChance(before.dodgeChance);
  const dodgeTo = formatChance(after.dodgeChance);
  if (dodgeFrom !== dodgeTo) changes.push(`уклонение ${dodgeFrom} → ${dodgeTo}`);
  const parryFrom = formatChance(before.parryChance);
  const parryTo = formatChance(after.parryChance);
  if (parryFrom !== parryTo) changes.push(`парирование ${parryFrom} → ${parryTo}`);

  const statLabel = statName(stat);
  const summary = `${statLabel} ${from} → ${to}: ${
    changes.length > 0 ? changes.join(', ') : 'характеристики не изменятся'
  }`;

  return { stat, statLabel, from, to, changes, summary };
}
