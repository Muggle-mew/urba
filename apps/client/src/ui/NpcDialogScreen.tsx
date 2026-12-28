import { useState } from 'react';
import { NPC_ROLE_NAMES, QUESTS, getItemDef } from '@urba/shared';
import type { GameState, NpcDef } from '@urba/shared';
import {
  acceptQuest,
  buyItem,
  completeQuest,
  getQuestState,
  healAtHealer,
  healerCost,
  questProgress,
  questRewardOptions,
  recalcDerived,
  sellItem,
} from '@urba/engine';
import { playSound } from './sound';
import { buildComparisonRows, itemEffectLines } from './statFormat';
import './stats.css';

interface Props {
  game: GameState;
  npc: NpcDef;
  onChange: (state: GameState) => void;
  onBack: () => void;
}

type Tab = 'talk' | 'trade' | 'quests' | 'heal';

export function NpcDialogScreen({ game, npc, onChange, onBack }: Props) {
  const [tab, setTab] = useState<Tab>(
    npc.role === 'trader' ? 'trade' : npc.role === 'healer' ? 'heal' : 'quests',
  );
  const [flash, setFlash] = useState<string | null>(null);
  const sound = game.settings.sound;

  const handleBuy = (itemId: string) => {
    const res = buyItem(game, itemId);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось купить предмет');
      return;
    }
    onChange(res.state);
    playSound('buy', sound);
    const def = getItemDef(itemId);
    setFlash(`Куплено: «${def?.name ?? itemId}»`);
  };

  const handleSell = (uid: string) => {
    const res = sellItem(game, uid);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось продать предмет');
      return;
    }
    onChange(res.state);
    playSound('buy', sound);
    setFlash('Предмет продан');
  };

  const handleAccept = (questId: string) => {
    const res = acceptQuest(game, questId);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось взять задание');
      return;
    }
    onChange(res.state);
    playSound('click', sound);
    setFlash('Задание принято');
  };

  const handleComplete = (questId: string, rewardChoice?: string) => {
    const res = completeQuest(game, questId, rewardChoice);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось завершить задание');
      return;
    }
    onChange(res.state);
    playSound('buy', sound);
    const chosen = rewardChoice ? getItemDef(rewardChoice)?.name : undefined;
    if (res.leveledUp && res.leveledUp.length > 0) {
      playSound('levelup', sound);
      setFlash(`Награда получена${chosen ? `: «${chosen}»` : ''}! Новый уровень: ${res.state.character.level}`);
    } else {
      setFlash(`Награда получена${chosen ? `: «${chosen}»` : ''}!`);
    }
  };

  const handleHeal = () => {
    const res = healAtHealer(game);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось вылечиться');
      return;
    }
    onChange(res.state);
    playSound('heal', sound);
    setFlash('Раны залечены. Здоровье полностью восстановлено.');
  };

  const cost = healerCost(game);
  const derived = recalcDerived(game.character, game.equipment);
  const npcQuests = QUESTS.filter((q) => q.npcId === npc.id);
  const sellable = game.inventory.filter((i) => i.sellPrice > 0);

  return (
    <div className="game-shell npc-shell">
      <header className="top-bar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Хроники пустоши</span>
        </div>
        <div className="top-bar-right">
          <span className="gold-badge">🪙 {game.gold}</span>
          <button type="button" className="btn btn-ghost btn-small" onClick={onBack}>
            ← В локацию
          </button>
        </div>
      </header>

      <main className="npc-layout">
        <section className="npc-card">
          <div className="npc-portrait" aria-hidden="true">
            {npc.icon ? (
              <img className="npc-portrait-img" src={npc.icon} alt="" draggable={false} />
            ) : npc.role === 'trader' ? (
              '🧔'
            ) : npc.role === 'healer' ? (
              '🌿'
            ) : (
              '👴'
            )}
          </div>
          <div className="npc-meta">
            <h1 className="npc-name">{npc.name}</h1>
            <div className="npc-role">
              {NPC_ROLE_NAMES[npc.role]}
            </div>
            <p className="npc-greeting">{npc.greeting}</p>
          </div>
        </section>

        <nav className="npc-tabs" aria-label="Разделы диалога">
          {npc.role === 'trader' && (
            <button
              type="button"
              className={`btn ${tab === 'trade' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setTab('trade')}
            >
              Товары и скупка
            </button>
          )}
          {(npc.role === 'quest' || npc.role === 'healer') && (
            <button
              type="button"
              className={`btn ${tab === 'quests' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setTab('quests')}
            >
              Разговор
            </button>
          )}
          {npc.role === 'healer' && (
            <button
              type="button"
              className={`btn ${tab === 'heal' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setTab('heal')}
            >
              Лечение
            </button>
          )}
        </nav>

        {flash && (
          <div className="banner" role="status">
            <span>{flash}</span>
            <button type="button" className="banner-close" aria-label="Закрыть уведомление" onClick={() => setFlash(null)}>
              ×
            </button>
          </div>
        )}

        {npc.role === 'trader' && tab === 'trade' && (
          <div className="npc-columns">
            <section className="npc-panel">
              <h2 className="section-title">Товары скупщика</h2>
              <div className="npc-list">
                {npc.items.map((itemId) => {
                  const item = getItemDef(itemId);
                  if (!item) return null;
                  const canBuy = game.gold >= item.price;
                  // Сравнение доступно до покупки и ничего не списывает: только расчёт по копии экипировки.
                  const compareRows = buildComparisonRows(game, item);
                  const effects = itemEffectLines(item);
                  const equippable =
                    Boolean(item.slot) && item.kind !== 'consumable' && item.kind !== 'quest';
                  return (
                    <div key={itemId} className="npc-row">
                      <div className="npc-row-info">
                        <div className="npc-row-name">{item.name}</div>
                        <div className="npc-row-desc">{item.description}</div>
                        {item.requirements?.level && (
                          <div className="npc-row-req">Требует уровень {item.requirements.level}</div>
                        )}
                        {item.kind === 'consumable' && effects.length > 0 && (
                          <div className="npc-compare npc-compare-effects" aria-label={`Эффект: ${item.name}`}>
                            {effects.map((line) => (
                              <span key={line} className="npc-effect">{line}</span>
                            ))}
                          </div>
                        )}
                        {equippable && (
                          <div className="npc-compare" aria-label={`Изменения при экипировке: ${item.name}`}>
                            <div className="npc-compare-title">Изменения при экипировке:</div>
                            {compareRows.length > 0 ? (
                              <div className="npc-compare-rows">
                                {compareRows.map((row) => (
                                  <span
                                    key={row.label}
                                    className={`npc-compare-row ${row.better > 0 ? 'better' : row.better < 0 ? 'worse' : ''}`}
                                  >
                                    <span className="npc-compare-label">{row.label}</span>{' '}
                                    <span className="npc-compare-values">{row.cur} → {row.next}</span>
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <div className="npc-compare-empty">Характеристики не изменятся.</div>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="npc-row-buy">
                        <span className="price-tag">🪙 {item.price}</span>
                        <button
                          type="button"
                          className="btn btn-primary btn-small"
                          disabled={!canBuy}
                            title={canBuy ? 'Купить предмет' : 'Недостаточно крышек'}
                          onClick={() => handleBuy(itemId)}
                        >
                          Купить
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
            <section className="npc-panel">
              <h2 className="section-title">Продать из сумки</h2>
              {sellable.length === 0 && <p className="hint-text">В сумке нет предметов, которые купец готов скупить.</p>}
              <div className="npc-list">
                {sellable.map((item) => (
                  <div key={item.uid} className="npc-row">
                    <div className="npc-row-info">
                      <div className="npc-row-name">{item.name}</div>
                      <div className="npc-row-desc">
                        Цена продажи: {item.sellPrice} 🪙
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={() => handleSell(item.uid)}
                    >
                      Продать
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {(npc.role === 'quest' || (npc.role === 'healer' && tab === 'quests')) && (
          <section className="npc-panel">
            <h2 className="section-title">Задания смотрителя</h2>
            {npc.role === 'healer' && (
              <p className="hint-text">
                Сейчас у смотрителя нет новых поручений для вас. Загляните позже — пустошь не ждёт.
              </p>
            )}
            {npc.role === 'quest' && npcQuests.length === 0 && <p className="hint-text">Пока поручений нет.</p>}
            {npc.role === 'quest' &&
              npcQuests.map((def) => {
                const qs = getQuestState(game, def.id);
                const progress = qs ? questProgress(game, def.id) : 0;
                const ready = Boolean(qs && qs.status !== 'rewarded' && progress >= def.count);
                // Если основной предмет награды уже есть у героя — Мирон предлагает выбрать другой (URBA-05).
                const rewardOptions = ready ? questRewardOptions(game, def.id) : [];
                return (
                  <div key={def.id} className="quest-row">
                    <div className="quest-head">
                      <h3 className="quest-title">{def.title}</h3>
                      <span className="tag tag-muted">
                        {def.type === 'kill' ? 'Убийство' : def.type === 'fetch' ? 'Добыча' : 'Визит'}
                      </span>
                      {qs && (
                        <span className={`tag ${qs.status === 'rewarded' ? 'tag-muted' : 'tag-quest'}`}>
                          {qs.status === 'rewarded'
                            ? 'Награда получена'
                            : ready
                              ? 'Готово к сдаче'
                              : `Прогресс: ${progress} / ${def.count}`}
                        </span>
                      )}
                    </div>
                    <p className="quest-desc">{def.description}</p>
                    {def.dialogue.map((line, i) => (
                      <p key={i} className="quest-line">
                        {line}
                      </p>
                    ))}
                    <div className="quest-rewards">
                      Награда: {def.rewards.exp} опыта, {def.rewards.gold} 🪙
                      {def.rewards.itemId && getItemDef(def.rewards.itemId) ? `, предмет «${getItemDef(def.rewards.itemId)!.name}»` : ''}
                      {def.rewardAlternatives?.length
                        ? ` (или на выбор — ${def.rewardAlternatives
                            .map((a) => `«${getItemDef(a.itemId)?.name ?? a.itemId}»`)
                            .join(', ')} — если основной предмет уже есть)`
                        : ''}
                    </div>
                    <div className="quest-actions">
                      {!qs && (
                        <button type="button" className="btn btn-primary" onClick={() => handleAccept(def.id)}>
                          Взять задание
                        </button>
                      )}
                      {ready && rewardOptions.length <= 1 && (
                        <button type="button" className="btn btn-primary" onClick={() => handleComplete(def.id)}>
                          Сдать задание
                        </button>
                      )}
                      {ready && rewardOptions.length > 1 && (
                        <div className="quest-reward-choice">
                          <div className="hint-text small">
                            «{getItemDef(def.rewards.itemId ?? '')?.name ?? 'Основной предмет'}» уже есть у героя —
                            выберите награду:
                          </div>
                          <div className="quest-reward-options">
                            {rewardOptions.map((opt) => (
                              <button
                                key={opt.itemId}
                                type="button"
                                className={`btn btn-small ${opt.isMain ? 'btn-ghost' : 'btn-primary'}`}
                                onClick={() => handleComplete(def.id, opt.isMain ? undefined : opt.itemId)}
                              >
                                {opt.isMain ? 'Ещё один' : 'Взять'} «{opt.name}»
                                {opt.count > 1 ? ` ×${opt.count}` : ''}
                                {opt.hint ? ` — ${opt.hint}` : ''}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {qs && qs.status !== 'rewarded' && !ready && (
                        <button type="button" className="btn btn-ghost" disabled>
                          Выполняется
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            {npc.role === 'quest' && game.quests.length > 0 && (
              <p className="hint-text small">
                Взятые задания можно сдать здесь же, когда условия выполнены.
              </p>
            )}
          </section>
        )}

        {npc.role === 'healer' && tab === 'heal' && (
          <section className="npc-panel">
            <h2 className="section-title">Лечение</h2>
            <p className="hint-text">
              Полное восстановление здоровья стоит {cost} 🪙 (5 крышек за уровень персонажа). Вне боя здоровье также
              восстанавливается само по себе.
            </p>
            <p>
              Текущее здоровье: <strong>{game.character.hp}</strong> / {derived.maxHp}
            </p>
            <button type="button" className="btn btn-primary" onClick={handleHeal}>
              Вылечиться за {cost} 🪙
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
