import { useMemo, useState } from 'react';
import {
  ABILITY_BY_ID,
  ALL_ZONES,
  BALANCE,
  COMBO_BY_ID,
  PLAYER_SPRITE,
  PLAYER_ABILITY_IDS,
  SLOT_NAMES,
  ZONE_NAMES,
  getItemDef,
} from '@urba/shared';
import type { EquipSlot, EquipmentState, GameState, InventoryItem, StatKey } from '@urba/shared';
import {
  checkRequirements,
  equipItem,
  recalcDerived,
  spendStatPoint,
  statName,
  unequipItem,
  upgradeItem,
  consumeItem,
} from '@urba/engine';

interface Props {
  game: GameState;
  onChange: (state: GameState) => void;
  onBack: () => void;
}

const SLOTS: EquipSlot[] = ['weapon', 'shield', 'head', 'chest', 'waist', 'legs'];
const STAT_KEYS: StatKey[] = ['strength', 'dexterity', 'intuition', 'intelligence'];

type Selection = { from: 'inv'; uid: string } | { from: 'slot'; slot: EquipSlot } | null;

function itemIcon(item: InventoryItem): string {
  switch (item.kind) {
    case 'weapon':
      return '⚔';
    case 'armor':
    case 'shield':
      return '🛡';
    case 'consumable':
      return '🧪';
    default:
      return '📜';
  }
}

function equipmentWithoutCurrent(game: GameState, slot: EquipSlot | undefined): EquipmentState {
  const copy: EquipmentState = { ...game.equipment };
  if (slot) delete copy[slot];
  return copy;
}

