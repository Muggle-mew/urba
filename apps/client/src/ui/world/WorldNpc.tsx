// #21: NPC мира v4. Один NPC может иметь несколько ролей: разговор, лавка, задания,
// лечение, присяга. Данные — WORLD21_NPCS, задания — движок world*, присяга — правила #12.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BALANCE,
  FACTION_REPS,
  OATH_RULES,
  STAGE_A_FACTIONS,
  WORLD_SAVE_VERSION,
  WORLD21_LOCATION_BY_ID,
  WORLD21_NPC_BY_ID,
  WORLD21_QUEST_BY_ID,
  factionConfig,
  getWorldItemDef,
  worldShopStock,
} from '@urba/shared';
import type { FactionId, GameState, WorldNpcDef } from '@urba/shared';
import {
  applyOath,
  effectiveStats,
  healAtHealer,
  healerCost,
  quoteOathForGame,
  recalcDerived,
  statName,
  worldAcceptQuest,
  worldBuyItem,
  worldCompleteQuest,
  worldGetQuestState,
  worldQuestBlockReason,
  worldQuestDialogue,
  worldQuestProgress,
  worldQuestRewardOptions,
  worldQuestTargetLocations,
  worldQuestsForNpc,
  worldSellItem,
} from '@urba/engine';
import { buildComparisonRows, formatChance, formatDamageRange, formatNumber, itemEffectLines } from '../statFormat';
import { playSound } from '../sound';
import { itemFallbackText, npcEmoji, permitText } from './worldDisplay';
import type { NpcTab } from './worldTypes';

interface Props {
  game: GameState;
  npcId: string;
  initialTab?: NpcTab;
  onChange: (state: GameState) => Promise<boolean>;
  onBack: () => void;
}

const OATH_ERROR_TEXT: Record<string, string> = {
  legacy: 'Этот профиль не участвует в системе присяги.',
  level: `Присяга доступна с ${OATH_RULES.minLevel}-го уровня.`,
  representative: 'Здесь нельзя оформить присягу: нужен представитель выбранной фракции в его локации.',
  'leave-first': 'Герой уже состоит в другой фракции. Сначала выйдите из неё у своего представителя.',
  gold: 'Не хватает крышек на присягу.',
  travel: 'Сначала завершите переход.',
  battle: 'Нельзя присягать во время боя.',
  dungeon: 'Нельзя присягать во время похода в подземелье.',
  intent: 'Действие уже выполнено или устарело. Закройте подтверждение и проверьте состояние.',
};

const TYPE_LABELS: Record<string, string> = {
  kill: 'Убийство',
  fetch: 'Добыча',
  visit: 'Визит',
  inspect: 'Осмотр',
  post: 'Пост',
};

/** #21: в новом мире v4 Контур принимает только с 20-го уровня (см. quoteOathForGame в движке). */
const KONTUR_WORLD_MIN_LEVEL = 20;

