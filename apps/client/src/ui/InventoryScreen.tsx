import { useMemo, useState } from 'react';
import {
  ABILITY_BY_ID,
  ALL_ZONES,
  BALANCE,
  COMBO_BY_ID,
  PLAYER_SPRITE,
  SLOT_NAMES,
  ZONE_NAMES,
  factionConfig,
  getWorldItemDef as getItemDef,
} from '@urba/shared';
import type { EquipSlot, GameState, InventoryItem, StatKey } from '@urba/shared';
import {
  checkRequirements,
  equipItem,
  recalcDerived,
  spendStatPoint,
  statName,
  unequipItem,
  upgradeItem,
  consumeItem,
  getPlayerLoadout,
  worldFlushPendingRewards,
} from '@urba/engine';
import {
  STAT_KEYS,
  buildComparisonRows,
  buildStatPointPreview,
  buildUnequipComparisonRows,
  equipmentStatBonus,
  factionBonusLines,
  factionStatBonus,
  formatChance,
  formatDamageRange,
  type ComparisonRow,
} from './statFormat';
import './stats.css';

interface Props {
  game: GameState;
  onChange: (state: GameState) => void;
  onBack: () => void;
}

const SLOTS: EquipSlot[] = ['weapon', 'shield', 'head', 'chest', 'waist', 'legs'];

type Selection = { from: 'inv'; uid: string } | { from: 'slot'; slot: EquipSlot } | null;

/** Состояние до вложения последнего очка — для кнопки «Отменить». */
interface StatUndo {
  previous: GameState;
  stat: StatKey;
}

function itemIcon(item: InventoryItem): string {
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
    default:
      return '📜';
  }
}

