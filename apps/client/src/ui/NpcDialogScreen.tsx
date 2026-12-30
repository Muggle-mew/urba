import { useEffect, useRef, useState } from 'react';
import {
  FACTION_REPS,
  LOCATION_BY_ID,
  NPC_BY_ID,
  NPC_ROLE_NAMES,
  OATH_RULES,
  QUESTS,
  STAGE_A_FACTIONS,
  factionConfig,
  getItemDef,
  isStageAFaction,
} from '@urba/shared';
import type { FactionId, GameState, NpcDef } from '@urba/shared';
import {
  acceptQuest,
  applyOath,
  buyItem,
  completeQuest,
  effectiveStats,
  getQuestState,
  healAtHealer,
  healerCost,
  questProgress,
  questRewardOptions,
  quoteOathForGame,
  recalcDerived,
  sellItem,
  statName,
} from '@urba/engine';
import { playSound } from './sound';
import { oathErrorText } from './oathText';
import {
  buildComparisonRows,
  formatChance,
  formatDamageRange,
  formatNumber,
  itemEffectLines,
} from './statFormat';
import './stats.css';

interface Props {
  game: GameState;
  npc: NpcDef;
  /** Возвращает false, если сохранить состояние не удалось (тогда успех не показываем). */
  onChange: (state: GameState) => void | Promise<boolean>;
  onBack: () => void;
}

type Tab = 'talk' | 'trade' | 'quests' | 'heal' | 'oath';

type OathAction = 'enter' | 'exit';

interface OathChange {
  label: string;
  before: string;
  after: string;
}

/** Предпросмотр изменения характеристик при входе в фракцию или выходе из неё. */
function oathChanges(game: GameState, nextFaction: FactionId | null): OathChange[] {
  const nextCharacter = { ...game.character, faction: nextFaction, hasSworn: true };
  const before = recalcDerived(game.character, game.equipment);
  const after = recalcDerived(nextCharacter, game.equipment);
  const statsBefore = effectiveStats(game.character, game.equipment);
  const statsAfter = effectiveStats(nextCharacter, game.equipment);
  const rows: OathChange[] = [];
  const add = (label: string, a: number, b: number, format: (v: number) => string) => {
    const from = format(a);
    const to = format(b);
    if (from !== to) rows.push({ label, before: from, after: to });
  };
  add(statName('strength'), statsBefore.strength, statsAfter.strength, formatNumber);
  add(statName('dexterity'), statsBefore.dexterity, statsAfter.dexterity, formatNumber);
  add(statName('intelligence'), statsBefore.intelligence, statsAfter.intelligence, formatNumber);
  add('Макс. здоровье', before.maxHp, after.maxHp, formatNumber);
  add('Макс. заряд', before.maxSpirit, after.maxSpirit, formatNumber);
  const damageBefore = formatDamageRange(before.minDamage, before.maxDamage);
  const damageAfter = formatDamageRange(after.minDamage, after.maxDamage);
  if (damageBefore !== damageAfter) rows.push({ label: 'Урон', before: damageBefore, after: damageAfter });
  add('Множитель урона', before.damageMultiplier, after.damageMultiplier, formatNumber);
  add('Крит', before.critChance, after.critChance, formatChance);
  add('Уклонение', before.dodgeChance, after.dodgeChance, formatChance);
  add('Парирование', before.parryChance, after.parryChance, formatChance);
  return rows;
}

