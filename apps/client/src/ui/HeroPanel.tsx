// Панель персонажа для десктопного экрана локации: «бумажный» силуэт — герой крупно в центре,
// слоты снаряжения столбцами слева и справа (как в классических RPG). Наведение/фокус на слот
// показывает плавающую подсказку: урон оружия, броня по зонам, бонусы, требования, качество.
import { useState } from 'react';
import {
  BALANCE,
  PLAYER_SPRITE,
  SLOT_NAMES,
  WORLD_SAVE_VERSION,
  WORLD21_MAX_LEVEL,
  ZONE_NAMES,
  factionConfig,
  worldExpForLevel,
} from '@urba/shared';
import type { EquipSlot, GameState, ItemDef } from '@urba/shared';
import { expForLevel, recalcDerived, statName } from '@urba/engine';
import {
  STAT_KEYS,
  equipmentStatBonus,
  factionBonusLines,
  factionStatBonus,
  formatChance,
  formatDamageRange,
  formatNumber,
  formatPercentBonus,
} from './statFormat';
import './stats.css';

/** Слоты слева и справа от героя. */
const LEFT_SLOTS: EquipSlot[] = ['weapon', 'head', 'waist'];
const RIGHT_SLOTS: EquipSlot[] = ['shield', 'chest', 'legs'];

const BONUS_LABELS: Record<string, string> = {
  strength: 'Сила',
  dexterity: 'Ловкость',
  intuition: 'Интуиция',
  intelligence: 'Интеллект',
  maxHp: 'Здоровье',
  maxSpirit: 'Заряд',
  critChance: 'Крит',
  dodgeChance: 'Уклонение',
  parryChance: 'Парирование',
};

const PERCENT_BONUSES = new Set(['critChance', 'dodgeChance', 'parryChance']);

function kindLabel(item: ItemDef): string {
  switch (item.kind) {
    case 'weapon':
      return 'Оружие';
    case 'armor':
      return 'Броня';
    case 'shield':
      return 'Щит';
    case 'consumable':
      return 'Расходник';
    case 'quest':
      return 'Квестовый предмет';
  }
}

/** Строки характеристик предмета для подсказки: урон, броня по зонам, бонусы, применение, требования. */
function itemDetailLines(item: ItemDef): string[] {
  const lines: string[] = [];
  if (item.kind === 'weapon' && item.damageMin !== undefined && item.damageMax !== undefined) {
    lines.push(`Урон: ${item.damageMin}–${item.damageMax}`);
  }
  if (item.armor) {
    const parts = ([1, 2, 3, 4] as const)
      .filter((z) => (item.armor?.[z] ?? 0) > 0)
      .map((z) => `${ZONE_NAMES[z]} +${item.armor?.[z]}`);
    if (parts.length > 0) lines.push(`Броня: ${parts.join(', ')}`);
  }
  if (item.bonuses) {
    for (const [key, value] of Object.entries(item.bonuses)) {
      if (!value) continue;
      const label = BONUS_LABELS[key] ?? key;
      const text = PERCENT_BONUSES.has(key) ? `${label} +${formatChance(value)}` : `${label} +${formatNumber(value)}`;
      lines.push(text);
    }
  }
  if (item.use?.hp) lines.push(`Восстановление здоровья: +${item.use.hp}`);
  if (item.use?.spirit) lines.push(`Восстановление заряда: +${item.use.spirit}`);
  if (item.requirements?.level) lines.push(`Требуется уровень: ${item.requirements.level}`);
  if (item.requirements?.stats) {
    for (const [key, value] of Object.entries(item.requirements.stats)) {
      if (value) lines.push(`Требуется ${statName(key)}: ${value}`);
    }
  }
  lines.push(`Качество ${item.quality} · прочность ${item.durability}/${item.maxDurability}`);
  return lines;
}

function kindEmoji(item: ItemDef | undefined): string {
  if (!item) return '—';
  switch (item.kind) {
    case 'weapon':
      return '⚔';
    case 'shield':
      return 'Щ';
    case 'armor':
      switch (item.slot) {
        case 'head':
          return 'Г';
        case 'chest':
          return 'Б';
        case 'waist':
          return 'Ж';
        case 'legs':
          return 'Н';
        default:
          return 'Б';
      }
    case 'consumable':
      return '🧪';
    case 'quest':
      return '📜';
  }
}

interface Props {
  game: GameState;
  onOpenInventory: () => void;
  onOpenLore: () => void;
}

interface TipState {
  slot: EquipSlot;
  x: number;
  y: number;
}

