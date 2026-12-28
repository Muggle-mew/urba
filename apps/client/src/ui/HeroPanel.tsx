// Панель персонажа для десктопного экрана локации: «бумажный» силуэт — герой крупно в центре,
// слоты снаряжения столбцами слева и справа (как в классических RPG). Наведение/фокус на слот
// показывает плавающую подсказку: урон оружия, броня по зонам, бонусы, требования, качество.
import { useState } from 'react';
import { FACTIONS, PLAYER_SPRITE, SLOT_NAMES, ZONE_NAMES } from '@urba/shared';
import type { EquipSlot, GameState, ItemDef } from '@urba/shared';
import { expForLevel, recalcDerived, statName } from '@urba/engine';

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
export function itemDetailLines(item: ItemDef): string[] {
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
      const text = PERCENT_BONUSES.has(key) ? `${label} +${Math.round(value * 100)}%` : `${label} +${value}`;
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
    case 'armor':
      return '🛡';
    case 'shield':
      return '🛡';
    case 'consumable':
      return '🧪';
    case 'quest':
      return '📜';
  }
}

interface Props {
  game: GameState;
  onOpenInventory: () => void;
}

interface TipState {
  slot: EquipSlot;
  x: number;
  y: number;
}

export function HeroPanel({ game, onOpenInventory }: Props) {
  const [tip, setTip] = useState<TipState | null>(null);
  const derived = recalcDerived(game.character, game.equipment);
  const faction = FACTIONS[game.character.faction];
  const expNeeded = expForLevel(game.character.level);
  const expPercent = Math.min(100, Math.round((game.character.exp / expNeeded) * 100));
  const hpPercent = Math.max(0, Math.min(100, (game.character.hp / derived.maxHp) * 100));
  const spiritPercent = Math.max(0, Math.min(100, (game.character.spirit / derived.maxSpirit) * 100));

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
            <span className="hero-faction">{faction.title} · уровень {game.character.level}</span>
          </div>
          <div className="hero-vitals">
            <div className="vital-row">
              <span>Здоровье</span>
              <span className="stat-value">{game.character.hp} / {derived.maxHp}</span>
            </div>
            <div className="bar bar-hp">
              <div className="bar-fill" style={{ width: `${hpPercent}%` }} />
            </div>
            <div className="vital-row">
              <span>Заряд</span>
              <span className="stat-value">{game.character.spirit} / {derived.maxSpirit}</span>
            </div>
            <div className="bar bar-spirit">
              <div className="bar-fill" style={{ width: `${spiritPercent}%` }} />
            </div>
            <div className="vital-row">
              <span>Опыт</span>
              <span className="stat-value">{game.character.exp} / {expNeeded}</span>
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
        <div className="quickstat"><span>Урон</span><b>{derived.minDamage}–{derived.maxDamage}</b></div>
        <div className="quickstat"><span>Крит</span><b>{Math.round(derived.critChance * 100)}%</b></div>
        <div className="quickstat"><span>Уклонение</span><b>{Math.round(derived.dodgeChance * 100)}%</b></div>
        <div className="quickstat"><span>Парирование</span><b>{Math.round(derived.parryChance * 100)}%</b></div>
        <div className="quickstat"><span>Сила</span><b>{game.character.stats.strength}</b></div>
        <div className="quickstat"><span>Ловкость</span><b>{game.character.stats.dexterity}</b></div>
        <div className="quickstat"><span>Интуиция</span><b>{game.character.stats.intuition}</b></div>
        <div className="quickstat"><span>Интеллект</span><b>{game.character.stats.intelligence}</b></div>
      </div>

      <button type="button" className="btn btn-primary btn-wide hero-inv-btn" onClick={onOpenInventory}>
        Инвентарь и снаряжение
      </button>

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