export function NpcDialogScreen({ game, npc, onChange, onBack }: Props) {
  const [tab, setTab] = useState<Tab>(
    npc.role === 'trader'
      ? 'trade'
      : npc.role === 'healer'
        ? 'heal'
        : npc.role === 'representative'
          ? 'oath'
          : 'quests',
  );
  const [flash, setFlash] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<OathAction | null>(null);
  const [busy, setBusy] = useState(false);
  const applyingRef = useRef(false);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmGroupRef = useRef<HTMLDivElement | null>(null);
  const actionBtnRef = useRef<HTMLButtonElement | null>(null);
  const sound = game.settings.sound;

  // При открытии подтверждения прокручиваем в вид ВСЮ группу кнопок (на 320×568
  // «Отмена» иначе остаётся за краем экрана) и переводим фокус на подтверждение.
  useEffect(() => {
    if (!confirmAction || !confirmGroupRef.current) return;
    confirmGroupRef.current.scrollIntoView({ block: 'center', inline: 'nearest' });
    confirmBtnRef.current?.focus({ preventScroll: true });
  }, [confirmAction]);

  const saveFailedText = 'Изменение не сохранено в браузере. Перезагрузите страницу и попробуйте снова.';

  const handleBuy = async (itemId: string) => {
    const res = buyItem(game, itemId);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось купить предмет');
      return;
    }
    const saved = await onChange(res.state);
    if (saved === false) {
      setFlash(saveFailedText);
      return;
    }
    playSound('buy', sound);
    const def = getItemDef(itemId);
    setFlash(`Куплено: «${def?.name ?? itemId}»`);
  };

  const handleSell = async (uid: string) => {
    const res = sellItem(game, uid);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось продать предмет');
      return;
    }
    const saved = await onChange(res.state);
    if (saved === false) {
      setFlash(saveFailedText);
      return;
    }
    playSound('buy', sound);
    setFlash('Предмет продан');
  };

  const handleAccept = async (questId: string) => {
    const res = acceptQuest(game, questId);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось взять задание');
      return;
    }
    const saved = await onChange(res.state);
    if (saved === false) {
      setFlash(saveFailedText);
      return;
    }
    playSound('click', sound);
    setFlash('Задание принято');
  };

  const handleComplete = async (questId: string, rewardChoice?: string) => {
    const res = completeQuest(game, questId, rewardChoice);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось завершить задание');
      return;
    }
    const saved = await onChange(res.state);
    if (saved === false) {
      setFlash(saveFailedText);
      return;
    }
    playSound('buy', sound);
    const chosen = rewardChoice ? getItemDef(rewardChoice)?.name : undefined;
    if (res.leveledUp && res.leveledUp.length > 0) {
      playSound('levelup', sound);
      setFlash(`Награда получена${chosen ? `: «${chosen}»` : ''}! Новый уровень: ${res.state.character.level}`);
    } else {
      setFlash(`Награда получена${chosen ? `: «${chosen}»` : ''}!`);
    }
  };

  const handleHeal = async () => {
    const res = healAtHealer(game);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось вылечиться');
      return;
    }
    const saved = await onChange(res.state);
    if (saved === false) {
      setFlash(saveFailedText);
      return;
    }
    playSound('heal', sound);
    setFlash('Раны залечены. Здоровье полностью восстановлено.');
  };

  const cost = healerCost(game);
  const derived = recalcDerived(game.character, game.equipment);
  const npcQuests = QUESTS.filter((q) => q.npcId === npc.id);
  const sellable = game.inventory.filter((i) => i.sellPrice > 0);

  // ---------- Присяга (#12, PR5) ----------
  const rep = FACTION_REPS.find((r) => r.npcId === npc.id);
  const repFaction = rep ? STAGE_A_FACTIONS[rep.factionId] : undefined;
  const quote = rep ? quoteOathForGame(game, npc.id) : null;
  const currentDef = factionConfig(game.character.faction);
  const currentIsNewOrNull = game.character.faction === null || isStageAFaction(game.character.faction);
  const isMemberOfThis = Boolean(rep && game.character.faction === rep.factionId);
  const hasOtherFaction = Boolean(rep && isStageAFaction(game.character.faction) && game.character.faction !== rep.factionId);
  const oathLevelOk = game.character.level >= OATH_RULES.minLevel;
  const oathDungeonBlocked = Boolean(game.dungeon);
  const intendedAction: OathAction | null =
    !rep || !currentIsNewOrNull || !oathLevelOk || oathDungeonBlocked || hasOtherFaction
      ? null
      : isMemberOfThis
        ? 'exit'
        : 'enter';
  const intendedCost =
    intendedAction === 'exit'
      ? OATH_RULES.exitCost
      : intendedAction === 'enter'
        ? game.character.hasSworn
          ? OATH_RULES.reentryCost
          : 0
        : 0;
  const nextFaction: FactionId | null =
    intendedAction === 'enter' && rep ? rep.factionId : null;
  const changes = rep && intendedAction ? oathChanges(game, nextFaction) : [];
  const affordable = game.gold >= intendedCost;
  const canConfirm = Boolean(
    intendedAction && quote?.ok && quote.action === intendedAction && affordable,
  );
  const ownRep = hasOtherFaction
    ? FACTION_REPS.find((r) => r.factionId === game.character.faction)
    : undefined;
  const ownRepLabel = ownRep
    ? `${NPC_BY_ID[ownRep.npcId]?.name ?? ownRep.npcId} в «${LOCATION_BY_ID[ownRep.locationId]?.name ?? ownRep.locationId}»`
    : '';

  const handleOathConfirm = async () => {
    if (!rep || !intendedAction || applyingRef.current) return;
    applyingRef.current = true;
    setBusy(true);
    const action = intendedAction;
    // Намерение привязано к показанной цене и состоянию членства: устаревшее
    // подтверждение (например, старое «бесплатно» после выхода) движок отклонит.
    const res = applyOath(game, npc.id, {
      action,
      factionId: rep.factionId,
      cost: intendedCost,
      hasSworn: game.character.hasSworn === true,
    });
    if (res.ok) {
      const saved = await onChange(res.state);
      if (saved === false) {
        setFlash(saveFailedText);
      } else if (action === 'enter') {
        playSound('levelup', sound);
        setFlash(`Присяга принесена: фракция «${repFaction?.title ?? rep.factionId}». Бонусы уже действуют.`);
      } else {
        playSound('buy', sound);
        setFlash(`Вы вышли из фракции «${repFaction?.title ?? rep.factionId}» и стали нейтралом. Бонусы сняты.`);
      }
    } else {
      setFlash(oathErrorText(res.error ?? 'legacy'));
    }
    setConfirmAction(null);
    setBusy(false);
    applyingRef.current = false;
    requestAnimationFrame(() => actionBtnRef.current?.focus({ preventScroll: true }));
  };

  const cancelOathConfirm = () => {
    setConfirmAction(null);
    requestAnimationFrame(() => actionBtnRef.current?.focus({ preventScroll: true }));
  };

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
            ) : npc.role === 'representative' ? (
              '🤝'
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
          {npc.role === 'representative' && (
            <button
              type="button"
              className={`btn ${tab === 'oath' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setTab('oath')}
            >
              Присяга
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

        {npc.role === 'representative' && rep && repFaction && tab === 'oath' && (
          <section className="npc-panel oath-panel" aria-label={`Присяга: ${repFaction.title}`}>
            <h2 className="section-title">Присяга · {repFaction.title}</h2>
            <p className="hint-text oath-status">
              Сейчас: <b>{currentDef.title}</b> · уровень {game.character.level} · крышек {game.gold}.
            </p>
            <p className="hint-text small">
              Присяга доступна с {OATH_RULES.minLevel}-го уровня и только у представителя выбранной фракции.
              Первый вход бесплатный; выход у своего представителя — {OATH_RULES.exitCost} крышек; повторный вход —{' '}
              {OATH_RULES.reentryCost} крышек, даже в прежнюю фракцию. Присяга не обязательна.
            </p>
            <p className="hint-text small oath-bonus-line">{repFaction.description}</p>

            {game.character.faction !== null && !isStageAFaction(game.character.faction) ? (
              <div className="oath-blocked">
                <p>{oathErrorText('legacy')}</p>
              </div>
            ) : !oathLevelOk ? (
              <div className="oath-blocked">
                <p>
                  Присяга откроется на {OATH_RULES.minLevel}-м уровне. Сейчас у героя {game.character.level}-й уровень — до
                  этого он остаётся нейтралом.
                </p>
              </div>
            ) : oathDungeonBlocked ? (
              <div className="oath-blocked">
                <p>{oathErrorText('dungeon')}</p>
              </div>
            ) : hasOtherFaction ? (
              <div className="oath-blocked">
                <p>
                  Герой уже состоит во фракции «{currentDef.title}». Сначала выйдите из неё у своего представителя:{' '}
                  {ownRepLabel}.
                </p>
                <p className="hint-text small">
                  После выхода герой станет нейтралом, а вступление во фракцию «{repFaction.title}» будет стоить{' '}
                  {OATH_RULES.reentryCost} крышек.
                </p>
              </div>
            ) : intendedAction ? (
              <>
                <div className="oath-offer">
                  <div className="oath-offer-title">
                    {intendedAction === 'enter'
                      ? `Присяга фракции «${repFaction.title}»`
                      : `Выход из фракции «${repFaction.title}»`}
                  </div>
                  <div className="oath-price">
                    Цена:{' '}
                    {intendedCost === 0
                      ? 'бесплатно — первый вход'
                      : `${intendedCost} крышек`}
                  </div>
                  <p className="hint-text small">
                    {intendedAction === 'enter'
                      ? 'Бонусы фракции начнут действовать сразу после присяги.'
                      : 'Бонусы фракции снимутся. Вложенные очки характеристик и экипировка сохранятся.'}
                  </p>
                  <div className="oath-preview" aria-label="Изменение характеристик">
                    <div className="oath-preview-title">Что изменится</div>
                    {changes.length > 0 ? (
                      <div className="oath-changes">
                        {changes.map((row) => (
                          <div key={row.label} className="oath-change">
                            <span className="oath-change-label">{row.label}</span>
                            <span className="oath-change-values">
                              {row.before} → {row.after}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="hint-text small">Характеристики не изменятся.</div>
                    )}
                  </div>
                </div>

                {confirmAction === intendedAction && canConfirm ? (
                  <div
                    ref={confirmGroupRef}
                    className="oath-confirm"
                    role="group"
                    aria-label="Подтверждение присяги"
                  >
                    <p className="oath-confirm-text">
                      {intendedAction === 'enter'
                        ? `Подтвердите присягу фракции «${repFaction.title}».`
                        : `Подтвердите выход из фракции «${repFaction.title}».`}{' '}
                      {intendedCost > 0 ? `Стоимость — ${intendedCost} крышек.` : 'Бесплатно.'}
                    </p>
                    <div className="oath-actions">
                      <button
                        ref={confirmBtnRef}
                        type="button"
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={handleOathConfirm}
                      >
                        {intendedAction === 'enter' ? 'Подтвердить присягу' : 'Подтвердить выход'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busy}
                        onClick={cancelOathConfirm}
                      >
                        Отмена
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="oath-actions">
                    <button
                      ref={actionBtnRef}
                      type="button"
                      className="btn btn-primary"
                      disabled={!affordable || !quote?.ok}
                      onClick={() => setConfirmAction(intendedAction)}
                    >
                      {intendedAction === 'enter'
                        ? intendedCost === 0
                          ? `Присягнуть фракции «${repFaction.title}» · бесплатно`
                          : `Присягнуть фракции «${repFaction.title}» · ${intendedCost} крышек`
                        : `Выйти из фракции «${repFaction.title}» · ${intendedCost} крышек`}
                    </button>
                  </div>
                )}
                {!affordable && (
                  <div className="oath-warning" role="alert">
                    Не хватает крышек: нужно {intendedCost}, есть {game.gold}.
                  </div>
                )}
                {quote && !quote.ok && quote.reason !== 'gold' && (
                  <div className="oath-warning" role="alert">{oathErrorText(quote.reason)}</div>
                )}
              </>
            ) : (
              <div className="oath-blocked">
                <p>{quote && !quote.ok ? oathErrorText(quote.reason) : 'Присяга сейчас недоступна.'}</p>
              </div>
            )}
          </section>
        )}

        {(npc.role === 'quest' || (npc.role === 'healer' && tab === 'quests')) && (
          <section className="npc-panel">
            <h2 className="section-title">Задания смотрителя</h2>
            {npc.id === 'npc_overseer' && (
              <div className="oath-note" role="note">
                <div className="oath-note-title">Присяга</div>
                {game.character.faction === null ? (
                  game.character.level < OATH_RULES.minLevel ? (
                    <p className="hint-text small">
                      Присяга откроется на {OATH_RULES.minLevel}-м уровне: до этого герой остаётся нейтралом. Сейчас у
                      героя {game.character.level}-й уровень.
                    </p>
                  ) : (
                    <p className="hint-text small">
                      Теперь можно добровольно присягнуть одной из пяти фракций. Представители ждут в своих локациях:
                      Устав — Убежище 12, Пепел — Соль, Анархия — Соляной тракт, Контур — Кузня, Осколки — Руины
                      Старого города. Первый вход бесплатный; присяга не обязательна.
                    </p>
                  )
                ) : (
                  <p className="hint-text small">
                    Герой уже во фракции «{currentDef.title}». Сменить сторону можно через представителей: выход и повторный
                    вход стоят по {OATH_RULES.exitCost} крышек.
                  </p>
                )}
              </div>
            )}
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