export function HeroPanel({ game, onOpenInventory, onOpenLore }: Props) {
  const [tip, setTip] = useState<TipState | null>(null);
  const derived = recalcDerived(game.character, game.equipment);
  const faction = factionConfig(game.character.faction);
  // #21: у мира до 30-го уровня своя шкала; старые профили показывают прежний порог.
  const expNeeded = game.version >= WORLD_SAVE_VERSION
    ? worldExpForLevel(game.character.level)
    : expForLevel(game.character.level);
  const isWorldMax = game.version >= WORLD_SAVE_VERSION && game.character.level >= WORLD21_MAX_LEVEL;
  const expPercent = isWorldMax ? 100 : Math.min(100, Math.round((game.character.exp / expNeeded) * 100));
  const hpPercent = Math.max(0, Math.min(100, (game.character.hp / derived.maxHp) * 100));
  const spiritPercent = Math.max(0, Math.min(100, (game.character.spirit / derived.maxSpirit) * 100));
  const factionLines = factionBonusLines(game.character.faction, derived);
  // Бонусы, которые иначе «теряются» в краткой сводке: множитель урона Осколков и база крита Пепла (#12).
  const damageBonusLine = factionLines.find((line) => line.startsWith('Базовый урон'));
  const critBonusLine = factionLines.find((line) => line.startsWith('Крит '));
  const baseCrit = Math.max(0, Math.min(BALANCE.combat.maxChance, derived.critChance - faction.critBonus));
  const hpTitle = `Макс. здоровье ${derived.maxHp}${
    faction.hpBonus !== 0 ? ` · бонус фракции «${faction.title}»: +${formatNumber(faction.hpBonus)}` : ''
  }`;
  const spiritTitle = `Макс. заряд ${derived.maxSpirit}${
    faction.spiritBonus !== 0 ? ` · бонус фракции «${faction.title}»: +${formatNumber(faction.spiritBonus)}` : ''
  }`;

  const showTip = (slot: EquipSlot, el: HTMLElement) => {
    if (!game.equipment[slot]) {
      setTip(null);
      return;
    }
    const r = el.getBoundingClientRect();
    const tipW = 252;
    const tipH = 200;
    const isLeft = LEFT_SLOTS.includes(slot);
    // Слоты слева — подсказка справа от них, слоты справа — слева; если не влезает, отражаем.
    let x = isLeft ? r.right + 10 : r.left - tipW - 10;
    if (x + tipW > window.innerWidth - 8) x = Math.max(8, r.left - tipW - 10);
    if (x < 8) x = Math.min(window.innerWidth - tipW - 8, r.right + 10);
    const y = Math.max(8, Math.min(window.innerHeight - tipH - 8, r.top - 24));
    setTip({ slot, x, y });
  };

  const renderSlot = (slot: EquipSlot) => {
    const item = game.equipment[slot];
    return (
      <div
        key={slot}
        className={`equip-slot doll-slot${item ? '' : ' empty'}`}
        tabIndex={0}
        role="group"
        aria-label={`${SLOT_NAMES[slot]}: ${item ? item.name : 'пусто'}`}
        onMouseEnter={(e) => showTip(slot, e.currentTarget)}
        onMouseLeave={() => setTip(null)}
        onFocus={(e) => showTip(slot, e.currentTarget)}
        onBlur={() => setTip(null)}
      >
        <div className="equip-slot-head">{SLOT_NAMES[slot]}</div>
        <div className="equip-slot-body">
          <span className="equip-slot-icon">
            {item?.icon ? <img src={item.icon} alt="" draggable={false} /> : kindEmoji(item)}
          </span>
          <span className="equip-slot-name">{item ? item.name : 'пусто'}</span>
        </div>
      </div>
    );
  };

  const tipItem = tip ? game.equipment[tip.slot] : undefined;

  return (
    <aside className="hero-panel" aria-label="Персонаж">
      <div className="hero-panel-top">
        <div className="hero-identity">
          <div className="hero-name-line">
            <span className="hero-name">{game.character.name}</span>
            <span
              className="hero-faction"
              title={[`${faction.title} · уровень ${game.character.level}`, ...factionLines].join('\n')}
            >
              {faction.title} · уровень {game.character.level}
            </span>
            {game.character.freePoints > 0 && (
              <button
                type="button"
                className="hero-points"
                onClick={onOpenInventory}
                title="Открыть инвентарь и распределить свободные очки"
              >
                Свободных очков: <b>{game.character.freePoints}</b> · Распределить
              </button>
            )}
          </div>
          <div className="hero-vitals">
            <div className="vital-row" title={hpTitle}>
              <span>Здоровье</span>
              <span className="stat-value">{game.character.hp} / {derived.maxHp}</span>
            </div>
            <div className="bar bar-hp">
              <div className="bar-fill" style={{ width: `${hpPercent}%` }} />
            </div>
            <div className="vital-row" title={spiritTitle}>
              <span>Заряд</span>
              <span className="stat-value">{game.character.spirit} / {derived.maxSpirit}</span>
            </div>
            <div className="bar bar-spirit">
              <div className="bar-fill" style={{ width: `${spiritPercent}%` }} />
            </div>
            <div className="vital-row">
              <span>Опыт</span>
              <span className="stat-value">{isWorldMax ? 'Максимальный уровень' : `${game.character.exp} / ${expNeeded}`}</span>
            </div>
            <div className="bar bar-exp">
              <div className="bar-fill" style={{ width: `${expPercent}%` }} />
            </div>
          </div>
        </div>
      </div>

      <div className="doll-area">
        <div className="doll-col doll-col-left">{LEFT_SLOTS.map(renderSlot)}</div>
        <div className="doll-center">
          <div className="doll-portrait" title="Ваш персонаж">
            <img src={PLAYER_SPRITE} alt={game.character.name} draggable={false} />
          </div>
        </div>
        <div className="doll-col doll-col-right">{RIGHT_SLOTS.map(renderSlot)}</div>
      </div>

      <div className="hero-quickstats">
        <div
          className="quickstat"
          title={damageBonusLine ?? 'Базовый урон с учётом оружия и силы (до защиты и округления)'}
        >
          <span>
            Урон
            {faction.damageMultiplier !== 1 && (
              <i className="quickstat-tag" title={damageBonusLine}>
                ×{formatNumber(faction.damageMultiplier)} · {formatPercentBonus(faction.damageMultiplier - 1)}
              </i>
            )}
          </span>
          <b>{formatDamageRange(derived.minDamage, derived.maxDamage)}</b>
        </div>
        <div className="quickstat" title={critBonusLine ?? 'Шанс критического удара'}>
          <span>
            Крит
            {critBonusLine && (
              <i className="quickstat-tag" title={critBonusLine}>
                база {formatChance(baseCrit)}
              </i>
            )}
          </span>
          <b>{formatChance(derived.critChance)}</b>
        </div>
        <div className="quickstat"><span>Уклонение</span><b>{formatChance(derived.dodgeChance)}</b></div>
        <div className="quickstat"><span>Парирование</span><b>{formatChance(derived.parryChance)}</b></div>
        {STAT_KEYS.map((key) => {
          const base = game.character.stats[key];
          const bonus = equipmentStatBonus(game.character.stats, game.equipment, key);
          const fbonus = factionStatBonus(game.character.faction, key);
          return (
            <div
              key={key}
              className="quickstat"
              title={`база ${base}, экипировка ${bonus >= 0 ? '+' : ''}${bonus}, фракция ${fbonus >= 0 ? '+' : ''}${fbonus}`}
            >
              <span>{statName(key)}</span>
              <b>
                {base}
                {bonus !== 0 && (
                  <span className="hero-stat-bonus">
                    {' '}
                    {bonus > 0 ? '+' : '−'} {Math.abs(bonus)}
                  </span>
                )}
                {fbonus !== 0 && (
                  <span className="hero-stat-bonus" title="Бонус фракции">
                    {' '}
                    {fbonus > 0 ? '+' : '−'} {Math.abs(fbonus)}
                  </span>
                )}
              </b>
            </div>
          );
        })}
      </div>

      <div className="hero-actions">
        <button type="button" className="btn btn-primary btn-wide hero-inv-btn" onClick={onOpenInventory}>
          Инвентарь и снаряжение
        </button>
        <button type="button" className="btn btn-ghost hero-lore-btn" onClick={onOpenLore} title="Открыть текст мира">
          Лор
        </button>
      </div>

      {tip && tipItem && (
        <div
          className="equip-tooltip equip-tooltip-floating"
          role="tooltip"
          style={{ left: `${tip.x}px`, top: `${tip.y}px` }}
        >
          <div className="equip-tooltip-title">{tipItem.name}</div>
          <div className="equip-tooltip-sub">
            {kindLabel(tipItem)} · {SLOT_NAMES[tip.slot]} · качество {tipItem.quality}
          </div>
          {itemDetailLines(tipItem).map((line, i) => (
            <div key={i} className="equip-tooltip-line">{line}</div>
          ))}
        </div>
      )}
    </aside>
  );
}