function oathChanges(game: GameState, nextFaction: FactionId | null) {
  const nextCharacter = { ...game.character, faction: nextFaction, hasSworn: true };
  const before = recalcDerived(game.character, game.equipment);
  const after = recalcDerived(nextCharacter, game.equipment);
  const statsBefore = effectiveStats(game.character, game.equipment);
  const statsAfter = effectiveStats(nextCharacter, game.equipment);
  const rows: { label: string; before: string; after: string }[] = [];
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

function defaultTab(npc: WorldNpcDef, initial?: NpcTab): NpcTab {
  const allowed: NpcTab[] = ['talk'];
  if (npc.roles.includes('trader')) allowed.push('trade');
  if (npc.roles.includes('quest')) allowed.push('quests');
  if (npc.roles.includes('healer')) allowed.push('heal');
  if (npc.roles.includes('representative')) allowed.push('oath');
  if (initial && allowed.includes(initial)) return initial;
  if (npc.roles.includes('trader')) return 'trade';
  if (npc.roles.includes('quest')) return 'quests';
  if (npc.roles.includes('healer')) return 'heal';
  if (npc.roles.includes('representative')) return 'oath';
  return 'talk';
}

export function WorldNpc({ game, npcId, initialTab, onChange, onBack }: Props) {
  const npc = WORLD21_NPC_BY_ID[npcId];
  const [tab, setTab] = useState<NpcTab>(() => (npc ? defaultTab(npc, initialTab) : 'talk'));
  const [flash, setFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'enter' | 'exit' | null>(null);
  const applyingRef = useRef(false);
  const layoutRef = useRef<HTMLElement | null>(null);
  const tabsRef = useRef<HTMLElement | null>(null);
  const sound = game.settings.sound;
  const location = WORLD21_LOCATION_BY_ID[game.locationId];

  // #21 аудит: при входе в диалог и смене вкладки показываем начало раздела, а не унаследованную
  // прокрутку локации/предыдущей вкладки. На десктопе скроллится .npc-layout, на мобильных — окно.
  // Подводим строку вкладок под шапку: тогда видны вкладки, заголовок раздела и цель первого задания,
  // а фокус на нажатой вкладке остаётся в области просмотра.
  useLayoutEffect(() => {
    const layout = layoutRef.current;
    const tabs = tabsRef.current;
    const topBar = document.querySelector<HTMLElement>('.npc-shell .top-bar');
    if (!tabs) {
      if (layout) layout.scrollTop = 0;
      window.scrollTo(0, 0);
      return;
    }
    const layoutScrolls = Boolean(layout && ['auto', 'scroll'].includes(getComputedStyle(layout).overflowY));
    if (layoutScrolls && layout) {
      const layoutTop = layout.getBoundingClientRect().top;
      const tabsTop = tabs.getBoundingClientRect().top;
      layout.scrollTop = Math.max(0, layout.scrollTop + tabsTop - layoutTop - 8);
      window.scrollTo(0, 0);
      return;
    }
    if (layout) layout.scrollTop = 0;
    const topBarHeight = topBar ? topBar.getBoundingClientRect().height : 0;
    const tabsTop = tabs.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, tabsTop - topBarHeight - 8));
  }, [tab, npcId]);

  useEffect(() => {
    if (confirmAction) requestAnimationFrame(() => document.querySelector<HTMLElement>('.oath-confirm .btn-primary')?.focus({ preventScroll: true }));
  }, [confirmAction]);

  if (!npc) return null;

  const flashText = (text: string) => {
    setFlash(text);
    window.setTimeout(() => setFlash((m) => (m === text ? null : m)), 4500);
  };

  const saveAndFlash = async (state: GameState, text: string, soundName?: Parameters<typeof playSound>[0]): Promise<boolean> => {
    const saved = await onChange(state);
    if (!saved) {
      setFlash('Изменение не сохранено в браузере. Перезагрузите страницу и проверьте состояние.');
      return false;
    }
    if (soundName) playSound(soundName, sound);
    flashText(text);
    return true;
  };

  // ---------- Присяга (правила #12, те же представители) ----------
  const rep = FACTION_REPS.find((r) => r.npcId === npc.id);
  const quote = rep ? quoteOathForGame(game, npc.id) : null;
  const repFaction = rep ? STAGE_A_FACTIONS[rep.factionId] : undefined;
  const isKonturWorld = rep?.factionId === 'kontur' && game.version >= WORLD_SAVE_VERSION;
  const oathMinLevel = isKonturWorld ? KONTUR_WORLD_MIN_LEVEL : OATH_RULES.minLevel;
  const currentDef = factionConfig(game.character.faction);
  const ownRep = FACTION_REPS.find((r) => r.factionId === game.character.faction);
  const ownRepLabel = ownRep
    ? `${WORLD21_NPC_BY_ID[ownRep.npcId]?.name ?? ownRep.npcId} в «${WORLD21_LOCATION_BY_ID[ownRep.locationId]?.name ?? ownRep.locationId}»`
    : '';

  const handleOathConfirm = async () => {
    if (!rep || !confirmAction || applyingRef.current) return;
    applyingRef.current = true;
    setBusy(true);
    const action = confirmAction;
    const res = applyOath(
      game,
      npc.id,
      {
        action,
        factionId: rep.factionId,
        ...(quote?.ok ? { cost: quote.cost } : {}),
        hasSworn: game.character.hasSworn === true,
      },
      Date.now(),
    );
    if (res.ok) {
      await saveAndFlash(
        res.state,
        action === 'enter'
          ? `Присяга принесена: фракция «${repFaction?.title ?? rep.factionId}». Бонусы уже действуют.`
          : `Вы вышли из фракции «${repFaction?.title ?? rep.factionId}» и стали нейтралом. Бонусы сняты.`,
        action === 'enter' ? 'levelup' : 'buy',
      );
    } else {
      flashText(OATH_ERROR_TEXT[res.error ?? 'legacy'] ?? 'Не удалось оформить присягу.');
    }
    setConfirmAction(null);
    setBusy(false);
    applyingRef.current = false;
  };

  // ---------- Задания ----------
  const handleAccept = async (questId: string) => {
    const res = worldAcceptQuest(game, questId);
    if (!res.ok) {
      flashText(res.error ?? 'Не удалось взять задание');
      return;
    }
    await saveAndFlash(res.state, 'Задание принято.', 'click');
  };

  const handleComplete = async (questId: string, rewardChoice?: string) => {
    const res = worldCompleteQuest(game, questId, rewardChoice);
    if (!res.ok) {
      flashText(res.error ?? 'Не удалось сдать задание');
      return;
    }
    const def = WORLD21_QUEST_BY_ID[questId];
    const chosen = rewardChoice ? getWorldItemDef(rewardChoice)?.name : def?.rewards.itemId ? getWorldItemDef(def.rewards.itemId)?.name : undefined;
    const levelText = res.leveledUp && res.leveledUp.length > 0 ? ` Новый уровень: ${res.state.character.level}.` : '';
    await saveAndFlash(res.state, `Награда получена${chosen ? `: «${chosen}»` : ''}.${levelText}`, res.leveledUp?.length ? 'levelup' : 'buy');
  };

  // ---------- Торговля ----------
  const handleBuy = async (itemId: string) => {
    const res = worldBuyItem(game, itemId, npc.id);
    if (!res.ok) {
      flashText(res.error ?? 'Не удалось купить предмет');
      return;
    }
    await saveAndFlash(res.state, `Куплено: «${res.itemName ?? itemId}».`, 'buy');
  };

  const handleSell = async (uid: string) => {
    const res = worldSellItem(game, uid);
    if (!res.ok) {
      flashText(res.error ?? 'Не удалось продать предмет');
      return;
    }
    const granted = res.granted?.map((g) => getWorldItemDef(g.itemId)?.name ?? g.itemId) ?? [];
    await saveAndFlash(
      res.state,
      `Предмет продан${granted.length ? `. Из отложенных наград выдано: ${granted.join(', ')}` : ''}.`,
      'buy',
    );
  };

  const handleHeal = async () => {
    const res = healAtHealer(game);
    if (!res.ok) {
      flashText(res.error ?? 'Не удалось вылечиться');
      return;
    }
    await saveAndFlash(res.state, 'Раны залечены. Здоровье полностью восстановлено.', 'heal');
  };

  const tabs: { id: NpcTab; label: string }[] = [{ id: 'talk', label: 'Разговор' }];
  if (npc.roles.includes('quest')) tabs.push({ id: 'quests', label: 'Задания' });
  if (npc.roles.includes('trader')) tabs.push({ id: 'trade', label: 'Товары и скупка' });
  if (npc.roles.includes('healer')) tabs.push({ id: 'heal', label: 'Лечение' });
  if (npc.roles.includes('representative')) tabs.push({ id: 'oath', label: 'Присяга' });

  const npcQuests = worldQuestsForNpc(game, npc.id).slice().sort((a, b) => a.minLevel - b.minLevel);
  const stock = npc.roles.includes('trader') ? worldShopStock(npc.id, game.character.level) : [];
  const sellable = game.inventory.filter((i) => i.sellPrice > 0);
  const derived = recalcDerived(game.character, game.equipment);
  const price = healerCost(game);
  const pendingCount = game.pendingRewards?.length ?? 0;

  return (
    <div className="game-shell npc-shell">
      <header className="top-bar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">{location?.name ?? 'Пустошь'}</span>
        </div>
        <div className="top-bar-right">
          <span className="gold-badge">🪙 {game.gold}</span>
          {pendingCount > 0 && (
            <button type="button" className="btn btn-ghost btn-small" onClick={onBack}>
              🎁 Отложено: {pendingCount}
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-small" onClick={onBack}>
            ← В локацию
          </button>
        </div>
      </header>

      <main className="npc-layout" ref={layoutRef}>
        <section className="npc-card">
          <div className="npc-portrait" aria-hidden="true">
            {npc.icon ? <img className="npc-portrait-img" src={npc.icon} alt="" draggable={false} /> : npcEmoji(npc)}
          </div>
          <div className="npc-meta">
            <h1 className="npc-name">{npc.name}</h1>
            <div className="npc-role">{npc.title ?? 'Житель пустоши'}</div>
            <p className="npc-greeting">{npc.greeting}</p>
            {npc.farewell && <p className="hint-text small">{npc.farewell}</p>}
          </div>
        </section>

        <nav className="npc-tabs" aria-label="Разделы диалога" ref={tabsRef}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`btn ${tab === t.id ? 'btn-primary' : 'btn-ghost'}`}
              data-npc-tab={t.id}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {flash && (
          <div className="banner" role="status">
            <span>{flash}</span>
            <button type="button" className="banner-close" aria-label="Закрыть уведомление" onClick={() => setFlash(null)}>
              ×
            </button>
          </div>
        )}

        {tab === 'talk' && (
          <section className="npc-panel">
            <h2 className="section-title">Разговор</h2>
            <p className="npc-greeting">{npc.greeting}</p>
            <p className="hint-text small">
              {npc.title ? `${npc.title} · ` : ''}
              {location?.name}. Роли: {npc.roles.map((r) => (r === 'trader' ? 'лавка' : r === 'quest' ? 'задания' : r === 'healer' ? 'лечение' : 'присяга')).join(', ')}.
            </p>
            {npc.roles.includes('healer') && (
              <p className="hint-text small">Медик полностью восстановит здоровье за крышки; вне боя здоровье восстанавливается само.</p>
            )}
          </section>
        )}

        {tab === 'trade' && npc.roles.includes('trader') && (
          <div className="npc-columns">
            <section className="npc-panel">
              <h2 className="section-title">Товары · доступно на {game.character.level}-м уровне</h2>
              <div className="npc-list">
                {stock.map((itemId) => {
                  const item = getWorldItemDef(itemId);
                  if (!item) return null;
                  const canBuy = game.gold >= item.price;
                  const compareRows = buildComparisonRows(game, item);
                  const effects = itemEffectLines(item);
                  const equippable = Boolean(item.slot) && item.kind !== 'consumable' && item.kind !== 'quest';
                  return (
                    <div key={itemId} className="npc-row" data-shop-item={itemId}>
                      <div className="npc-row-info">
                        {item.icon ? (
                          <div className="npc-row-name">
                            <img className="item-icon-img trade-icon" src={item.icon} alt="" draggable={false} /> {item.name}
                          </div>
                        ) : (
                          <div className="item-text-card">{itemFallbackText(item)}</div>
                        )}
                        <div className="npc-row-desc">{item.description}</div>
                        {item.requirements?.level && (
                          <div className="npc-row-req">
                            Требует уровень {item.requirements.level}
                            {item.requirements.stats
                              ? ` · ${Object.entries(item.requirements.stats).map(([k, v]) => `${statName(k)} ${v}`).join(', ')}`
                              : ''}
                          </div>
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
                          onClick={() => void handleBuy(itemId)}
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
              {pendingCount > 0 && (
                <p className="hint-text small">
                  Отложенные награды: {pendingCount}. После продажи свободные места сразу займут предметы из очереди.
                </p>
              )}
              {sellable.length === 0 && <p className="hint-text">В сумке нет предметов, которые торговец готов скупить.</p>}
              <div className="npc-list">
                {sellable.map((item) => (
                  <div key={item.uid} className="npc-row" data-sell-uid={item.uid}>
                    <div className="npc-row-info">
                      <div className="npc-row-name">{item.name}</div>
                      <div className="npc-row-desc">Цена продажи: {item.sellPrice} 🪙</div>
                    </div>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => void handleSell(item.uid)}>
                      Продать
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'quests' && npc.roles.includes('quest') && (
          <section className="npc-panel">
            <h2 className="section-title">Задания · {npc.name}</h2>
            {npc.id === 'npc_overseer' && (
              <div className="oath-note" role="note">
                <div className="oath-note-title">Присяга</div>
                {game.character.level < OATH_RULES.minLevel ? (
                  <p className="hint-text small">
                    Присяга откроется на {OATH_RULES.minLevel}-м уровне: до этого герой остаётся нейтралом. Сейчас у
                    героя {game.character.level}-й уровень.
                  </p>
                ) : game.character.faction === null ? (
                  <p className="hint-text small">
                    Теперь можно добровольно присягнуть одной из пяти сторон. Представители ждут в своих локациях:
                    Устав — Убежище 12, Пепел — Соль, Анархия — Соляной тракт, Контур — Кузня (с 20-го уровня),
                    Осколки — Руины Старого города. Первый вход бесплатный; присяга не обязательна.
                  </p>
                ) : (
                  <p className="hint-text small">
                    Герой уже во фракции «{factionConfig(game.character.faction).title}». Сменить сторону можно через
                    представителей: выход и повторный вход стоят по {OATH_RULES.exitCost} крышек. Контур принимает
                    только с 20-го уровня.
                  </p>
                )}
              </div>
            )}
            {npcQuests.length === 0 && <p className="hint-text">Пока поручений нет.</p>}
            {npcQuests.map((def) => {
              const qs = worldGetQuestState(game, def.id);
              const progress = qs ? worldQuestProgress(game, def.id) : 0;
              const ready = Boolean(qs && qs.status === 'completed');
              const blocked = !qs ? worldQuestBlockReason(game, def.id) : null;
              const rewardOptions = ready ? worldQuestRewardOptions(game, def.id) : [];
              const targets = worldQuestTargetLocations(game, def.id)
                .filter((id) => (WORLD21_LOCATION_BY_ID[id]?.levelRange[0] ?? 1) <= Math.max(1, game.character.level + 2))
                .map((id) => WORLD21_LOCATION_BY_ID[id]?.name ?? id);
              const dialogue = worldQuestDialogue(game, def.id);
              const rewardItem = def.rewards.itemId ? getWorldItemDef(def.rewards.itemId)?.name : undefined;
              return (
                <div key={def.id} className="quest-row" data-quest-id={def.id}>
                  <div className="quest-head">
                    <h3 className="quest-title">
                      {def.title} <span className="quest-code">{def.code}</span>
                    </h3>
                    <span className="tag tag-muted">{TYPE_LABELS[def.type] ?? def.type}</span>
                    {qs && (
                      <span className={`tag ${qs.status === 'rewarded' ? 'tag-muted' : 'tag-quest'}`}>
                        {qs.status === 'rewarded'
                          ? 'Награда получена'
                          : ready
                            ? 'Готово к сдаче'
                            : def.type === 'post'
                              ? 'Активно · ждёт пост'
                              : `Прогресс: ${Math.min(progress, def.count)} / ${def.count}`}
                      </span>
                    )}
                    {!qs && <span className="tag tag-muted">доступно с {def.minLevel} ур.</span>}
                  </div>
                  <p className="quest-desc">{def.description}</p>
                  {dialogue.map((line, i) => (
                    <p key={i} className="quest-line">{line}</p>
                  ))}
                  {targets.length > 0 && (
                    <p className="hint-text small">Где искать: {targets.join(' · ')}.</p>
                  )}
                  {def.type === 'post' && def.actionLocationId && (
                    <p className="hint-text small">
                      Пост: «{WORLD21_LOCATION_BY_ID[def.actionLocationId]?.name ?? def.actionLocationId}».
                      {def.requiresVisited?.length ? ` Нужно посетить: ${def.requiresVisited.map((id) => WORLD21_LOCATION_BY_ID[id]?.name ?? id).join(', ')}.` : ''}
                    </p>
                  )}
                  {def.type === 'inspect' && def.objects?.length ? (
                    <p className="hint-text small">
                      Объекты: {def.objects.map((o) => `${o.label} (${WORLD21_LOCATION_BY_ID[o.locationId]?.name ?? o.locationId})`).join('; ')}.
                    </p>
                  ) : null}
                  <div className="quest-rewards">
                    Награда: {def.rewards.exp} опыта, {def.rewards.gold} 🪙
                    {rewardItem ? `, предмет «${rewardItem}»` : ''}
                    {def.grantsPermit ? `, ${permitText([def.grantsPermit])}` : ''}
                    {def.rewardAlternatives?.length
                      ? ` (альтернативы при наличии основного: ${def.rewardAlternatives.map((a) => `«${getWorldItemDef(a.itemId)?.name ?? a.itemId}»`).join(', ')})`
                      : ''}
                  </div>
                  <div className="quest-actions">
                    {!qs && (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={Boolean(blocked)}
                          title={blocked ?? undefined}
                          onClick={() => void handleAccept(def.id)}
                        >
                          Взять задание
                        </button>
                        {blocked && <span className="hint-text small">{blocked}</span>}
                      </>
                    )}
                    {qs && qs.status === 'active' && def.type !== 'post' && (
                      <button type="button" className="btn btn-ghost" disabled>
                        Выполняется
                      </button>
                    )}
                    {qs && def.type === 'post' && (
                      <span className="hint-text small">
                        {qs.status === 'rewarded'
                          ? 'Задание сдано на посту.'
                          : `Выполните действие «${def.actionLabel ?? 'пост'}» в локации «${WORLD21_LOCATION_BY_ID[def.actionLocationId ?? '']?.name ?? def.actionLocationId ?? 'пост'}». Здесь задание не сдаётся.`}
                      </span>
                    )}
                    {ready && def.type !== 'post' && rewardOptions.length <= 1 && (
                      <button type="button" className="btn btn-primary" onClick={() => void handleComplete(def.id)}>
                        Сдать задание
                      </button>
                    )}
                    {ready && def.type !== 'post' && rewardOptions.length > 1 && (
                      <div className="quest-reward-choice">
                        <div className="hint-text small">
                          «{rewardItem ?? 'Основной предмет'}» уже есть у героя — выберите награду:
                        </div>
                        <div className="quest-reward-options">
                          {rewardOptions.map((opt) => (
                            <button
                              key={opt.itemId}
                              type="button"
                              className={`btn btn-small ${opt.isMain ? 'btn-ghost' : 'btn-primary'}`}
                              onClick={() => void handleComplete(def.id, opt.isMain ? undefined : opt.itemId)}
                            >
                              {opt.isMain ? 'Ещё один' : 'Взять'} «{opt.name}»
                              {opt.count > 1 ? ` ×${opt.count}` : ''}
                              {opt.hint ? ` — ${opt.hint}` : ''}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {game.pendingRewards?.length ? (
              <p className="hint-text small">
                В отложенных наградах: {game.pendingRewards.length}. Если при сдаче сумка полна, задание не спишет
                предметы и прогресс сохранится; освободите место и попробуйте снова.
              </p>
            ) : null}
          </section>
        )}

        {tab === 'heal' && npc.roles.includes('healer') && (
          <section className="npc-panel">
            <h2 className="section-title">Лечение</h2>
            <p className="hint-text">
              Полное восстановление здоровья стоит {price} 🪙 ({BALANCE_HEALER_PER_LEVEL_TEXT}). Вне боя здоровье также
              восстанавливается само по себе.
            </p>
            <p>
              Текущее здоровье: <strong>{game.character.hp}</strong> / {derived.maxHp}
            </p>
            <button type="button" className="btn btn-primary" onClick={() => void handleHeal()}>
              Вылечиться за {price} 🪙
            </button>
          </section>
        )}

        {tab === 'oath' && npc.roles.includes('representative') && rep && repFaction && (
          <section className="npc-panel oath-panel" aria-label={`Присяга: ${repFaction.title}`}>
            <h2 className="section-title">Присяга · {repFaction.title}</h2>
            <p className="hint-text oath-status">
              Сейчас: <b>{currentDef.title}</b> · уровень {game.character.level} · крышек {game.gold}.
            </p>
            <p className="hint-text small">
              Присяга доступна с {oathMinLevel}-го уровня и только у представителя выбранной фракции. Первый вход
              бесплатный; выход у своего представителя — {OATH_RULES.exitCost} крышек; повторный вход —{' '}
              {OATH_RULES.reentryCost} крышек, даже в прежнюю фракцию. Присяга не обязательна.
            </p>
            <p className="hint-text small oath-bonus-line">{repFaction.description}</p>
            {isKonturWorld && (
              <p className="hint-text small" data-oath-charge-note="kontur">
                Максимум заряда растёт суммарно на +4: +2 от бонуса Контура и ещё +2 от +1 интеллекта.
              </p>
            )}
            {isKonturWorld && (
              <p className="hint-text small">
                Контур в новом мире принимает только с {KONTUR_WORLD_MIN_LEVEL}-го уровня и только у Мастера Реле в
                Кузне. Выход доступен там же; повторный вход — {OATH_RULES.reentryCost} крышек и снова с{' '}
                {KONTUR_WORLD_MIN_LEVEL}-го уровня.
              </p>
            )}

            {quote && !quote.ok ? (
              <div className="oath-blocked">
                <p>
                  {quote.reason === 'level' && rep.factionId === 'kontur' && game.version >= WORLD_SAVE_VERSION
                    ? 'Присяга Контуру доступна с 20-го уровня: раньше Кузня закрыта.'
                    : OATH_ERROR_TEXT[quote.reason] ?? 'Присяга сейчас недоступна.'}
                </p>
                {quote.reason === 'leave-first' && ownRep && (
                  <p className="hint-text small">Выйти из текущей фракции можно у {ownRepLabel}.</p>
                )}
              </div>
            ) : quote && quote.ok ? (
              <>
                <div className="oath-offer">
                  <div className="oath-offer-title">
                    {quote.action === 'enter'
                      ? `Присяга фракции «${repFaction.title}»`
                      : `Выход из фракции «${repFaction.title}»`}
                  </div>
                  <div className="oath-price">
                    Цена: {quote.cost === 0 ? 'бесплатно — первый вход' : `${quote.cost} крышек`}
                  </div>
                  <p className="hint-text small">
                    {quote.action === 'enter'
                      ? 'Бонусы фракции начнут действовать сразу после присяги.'
                      : 'Бонусы фракции снимутся. Вложенные очки характеристик и экипировка сохранятся.'}
                  </p>
                  <div className="oath-preview" aria-label="Изменение характеристик">
                    <div className="oath-preview-title">Что изменится</div>
                    {oathChanges(game, quote.next.factionId).length > 0 ? (
                      <div className="oath-changes">
                        {oathChanges(game, quote.next.factionId).map((row) => (
                          <div key={row.label} className="oath-change">
                            <span className="oath-change-label">{row.label}</span>
                            <span className="oath-change-values">{row.before} → {row.after}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="hint-text small">Характеристики не изменятся.</div>
                    )}
                  </div>
                </div>
                {confirmAction === quote.action ? (
                  <div className="oath-confirm" role="group" aria-label="Подтверждение присяги">
                    <p className="oath-confirm-text">
                      {quote.action === 'enter'
                        ? `Подтвердите присягу фракции «${repFaction.title}».`
                        : `Подтвердите выход из фракции «${repFaction.title}».`}{' '}
                      {quote.cost > 0 ? `Стоимость — ${quote.cost} крышек.` : 'Бесплатно.'}
                    </p>
                    <div className="oath-actions">
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleOathConfirm()}>
                        {quote.action === 'enter' ? 'Подтвердить присягу' : 'Подтвердить выход'}
                      </button>
                      <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setConfirmAction(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="oath-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => setConfirmAction(quote.action)}
                    >
                      {quote.action === 'enter'
                        ? `Присягнуть фракции «${repFaction.title}» · ${quote.cost === 0 ? 'бесплатно' : `${quote.cost} крышек`}`
                        : `Выйти из фракции «${repFaction.title}» · ${quote.cost} крышек`}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="oath-blocked"><p>Присяга сейчас недоступна.</p></div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

const BALANCE_HEALER_PER_LEVEL_TEXT = `${BALANCE.healer.costPerLevel} крышек за уровень`;