export function InventoryScreen({ game, onChange, onBack }: Props) {
  const [selected, setSelected] = useState<Selection>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Характеристика, для которой сейчас показан предпросмотр прибавки (наведение/фокус на «+»). */
  const [previewStat, setPreviewStat] = useState<StatKey | null>(null);
  /** Стек состояний до вложения очков: «Отменить» возвращает последнее. */
  const [undoStack, setUndoStack] = useState<StatUndo[]>([]);

  const derived = useMemo(() => recalcDerived(game.character, game.equipment), [game.character, game.equipment]);
  const pendingRewards = game.pendingRewards ?? [];

  const handleFlushPending = () => {
    if (game.version < 4) return;
    const flushed = worldFlushPendingRewards(game);
    if (flushed.granted.length === 0) {
      flash('В сумке пока нет места для отложенных наград.');
      return;
    }
    onChange(flushed.state);
    const names = flushed.granted.map((g) => getItemDef(g.itemId)?.name ?? g.itemId);
    flash(`Получено из отложенных наград: ${names.join(', ')}`);
  };

  const selectedItem: InventoryItem | null = useMemo(() => {
    if (!selected) return null;
    if (selected.from === 'inv') return game.inventory.find((i) => i.uid === selected.uid) ?? null;
    return game.equipment[selected.slot] ?? null;
  }, [selected, game.inventory, game.equipment]);

  // Сравнение только для экипируемых предметов: из сумки — «если надеть», из слота — «если снять».
  const compareMode: 'equip' | 'unequip' | null = !selectedItem
    ? null
    : selected?.from === 'slot'
      ? 'unequip'
      : selectedItem.slot && selectedItem.kind !== 'consumable' && selectedItem.kind !== 'quest'
        ? 'equip'
        : null;

  const deltaRows: ComparisonRow[] = useMemo(() => {
    if (!selectedItem) return [];
    if (selected?.from === 'slot') return buildUnequipComparisonRows(game, selected.slot);
    if (selected?.from === 'inv' && compareMode === 'equip') return buildComparisonRows(game, selectedItem);
    return [];
  }, [selected, selectedItem, game, compareMode]);

  // Предпросмотр вложения очка: считается на копии stats+1 через recalcDerived, очко не тратится.
  const statPreview = useMemo(
    () => (previewStat ? buildStatPointPreview(game.character, game.equipment, previewStat) : null),
    [previewStat, game.character, game.equipment],
  );

  const factionLines = useMemo(
    () => factionBonusLines(game.character.faction, derived),
    [game.character.faction, derived],
  );

  // «Отменить» доступна, только пока состояние не ушло дальше вложения очка
  // (тиканье восстановления HP/заряда не мешает, а смена экипировки/локации — мешает).
  const lastUndo = undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
  const undoValid = Boolean(
    lastUndo &&
      lastUndo.previous.character.freePoints - 1 === game.character.freePoints &&
      lastUndo.previous.character.level === game.character.level &&
      lastUndo.previous.character.exp === game.character.exp &&
      lastUndo.previous.equipment === game.equipment &&
      lastUndo.previous.inventory === game.inventory &&
      lastUndo.previous.gold === game.gold &&
      lastUndo.previous.locationId === game.locationId &&
      STAT_KEYS.every((key) =>
        key === lastUndo.stat
          ? game.character.stats[key] === lastUndo.previous.character.stats[key] + 1
          : game.character.stats[key] === lastUndo.previous.character.stats[key],
      ),
  );

  const flash = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage((m) => (m === text ? null : m)), 2500);
  };

  /** #21: после действия, освободившего слот, сразу выдаём отложенные награды. */
  const applyAndFlush = (next: GameState): string | null => {
    if (next.version < 4) {
      onChange(next);
      return null;
    }
    const flushed = worldFlushPendingRewards(next);
    onChange(flushed.state);
    if (flushed.granted.length === 0) return null;
    const names = flushed.granted.map((g) => getItemDef(g.itemId)?.name ?? g.itemId);
    return `Из отложенных наград выдано: ${names.join(', ')}`;
  };

  /** Любое действие с предметами завершает историю вложения очков. */
  const clearStatHistory = () => {
    setUndoStack([]);
    setPreviewStat(null);
  };

  const handleEquip = (uid: string) => {
    const res = equipItem(game, uid);
    if (!res.ok) {
      flash(res.error ?? 'Не удалось экипировать предмет');
      return;
    }
    clearStatHistory();
    const added = applyAndFlush(res.state);
    setSelected(null);
    if (added) flash(added);
  };

  const handleUnequip = (slot: EquipSlot) => {
    const res = unequipItem(game, slot);
    if (!res.ok) {
      flash(res.error ?? 'Не удалось снять предмет');
      return;
    }
    clearStatHistory();
    const added = applyAndFlush(res.state);
    setSelected(null);
    if (added) flash(added);
  };

  const handleUse = (uid: string) => {
    const res = consumeItem(game, uid);
    if (!res.ok) {
      flash(res.error ?? 'Не удалось использовать предмет');
      return;
    }
    clearStatHistory();
    const added = applyAndFlush(res.state);
    setSelected(null);
    if (added) flash(added);
  };

  const handleUpgrade = (uid: string) => {
    const res = upgradeItem(game, uid);
    if (!res.ok) {
      flash(res.error ?? 'Не удалось улучшить предмет');
      return;
    }
    clearStatHistory();
    const added = applyAndFlush(res.state);
    flash(added ?? 'Предмет улучшен!');
  };

  const handleStat = (stat: StatKey) => {
    if (game.character.freePoints <= 0) return;
    setUndoStack((stack) => [...stack, { previous: game, stat }]);
    onChange(spendStatPoint(game, stat));
    // Если очки ещё остались, а курсор/фокус всё ещё на «+», сразу показываем следующую прибавку.
    setPreviewStat(game.character.freePoints - 1 > 0 ? stat : null);
  };

  const handleUndoStat = () => {
    if (!lastUndo || !undoValid) return;
    const previous = lastUndo.previous;
    const prevDerived = recalcDerived(previous.character, previous.equipment);
    setUndoStack((stack) => stack.slice(0, -1));
    setPreviewStat(null);
    // Возвращаем состояние до вложения очка (очко снова свободно, характеристики как были).
    // Текущие HP/заряд сохраняем, но не выше прежнего максимума.
    onChange({
      ...previous,
      character: {
        ...previous.character,
        hp: Math.min(game.character.hp, prevDerived.maxHp),
        spirit: Math.min(game.character.spirit, prevDerived.maxSpirit),
      },
    });
  };

  const reqCheck = selected?.from === 'inv' && selectedItem ? checkRequirements(selectedItem, game) : null;
  const loadout = getPlayerLoadout(game.character.level);
  const equippedAbilities = loadout.abilities.map((id) => ABILITY_BY_ID[id]).filter(Boolean);
  const comboList = loadout.combos.map((id) => COMBO_BY_ID[id]).filter(Boolean);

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
              <div className="hero-faction">
                {factionConfig(game.character.faction).title} · уровень {game.character.level}
              </div>
              <div className={`inv-points ${game.character.freePoints > 0 ? 'has-points' : ''}`}>
                {game.character.freePoints > 0 ? (
                  <>
                    <span>
                      Свободных очков: <b>{game.character.freePoints}</b>
                    </span>
                    <span className="inv-points-hint">жмите «+» у характеристик</span>
                  </>
                ) : (
                  <span>Свободных очков: 0</span>
                )}
              </div>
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
            {STAT_KEYS.map((k) => {
              const bonus = equipmentStatBonus(game.character.stats, game.equipment, k);
              const fbonus = factionStatBonus(game.character.faction, k);
              return (
              <div key={k} className="char-row inv-stat-row">
                <span className="char-label">{statName(k)}</span>
                <span className="char-value">{game.character.stats[k]}</span>
                {bonus !== 0 && (
                  <span
                    className="stat-equip-bonus"
                    title={`База ${game.character.stats[k]}, экипировка ${bonus > 0 ? '+' : ''}${bonus}`}
                  >
                    {bonus > 0 ? `+ ${bonus}` : `− ${Math.abs(bonus)}`} от экипировки
                  </span>
                )}
                {fbonus !== 0 && (
                  <span
                    className="stat-equip-bonus"
                    title={`База ${game.character.stats[k]}, фракция ${fbonus > 0 ? '+' : ''}${fbonus}`}
                  >
                    {fbonus > 0 ? `+ ${fbonus}` : `− ${Math.abs(fbonus)}`} от фракции
                  </span>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-round"
                  disabled={game.character.freePoints <= 0}
                  aria-label={`Увеличить базовую характеристику: ${statName(k)}`}
                  aria-describedby="stat-preview"
                  title={
                    game.character.freePoints > 0
                      ? 'Увеличить базовую характеристику на 1 (тратит 1 свободное очко)'
                      : 'Нет свободных очков'
                  }
                  onMouseEnter={() => setPreviewStat(k)}
                  onMouseLeave={() => setPreviewStat((cur) => (cur === k ? null : cur))}
                  onFocus={() => setPreviewStat(k)}
                  onBlur={() => setPreviewStat((cur) => (cur === k ? null : cur))}
                  onClick={() => handleStat(k)}
                >
                  +
                </button>
              </div>
              );
            })}
          </div>

          <div id="stat-preview" className={`stat-preview ${statPreview ? 'is-active' : ''}`} aria-live="polite">
            {statPreview ? (
              <>
                <div className="stat-preview-head">
                  <span className="stat-preview-kicker">Прибавка за очко</span>
                  <b>
                    {statPreview.statLabel} {statPreview.from} → {statPreview.to}
                  </b>
                </div>
                {statPreview.changes.length > 0 ? (
                  <div className="stat-preview-changes">
                    {statPreview.changes.map((change) => (
                      <span key={change} className="stat-preview-change">
                        {change}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="stat-preview-changes">Характеристики не изменятся.</div>
                )}
              </>
            ) : (
              <div className="stat-preview-hint">
                Наведите на «+» — покажем прибавку за очко. Тратится только по нажатию.
              </div>
            )}
          </div>

          {lastUndo && undoValid && (
            <div className="stat-undo" role="status">
              <span className="stat-undo-text">Очко вложено в «{statName(lastUndo.stat)}».</span>
              <button type="button" className="btn btn-ghost btn-small stat-undo-btn" onClick={handleUndoStat}>
                Отменить
              </button>
            </div>
          )}

          <div className="stat-grid">
            <div className="stat-cell"><div className="stat-k">Урон</div><div className="stat-v">{formatDamageRange(derived.minDamage, derived.maxDamage)}</div></div>
            <div className="stat-cell"><div className="stat-k">Крит</div><div className="stat-v">{formatChance(derived.critChance)}</div></div>
            <div className="stat-cell"><div className="stat-k">Уклонение</div><div className="stat-v">{formatChance(derived.dodgeChance)}</div></div>
            <div className="stat-cell"><div className="stat-k">Парирование</div><div className="stat-v">{formatChance(derived.parryChance)}</div></div>
          </div>
          {factionLines.length > 0 && (
            <div className="stat-faction" aria-label="Бонусы фракции">
              {factionLines.map((line) => (
                <div key={line} className="stat-faction-line">{line}</div>
              ))}
            </div>
          )}
          <div className="armor-list">
            <div className="section-title small">Броня по зонам</div>
            {([1, 2, 3, 4] as const).map((z) => (
              <div key={z} className="armor-row">
                <span>{ZONE_NAMES[z]}</span>
                <span className="armor-val">{derived.armor[z]}</span>
              </div>
            ))}
          </div>

          {equippedAbilities.length > 0 && (
            <>
              <div className="section-title small">Изученные приёмы</div>
              <div className="ability-mini-list">
                {equippedAbilities.map((a) => (
                  <div key={a.id} className="ability-mini">
                    <span>{a.name}</span>
                    <span className="muted">({a.spiritCost} ед. заряда)</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {comboList.length > 0 && (
            <>
              <div className="section-title small">Связки</div>
              <div className="ability-mini-list">
                {comboList.map((c) => (
                  <div key={c.id} className="ability-mini">
                    <span>{c.name}</span>
                    <span className="muted">({c.spiritCost} ед. заряда)</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        <section className="inv-col equip-col">
          {pendingRewards.length > 0 && (
            <div className="pending-box" role="status">
              <div className="section-title small">Отложенные награды · {pendingRewards.length}</div>
              <ul className="pending-list">
                {pendingRewards.map((p) => (
                  <li key={p.uid}>{getItemDef(p.itemId)?.name ?? p.itemId}</li>
                ))}
              </ul>
              <p className="hint-text small">
                Предметы ждут места в сумке и не теряются. Освободите слот или получите их, когда появится место.
              </p>
              <button type="button" className="btn btn-ghost btn-small" onClick={handleFlushPending}>
                Получить отложенное
              </button>
            </div>
          )}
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
                  <div key={k}><span>{bonusLabel(k)}</span><b>+{typeof v === 'number' && (k === 'critChance' || k === 'dodgeChance' || k === 'parryChance') ? formatChance(v) : v}</b></div>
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
                  {selectedItem.use.spirit ? `+${selectedItem.use.spirit} ед. заряда` : ''}
                </div>
              )}
              {selectedItem.upgradesTo && getItemDef(selectedItem.upgradesTo) && (
                <div className="req-box">
                  Улучшение: «{getItemDef(selectedItem.upgradesTo)!.name}» за {selectedItem.upgradeCost ?? 0} 🪙
                </div>
              )}
            </div>
          )}

          {compareMode && (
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