export function InventoryScreen({ game, onChange, onBack }: Props) {
  const [selected, setSelected] = useState<Selection>(null);
  const [message, setMessage] = useState<string | null>(null);

  const derived = useMemo(() => recalcDerived(game.character, game.equipment), [game.character, game.equipment]);

  const selectedItem: InventoryItem | null = useMemo(() => {
    if (!selected) return null;
    if (selected.from === 'inv') return game.inventory.find((i) => i.uid === selected.uid) ?? null;
    return game.equipment[selected.slot] ?? null;
  }, [selected, game.inventory, game.equipment]);

  const comparison = useMemo(() => {
    if (!selectedItem) return null;
    if (selected?.from === 'inv') {
      if (!selectedItem.slot || selectedItem.kind === 'consumable' || selectedItem.kind === 'quest') return null;
      const nextEquip = { ...equipmentWithoutCurrent(game, selectedItem.slot), [selectedItem.slot]: selectedItem };
      return recalcDerived(game.character, nextEquip);
    }
    if (selected?.from === 'slot') {
      const nextEquip = equipmentWithoutCurrent(game, selected.slot);
      return recalcDerived(game.character, nextEquip);
    }
    return null;
  }, [selected, selectedItem, game]);

  const flash = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage((m) => (m === text ? null : m)), 2500);
  };

  const handleEquip = (uid: string) => {
    const res = equipItem(game, uid);
    if (!res.ok) {
      flash(res.error ?? 'Не удалось экипировать предмет');
      return;
    }
    onChange(res.state);
    setSelected(null);
  };

  const handleUnequip = (slot: EquipSlot) => {
    const res = unequipItem(game, slot);
    if (!res.ok) {
      flash(res.error ?? 'Не удалось снять предмет');
      return;
    }
    onChange(res.state);
    setSelected(null);
  };

  const handleUse = (uid: string) => {
    const res = consumeItem(game, uid);
    if (!res.ok) {
      flash(res.error ?? 'Не удалось использовать предмет');
      return;
    }
    onChange(res.state);
    setSelected(null);
  };

  const handleUpgrade = (uid: string) => {
    const res = upgradeItem(game, uid);
    if (!res.ok) {
      flash(res.error ?? 'Не удалось улучшить предмет');
      return;
    }
    onChange(res.state);
    flash('Предмет улучшен!');
  };

  const handleStat = (stat: StatKey) => {
    if (game.character.freePoints <= 0) return;
    onChange(spendStatPoint(game, stat));
  };

  const reqCheck = selected?.from === 'inv' && selectedItem ? checkRequirements(selectedItem, game) : null;
  const equippedAbilities = PLAYER_ABILITY_IDS.map((id) => ABILITY_BY_ID[id]).filter(Boolean);
  const comboList = Object.values(COMBO_BY_ID);

  const deltaRows: { label: string; cur: string; next: string; better: number }[] = [];
  if (comparison) {
    const push = (label: string, cur: number, next: number) => {
      if (cur === next) return;
      deltaRows.push({
        label,
        cur: String(cur),
        next: String(next),
        better: next > cur ? 1 : -1,
      });
    };
    push('Урон мин.', derived.minDamage, comparison.minDamage);
    push('Урон макс.', derived.maxDamage, comparison.maxDamage);
    for (const z of ALL_ZONES) {
      push(`Броня: ${ZONE_NAMES[z]}`, derived.armor[z], comparison.armor[z]);
    }
    push('Макс. здоровье', derived.maxHp, comparison.maxHp);
    push('Макс. заряд', derived.maxSpirit, comparison.maxSpirit);
    deltaRows.push({ label: 'Крит, %', cur: String(Math.round(derived.critChance * 100)), next: String(Math.round(comparison.critChance * 100)), better: comparison.critChance > derived.critChance ? 1 : comparison.critChance < derived.critChance ? -1 : 0 });
    deltaRows.push({ label: 'Уклонение, %', cur: String(Math.round(derived.dodgeChance * 100)), next: String(Math.round(comparison.dodgeChance * 100)), better: comparison.dodgeChance > derived.dodgeChance ? 1 : comparison.dodgeChance < derived.dodgeChance ? -1 : 0 });
    deltaRows.push({ label: 'Парирование, %', cur: String(Math.round(derived.parryChance * 100)), next: String(Math.round(comparison.parryChance * 100)), better: comparison.parryChance > derived.parryChance ? 1 : comparison.parryChance < derived.parryChance ? -1 : 0 });
  }

  return (
    <div className="inventory-screen">
      <header className="top-bar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Инвентарь и снаряжение</span>
        </div>
        <div className="top-bar-right">
          <span className="gold-badge">🪙 {game.gold}</span>
          <button type="button" className="btn btn-primary btn-small" onClick={onBack}>
            К локации
          </button>
        </div>
      </header>

      {message && (
        <div className="banner banner-error" role="alert">
          <span>{message}</span>
        </div>
      )}

      <main className="inventory-layout">
        <section className="inv-col hero-col">
          <div className="hero-card">
            <div className="hero-avatar">
              <img className="hero-avatar-img" src={PLAYER_SPRITE} alt="" draggable={false} />
            </div>
            <div className="hero-meta">
              <div className="hero-name">{game.character.name}</div>
              <div className="hero-faction">Уровень {game.character.level} · свободных очков: {game.character.freePoints}</div>
            </div>
          </div>

          <div className="stat-block">
            <div className="stat-line">
              <span>Здоровье</span>
              <span className="stat-value">{game.character.hp} / {derived.maxHp}</span>
            </div>
            <div className="bar bar-hp">
              <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(100, (game.character.hp / derived.maxHp) * 100))}%` }} />
            </div>
            <div className="stat-line">
              <span>Заряд</span>
              <span className="stat-value">{game.character.spirit} / {derived.maxSpirit}</span>
            </div>
            <div className="bar bar-spirit">
              <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(100, (game.character.spirit / derived.maxSpirit) * 100))}%` }} />
            </div>
          </div>

          <div className="section-title">Характеристики</div>
          <div className="char-list">
            {STAT_KEYS.map((k) => (
              <div key={k} className="char-row">
                <span className="char-label">{statName(k)}</span>
                <span className="char-value">{game.character.stats[k]}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-round"
                  disabled={game.character.freePoints <= 0}
                  aria-label={`Увеличить: ${statName(k)}`}
                  onClick={() => handleStat(k)}
                >
                  +
                </button>
              </div>
            ))}
          </div>

          <div className="stat-grid">
            <div className="stat-cell"><div className="stat-k">Урон</div><div className="stat-v">{derived.minDamage}–{derived.maxDamage}</div></div>
            <div className="stat-cell"><div className="stat-k">Крит</div><div className="stat-v">{Math.round(derived.critChance * 100)}%</div></div>
            <div className="stat-cell"><div className="stat-k">Уклонение</div><div className="stat-v">{Math.round(derived.dodgeChance * 100)}%</div></div>
            <div className="stat-cell"><div className="stat-k">Парирование</div><div className="stat-v">{Math.round(derived.parryChance * 100)}%</div></div>
          </div>
          <div className="armor-list">
            <div className="section-title small">Броня по зонам</div>
            {([1, 2, 3, 4] as const).map((z) => (
              <div key={z} className="armor-row">
                <span>{ZONE_NAMES[z]}</span>
                <span className="armor-val">{derived.armor[z]}</span>
              </div>
            ))}
          </div>

          <div className="section-title small">Изученные приёмы</div>
          <div className="ability-mini-list">
            {equippedAbilities.map((a) => (
              <div key={a.id} className="ability-mini">
                <span>{a.name}</span>
                <span className="muted">({a.spiritCost} заряда)</span>
              </div>
            ))}
          </div>
          <div className="section-title small">Связки</div>
          <div className="ability-mini-list">
            {comboList.map((c) => (
              <div key={c.id} className="ability-mini">
                <span>{c.name}</span>
                <span className="muted">({c.spiritCost} заряда)</span>
              </div>
            ))}
          </div>
        </section>

        <section className="inv-col equip-col">
          <div className="section-title">Экипировка</div>
          <div className="slot-list">
            {SLOTS.map((slot) => {
              const item = game.equipment[slot];
              const isSel = selected?.from === 'slot' && selected.slot === slot;
              return (
                <button
                  key={slot}
                  type="button"
                  className={`slot-card ${isSel ? 'selected' : ''} ${item ? '' : 'empty'}`}
                  onClick={() => setSelected(item ? { from: 'slot', slot } : null)}
                >
                  <div className="slot-name">{SLOT_NAMES[slot]}</div>
                  {item ? (
                    <>
                      <div className="slot-item">
                        {item.icon ? (
                          <img className="item-icon-img slot-icon-img" src={item.icon} alt="" draggable={false} />
                        ) : (
                          itemIcon(item)
                        )}{' '}
                        {item.name}
                      </div>
                      <div className="slot-meta">качество {item.quality} · прочность {item.durability}/{item.maxDurability}</div>
                    </>
                  ) : (
                    <div className="slot-empty">пусто</div>
                  )}
                </button>
              );
            })}
          </div>

          <div className="section-title mt">Сумка <span className="muted">({game.inventory.length} / {BALANCE.inventory.maxSlots})</span></div>
          <div className="inv-grid">
            {game.inventory.length === 0 && <div className="hint-text">Сумка пуста.</div>}
            {game.inventory.map((item) => {
              const isSel = selected?.from === 'inv' && selected.uid === item.uid;
              return (
                <button
                  key={item.uid}
                  type="button"
                  title={item.name}
                  className={`inv-cell ${isSel ? 'selected' : ''}`}
                  onClick={() => setSelected({ from: 'inv', uid: item.uid })}
                >
                  <span className="inv-icon">
                    {item.icon ? (
                      <img className="item-icon-img inv-icon-img" src={item.icon} alt="" draggable={false} />
                    ) : (
                      itemIcon(item)
                    )}
                  </span>
                  <span className="inv-name">{item.name}</span>
                  {item.kind === 'quest' && <span className="inv-tag">задание</span>}
                </button>
              );
            })}
          </div>
        </section>

        <section className="inv-col detail-col">
          <div className="section-title">Предмет</div>
          {!selectedItem && <div className="hint-text">Выберите предмет в сумке или слоте экипировки, чтобы увидеть подробности, сравнение и действия.</div>}
          {selectedItem && (
            <div className="detail-card">
              <div className="detail-head">
                <span className="detail-icon">
                  {selectedItem.icon ? (
                    <img className="item-icon-img detail-icon-img" src={selectedItem.icon} alt="" draggable={false} />
                  ) : (
                    itemIcon(selectedItem)
                  )}
                </span>
                <div>
                  <div className="detail-name">{selectedItem.name}</div>
                  <div className="detail-sub">
                    {selectedItem.kind === 'weapon' ? 'Оружие' : selectedItem.kind === 'armor' ? 'Броня' : selectedItem.kind === 'shield' ? 'Щит' : selectedItem.kind === 'consumable' ? 'Расходник' : 'Квестовый предмет'}
                    {selectedItem.slot ? ` · ${SLOT_NAMES[selectedItem.slot]}` : ''} · качество {selectedItem.quality}
                  </div>
                </div>
              </div>
              <p className="detail-desc">{selectedItem.description}</p>
              <div className="detail-stats">
                {selectedItem.damageMin !== undefined && (
                  <div><span>Урон</span><b>{selectedItem.damageMin}–{selectedItem.damageMax}</b></div>
                )}
                {selectedItem.armor && ALL_ZONES.filter((z) => (selectedItem.armor?.[z] ?? 0) > 0).map((z) => (
                  <div key={z}><span>Броня: {ZONE_NAMES[z]}</span><b>+{selectedItem.armor?.[z]}</b></div>
                ))}
                {selectedItem.bonuses && Object.entries(selectedItem.bonuses).map(([k, v]) => (
                  <div key={k}><span>{bonusLabel(k)}</span><b>+{typeof v === 'number' && (k === 'critChance' || k === 'dodgeChance' || k === 'parryChance') ? `${Math.round(v * 100)}%` : v}</b></div>
                ))}
                <div><span>Прочность</span><b>{selectedItem.durability} / {selectedItem.maxDurability}</b></div>
                <div><span>Цена / продажа</span><b>{selectedItem.price} / {selectedItem.sellPrice} 🪙</b></div>
              </div>
              {selectedItem.requirements && (
                <div className={`req-box ${reqCheck && !reqCheck.ok ? 'req-bad' : ''}`}>
                  Требования:{' '}
                  {selectedItem.requirements.level ? `уровень ${selectedItem.requirements.level}` : ''}
                  {selectedItem.requirements.level && selectedItem.requirements.stats ? ', ' : ''}
                  {selectedItem.requirements.stats
                    ? Object.entries(selectedItem.requirements.stats)
                        .map(([k, v]) => `${statName(k)} ${v}`)
                        .join(', ')
                    : ''}
                  {reqCheck && !reqCheck.ok && <div className="req-reason">{reqCheck.reason}</div>}
                </div>
              )}
              {selectedItem.use && (
                <div className="req-box">
                  При использовании: {selectedItem.use.hp ? `+${selectedItem.use.hp} здоровья` : ''}
                  {selectedItem.use.spirit ? `+${selectedItem.use.spirit} заряда` : ''}
                </div>
              )}
              {selectedItem.upgradesTo && getItemDef(selectedItem.upgradesTo) && (
                <div className="req-box">
                  Улучшение: «{getItemDef(selectedItem.upgradesTo)!.name}» за {selectedItem.upgradeCost ?? 0} 🪙
                </div>
              )}
            </div>
          )}

          {comparison && (
            <div className="compare-box">
              <div className="section-title small">Изменение характеристик</div>
              {deltaRows.length === 0 && <div className="hint-text small">Характеристики не изменятся.</div>}
              {deltaRows.map((row) => (
                <div key={row.label} className={`compare-row ${row.better > 0 ? 'better' : row.better < 0 ? 'worse' : ''}`}>
                  <span>{row.label}</span>
                  <span>{row.cur} → {row.next}</span>
                </div>
              ))}
            </div>
          )}

          {selectedItem && (
            <div className="detail-actions">
              {selected?.from === 'inv' && selectedItem.slot && (
                <button type="button" className="btn btn-primary" disabled={Boolean(reqCheck && !reqCheck.ok)} onClick={() => handleEquip(selectedItem.uid)}>
                  Экипировать
                </button>
              )}
              {selected?.from === 'slot' && (
                <button type="button" className="btn btn-primary" onClick={() => handleUnequip(selected.slot)}>
                  Снять
                </button>
              )}
              {selected?.from === 'inv' && selectedItem.kind === 'consumable' && (
                <button type="button" className="btn btn-primary" onClick={() => handleUse(selectedItem.uid)}>
                  Использовать
                </button>
              )}
              {selectedItem.upgradesTo && getItemDef(selectedItem.upgradesTo) && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={game.gold < (selectedItem.upgradeCost ?? 0)}
                  title={`Стоимость улучшения: ${selectedItem.upgradeCost ?? 0} крышек`}
                  onClick={() => handleUpgrade(selectedItem.uid)}
                >
                  Улучшить за {selectedItem.upgradeCost ?? 0} 🪙
                </button>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function bonusLabel(key: string): string {
  switch (key) {
    case 'strength':
      return 'Сила';
    case 'dexterity':
      return 'Ловкость';
    case 'intuition':
      return 'Интуиция';
    case 'intelligence':
      return 'Интеллект';
    case 'maxHp':
      return 'Макс. здоровье';
    case 'maxSpirit':
      return 'Макс. заряд';
    case 'critChance':
      return 'Шанс крита';
    case 'dodgeChance':
      return 'Шанс уклонения';
    case 'parryChance':
      return 'Шанс парирования';
    default:
      return key;
  }
}
