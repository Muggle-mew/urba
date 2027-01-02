// #21: экран локации мира v4 — карточки встреч, NPC с несколькими ролями, подземелья,
// объекты заданий, посты О6/С6 и дороги с условиями.
import { useMemo, useState } from 'react';
import {
  BALANCE,
  WORLD21_CITY_BY_ID,
  WORLD21_DUNGEONS,
  WORLD21_ENEMY_BY_ID,
  WORLD21_LOCATION_BY_ID,
  WORLD21_NPC_BY_ID,
  WORLD21_QUEST_BY_ID,
  WORLD21_REGION_BY_ID,
  factionConfig,
  getWorldItemDef,
} from '@urba/shared';
import type { EncounterState, EnemyDef, GameState, InventoryItem } from '@urba/shared';
import type { WorldRegionId } from '@urba/shared';
import {
  consumeItem,
  levelWarning,
  recalcDerived,
  scaleWorldEnemy,
  travelRequirementError,
  worldInspectObject,
  worldPostActions,
  worldTravelRemaining,
  worldUsePost,
} from '@urba/engine';
import { InteractiveScene } from '../../components/InteractiveScene';
import { ChatPanel } from '../ChatPanel';
import { HeroPanel } from '../HeroPanel';
import { playSound } from '../sound';
import { WorldQuestsPanel } from './WorldQuestsPanel';
import { boundaryRequirementHint, enemyEmoji, goldText, npcEmoji, npcRoleTitle } from './worldDisplay';
import type { NpcTab } from './worldTypes';

interface Props {
  game: GameState;
  banner: string | null;
  error: string | null;
  onChange: (state: GameState) => Promise<boolean>;
  onStartEncounter: (card: EncounterState) => void;
  onEnterDungeon: (dungeonId: string) => void;
  onTravel: (toId: string) => void;
  onTalkNpc: (npcId: string, tab?: NpcTab) => void;
  onOpenMap: () => void;
  onOpenInventory: () => void;
  onOpenLore: () => void;
  onToggleSound: () => void;
  onReset: () => void;
  onDismissBanner: () => void;
  onClearError: () => void;
}

const ROLE_TAB: Record<string, NpcTab> = {
  trader: 'trade',
  quest: 'quests',
  healer: 'heal',
  representative: 'oath',
};

function formatEnemy(enemy: EnemyDef): string {
  return `ур. ${enemy.level} · HP ${enemy.maxHp} · урон ${enemy.minDamage}–${enemy.maxDamage}`;
}

export function WorldLocation({
  game,
  banner,
  error,
  onChange,
  onStartEncounter,
  onEnterDungeon,
  onTravel,
  onTalkNpc,
  onOpenMap,
  onOpenInventory,
  onOpenLore,
  onToggleSound,
  onReset,
  onDismissBanner,
  onClearError,
}: Props) {
  const [flash, setFlash] = useState<string | null>(null);
  const [pendingCard, setPendingCard] = useState<EncounterState | null>(null);
  const [pendingDungeon, setPendingDungeon] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const loc = WORLD21_LOCATION_BY_ID[game.locationId];
  const region = loc ? WORLD21_REGION_BY_ID[loc.region as WorldRegionId] : undefined;
  const city = loc?.cityId ? WORLD21_CITY_BY_ID[loc.cityId] : undefined;
  const faction = factionConfig(game.character.faction);
  const dungeons = useMemo(() => WORLD21_DUNGEONS.filter((d) => d.locationId === game.locationId), [game.locationId]);
  const pendingDungeonDef = pendingDungeon ? dungeons.find((d) => d.id === pendingDungeon) : undefined;
  const encounters = game.world?.encounters[game.locationId] ?? [];
  const travelling = Boolean(game.travel);
  const secondsLeft = worldTravelRemaining(game);
  const travelTarget = game.travel ? WORLD21_LOCATION_BY_ID[game.travel.toId] : undefined;
  const travelTotal = game.travel ? Math.max(1, (game.travel.endsAt - game.travel.startedAt) / 1000) : 1;
  const travelPct = game.travel
    ? Math.max(0, Math.min(100, 100 - (secondsLeft / travelTotal) * 100))
    : 0;
  const warning = loc ? levelWarning(game.character.level, loc.levelRange, loc.name) : null;
  const derived = recalcDerived(game.character, game.equipment);
  const sound = game.settings.sound;
  const pendingCount = game.pendingRewards?.length ?? 0;

  const npcs = loc ? loc.npcs.map((id) => WORLD21_NPC_BY_ID[id]).filter(Boolean) : [];

  // Активные задания-осмотры: показываем только те объекты, что находятся в текущей локации.
  const objectActions = game.quests.flatMap((qs) => {
    if (qs.status !== 'active') return [];
    const def = WORLD21_QUEST_BY_ID[qs.id];
    if (!def || def.type !== 'inspect') return [];
    return (def.objects ?? [])
      .filter((o) => o.locationId === game.locationId)
      .map((o) => ({
        questId: qs.id,
        code: def.code,
        title: def.title,
        objectId: o.id,
        label: o.label,
        marked: Boolean(qs.marks?.includes(o.id)),
      }));
  });
  const posts = worldPostActions(game, game.locationId);
  const lockedRoads = loc
    ? loc.neighbors
        .map((n) => {
          if (!n.requires) return null;
          const hint = boundaryRequirementHint(game, n.requires);
          if (!hint) return null;
          return { id: n.id, name: WORLD21_LOCATION_BY_ID[n.id]?.name ?? n.id, hint };
        })
        .filter((road): road is { id: string; name: string; hint: string } => Boolean(road))
    : [];

  const consumableGroups: { item: InventoryItem; count: number }[] = [];
  for (const item of game.inventory) {
    if (!item.use || (!item.use.hp && !item.use.spirit)) continue;
    const existing = consumableGroups.find((g) => g.item.id === item.id);
    if (existing) existing.count += 1;
    else consumableGroups.push({ item, count: 1 });
  }

  const flashText = (text: string) => {
    setFlash(text);
    window.setTimeout(() => setFlash((m) => (m === text ? null : m)), 3500);
  };

  const handleInspect = async (objectId: string) => {
    const res = worldInspectObject(game, objectId);
    if (!res.ok) {
      flashText(res.error ?? 'Не удалось осмотреть объект');
      return;
    }
    if (res.alreadyMarked) {
      flashText('Этот объект уже отмечен — повторно счётчик не растёт.');
      return;
    }
    const ok = await onChange(res.state);
    if (!ok) return;
    playSound('click', sound);
    flashText('Объект отмечен. Прогресс задания сохранён.');
  };

  const handlePost = async (questId: string) => {
    const res = worldUsePost(game, questId);
    if (!res.ok) {
      flashText(res.error ?? 'Пока нельзя выполнить действие на посту');
      return;
    }
    const ok = await onChange(res.state);
    if (!ok) return;
    playSound('buy', sound);
    const def = WORLD21_QUEST_BY_ID[questId];
    flashText(
      `Пост выполнен: ${def?.title ?? questId}.${res.permitGranted ? ` Получен допуск (${res.permitGranted === 'salt' ? 'Соль' : 'Кузня'}).` : ''} Награда зачислена.`,
    );
  };

  const handleUseItem = async (uid: string) => {
    const res = consumeItem(game, uid);
    if (!res.ok) {
      flashText(res.error ?? 'Не удалось использовать предмет');
      return;
    }
    const ok = await onChange(res.state);
    if (ok) playSound('heal', sound);
  };

  const handleStartPending = () => {
    if (!pendingCard) return;
    const card = pendingCard;
    setPendingCard(null);
    onStartEncounter(card);
  };

  // #21 аудит: вход ниже рекомендуемого уровня не запрещаем, но предупреждаем о сложности
  // и потере прогресса похода при выходе (добыча остаётся). В диапазоне/выше — вход как раньше.
  const handleEnterDungeonClick = (dungeonId: string) => {
    const def = dungeons.find((d) => d.id === dungeonId);
    if (!def) return;
    if (game.character.level < def.levelRange[0]) {
      setPendingDungeon(dungeonId);
      return;
    }
    onEnterDungeon(dungeonId);
  };

  const handleDungeonConfirm = () => {
    if (!pendingDungeon) return;
    const dungeonId = pendingDungeon;
    setPendingDungeon(null);
    onEnterDungeon(dungeonId);
  };

  if (!loc) return null;

  return (
    <div className="game-shell world-location-shell" style={{ ['--accent' as string]: faction.colors.accent }}>
      <header className="top-bar location-topbar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Три земли</span>
        </div>
        <div className="topbar-status">
          {game.travel ? (
            <div className="travel-status" role="status">
              <span className="travel-status-text">
                🚶 В пути{travelTarget ? ` в «${travelTarget.name}»` : ''}… осталось {secondsLeft} с
              </span>
              <div className="travel-bar">
                <div className="travel-bar-fill" style={{ width: `${travelPct}%` }} />
              </div>
            </div>
          ) : (
            <div className="travel-status travel-status-idle">
              <span className="location-chip">{loc.name}</span>
              <span className="hint-text small">
                {region?.name} · {city ? 'город' : 'пустошь'} · ур. {loc.levelRange[0]}–{loc.levelRange[1]}
              </span>
            </div>
          )}
        </div>
        <div className="top-bar-right">
          <span className="gold-badge">🪙 {game.gold}</span>
          {pendingCount > 0 && (
            <button type="button" className="btn btn-ghost btn-small pending-badge" onClick={onOpenInventory}>
              🎁 Отложено: {pendingCount}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-small"
            title={game.settings.sound ? 'Выключить звук' : 'Включить звук'}
            aria-label={game.settings.sound ? 'Выключить звук' : 'Включить звук'}
            onClick={onToggleSound}
          >
            {game.settings.sound ? '🔊' : '🔇'}
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={onOpenMap}>
            Карта
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={onOpenInventory}>
            Инвентарь
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={onOpenLore}>
            Лор
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmReset(true)}>
            Сброс
          </button>
        </div>
      </header>

      {banner && (
        <div className="banner" role="status">
          <span>{banner}</span>
          <button type="button" className="banner-close" aria-label="Закрыть уведомление" onClick={onDismissBanner}>
            ×
          </button>
        </div>
      )}
      {error && (
        <div className="banner banner-error" role="alert">
          <span>{error}</span>
          <button type="button" className="banner-close" aria-label="Закрыть уведомление" onClick={onClearError}>
            ×
          </button>
        </div>
      )}
      {flash && (
        <div className="banner" role="status">
          <span>{flash}</span>
          <button type="button" className="banner-close" aria-label="Закрыть уведомление" onClick={() => setFlash(null)}>
            ×
          </button>
        </div>
      )}

      <main className="world-location-grid">
        <div className="world-location-main">
          <section className="world-scene-card" aria-label={`Локация: ${loc.name}`}>
            <InteractiveScene
              background={loc.background}
              backgrounds={loc.backgrounds}
              sprites={[]}
              onAreaClick={() => undefined}
              aspectRatio="16 / 8"
              className="world-location-scene"
            >
              <div className="scene-overlay-top world-scene-overlay">
                <div className="location-kicker">
                  {region?.name} · {city ? `город ${city.name}` : 'пустошь'}
                </div>
                <h1 className="location-title">{loc.name}</h1>
                <div className="location-badges">
                  <span className="tag tag-muted level-badge">
                    Уровни {loc.levelRange[0]}–{loc.levelRange[1]}
                  </span>
                  {warning && <span className="tag tag-warn">уровень героя: {game.character.level}</span>}
                </div>
                <p className="location-desc">{loc.description}</p>
              </div>
            </InteractiveScene>
            {warning && <div className="scene-warning world-scene-warning">{warning}</div>}
            <div className="scene-roads world-scene-roads" aria-label="Дороги из локации">
              <span className="scene-roads-label">Дороги:</span>
              {loc.neighbors.map((n) => {
                const target = WORLD21_LOCATION_BY_ID[n.id];
                if (!target) return null;
                const reqError = n.requires ? travelRequirementError(game, n.requires) : null;
                const reqHint = n.requires ? boundaryRequirementHint(game, n.requires) : null;
                return (
                  <button
                    key={n.id}
                    type="button"
                    className="btn btn-ghost btn-small travel-btn"
                    disabled={travelling || Boolean(reqError)}
                    title={travelling ? 'Переход уже идёт — дождитесь прибытия.' : reqHint ?? reqError ?? undefined}
                    data-travel-to={n.id}
                    onClick={() => onTravel(n.id)}
                  >
                    <span className="travel-btn-name">
                      {target.name} {reqError ? '🔒' : ''}
                    </span>
                    <span className="travel-btn-time">🚶 {n.seconds} с</span>
                  </button>
                );
              })}
            </div>
            {lockedRoads.length > 0 && (
              <div className="hint-text small world-gate-hint" data-boundary-hint="location">
                {lockedRoads.map((road) => (
                  <p key={road.id} data-boundary-road={road.id}>
                    <b>{road.name}</b>: {road.hint}
                  </p>
                ))}
              </div>
            )}
          </section>

          <section className="world-section" aria-label="Встречи в локации">
            <div className="panel-head">
              <h2 className="section-title">Встречи</h2>
            <span className="hint-text small">Уровень и вид фиксируются до боя; после победы или ничьей карточка обновляется, после поражения враг остаётся.</span>
            </div>
            {encounters.length === 0 ? (
              <p className="hint-text small">В этой локации сейчас нет встреч.</p>
            ) : (
              <div className="encounter-grid">
                {encounters.map((card) => {
                  const base = WORLD21_ENEMY_BY_ID[card.species];
                  if (!base) return null;
                  const scaled = scaleWorldEnemy(card.species, card.level);
                  return (
                    <article key={card.id} className="encounter-card" data-encounter-id={card.id} data-species={card.species}>
                      <div className="encounter-avatar" aria-hidden="true">
                        {base.icon ? <img src={base.icon} alt="" draggable={false} /> : enemyEmoji(base)}
                      </div>
                      <div className="encounter-body">
                        <div className="encounter-name">{base.name}</div>
                        <div className="encounter-meta">{formatEnemy(scaled)}</div>
                        <div className="encounter-reward">
                          Награда: {scaled.rewards.exp} опыта, {goldText(scaled.rewards.gold)}
                          {scaled.rewards.itemId
                            ? `, «${getWorldItemDef(scaled.rewards.itemId)?.name ?? scaled.rewards.itemId}»`
                            : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        disabled={travelling || game.character.hp <= 0}
                        onClick={() => setPendingCard(card)}
                      >
                        Сразиться
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {npcs.length > 0 && (
            <section className="world-section" aria-label="NPC локации">
              <div className="panel-head">
                <h2 className="section-title">Кто здесь</h2>
                <span className="hint-text small">У одного NPC может быть несколько ролей.</span>
              </div>
              <div className="npc-grid">
                {npcs.map((npc) => (
                  <article key={npc.id} className="npc-card" data-npc-id={npc.id}>
                    <div className="npc-avatar" aria-hidden="true">
                      {npc.icon ? <img src={npc.icon} alt="" draggable={false} /> : npcEmoji(npc)}
                    </div>
                    <div className="npc-body">
                      <div className="npc-name">{npc.name}</div>
                      <div className="npc-title">{npc.title ?? 'Житель пустоши'}</div>
                      <div className="npc-roles">
                        {npc.roles.map((role) => (
                          <span key={role} className="tag tag-muted">
                            {npcRoleTitle(npc, role)}
                          </span>
                        ))}
                      </div>
                      <div className="npc-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-small"
                          disabled={travelling}
                          onClick={() => onTalkNpc(npc.id, 'talk')}
                        >
                          Поговорить
                        </button>
                        {npc.roles.map((role) => {
                          const tab = ROLE_TAB[role];
                          if (!tab) return null;
                          return (
                            <button
                              key={role}
                              type="button"
                              className="btn btn-ghost btn-small"
                              disabled={travelling}
                              data-npc-role={role}
                              onClick={() => onTalkNpc(npc.id, tab)}
                            >
                              {npcRoleTitle(npc, role)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {dungeons.length > 0 && (
            <section className="world-section" aria-label="Подземелья">
              <div className="panel-head">
                <h2 className="section-title">Подземелья</h2>
                <span className="hint-text small">Три этажа по четыре комнаты; в глубине — босс.</span>
              </div>
              <div className="dungeon-grid">
                {dungeons.map((d) => (
                  <article key={d.id} className="dungeon-card" data-dungeon-id={d.id}>
                    <div className="dungeon-emoji" aria-hidden="true">🕳</div>
                    <div className="dungeon-body">
                      <div className="dungeon-name">{d.name}</div>
                      <div className="hint-text small">
                        Уровни {d.levelRange[0]}–{d.levelRange[1]} · {d.floors} этажа
                      </div>
                      <p className="hint-text small">{d.description}</p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-small"
                      data-dungeon-enter={d.id}
                      disabled={travelling || game.character.hp <= 0}
                      onClick={() => handleEnterDungeonClick(d.id)}
                    >
                      Войти
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}

          {(objectActions.length > 0 || posts.length > 0) && (
            <section className="world-section" aria-label="Цели заданий на месте">
              <div className="panel-head">
                <h2 className="section-title">Цели на месте</h2>
                <span className="hint-text small">Осмотрите объекты и выполните действия на посту.</span>
              </div>
              <div className="objective-list">
                {objectActions.map((o) => (
                  <div key={o.objectId} className="objective-row">
                    <div>
                      <div className="objective-title">
                        {o.label} <span className="quest-code">{o.code}</span>
                      </div>
                      <div className="hint-text small">{o.title}</div>
                    </div>
                    {o.marked ? (
                      <span className="tag tag-muted">✓ отмечено</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        data-object-id={o.objectId}
                        disabled={travelling}
                        onClick={() => void handleInspect(o.objectId)}
                      >
                        Осмотреть
                      </button>
                    )}
                  </div>
                ))}
                {posts.map((p) => (
                  <div key={p.questId} className="objective-row" data-post-id={p.questId}>
                    <div>
                      <div className="objective-title">
                        {p.label} <span className="quest-code">{p.code}</span>
                      </div>
                      <div className="hint-text small">
                        {p.ready ? 'Все нужные места посещены — можно выполнить действие.' : p.reason ?? 'Пока не готово.'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-small"
                      disabled={travelling || !p.ready}
                      onClick={() => void handlePost(p.questId)}
                    >
                      {p.label}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="world-location-side">
          <HeroPanel game={game} onOpenInventory={onOpenInventory} onOpenLore={onOpenLore} />
          <WorldQuestsPanel game={game} />
          <ChatPanel />
        </aside>
      </main>

      {pendingCard && (() => {
        const base = WORLD21_ENEMY_BY_ID[pendingCard.species];
        if (!base) return null;
        const scaled = scaleWorldEnemy(pendingCard.species, pendingCard.level);
        return (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Подготовка к бою: ${base.name}`}>
            <div className="modal-card prebattle-modal">
              <div className="location-kicker">Перед боем</div>
              <h2 className="prebattle-title">Противник: {base.name}</h2>
              <p className="prebattle-sub">
                {formatEnemy(scaled)}. Ваш герой:{' '}
                <b>{game.character.hp}/{derived.maxHp} HP</b>, заряд <b>{game.character.spirit}/{derived.maxSpirit}</b>.
              </p>
              {scaled.boss && <p className="prebattle-sub">Босс: при HP ≤ 50% вторая фаза усиливает урон и броню.</p>}
              {game.character.hp < derived.maxHp * 0.5 && (
                <p className="prebattle-warn">
                  Здоровье ниже половины. Можно подлечиться стимулятором, но решение за вами — в бой можно идти и так.
                </p>
              )}
              <div className="section-title small">Быстрое лечение</div>
              {consumableGroups.length === 0 && (
                <p className="hint-text small">Стимуляторов и антирада нет. Купить их можно у Скупщика Грэма в «Убежище 12» или у торговцев в Соли и Кузне.</p>
              )}
              {consumableGroups.length > 0 && (
                <div className="prebattle-items">
                  {consumableGroups.map(({ item, count }) => (
                    <button
                      key={item.uid}
                      type="button"
                      className="btn btn-ghost btn-small prebattle-item-btn"
                      onClick={() => void handleUseItem(item.uid)}
                    >
                      Использовать «{item.name}»{item.use?.hp ? ` (+${item.use.hp} HP)` : ''}
                      {item.use?.spirit ? ` (+${item.use.spirit} ед. заряда)` : ''} · {count} шт.
                    </button>
                  ))}
                </div>
              )}
              <p className="hint-text small">
                Вне боя здоровье восстанавливается само: +{BALANCE.recovery.hpPerTick} HP раз в{' '}
                {Math.round(BALANCE.recovery.intervalMs / 1000)} с. В бою заряд восстанавливается на{' '}
                {BALANCE.combat.spiritRegenPerTurn} за ход, если бой не завершился.
              </p>
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setPendingCard(null)}>
                  Отмена
                </button>
                <button type="button" className="btn btn-primary" onClick={handleStartPending}>
                  В бой
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {pendingDungeonDef && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Вход в подземелье: ${pendingDungeonDef.name}`}
          data-dungeon-warning={pendingDungeonDef.id}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setPendingDungeon(null);
          }}
        >
          <div className="modal-card dungeon-level-warning">
            <div className="location-kicker">Рекомендация по уровню</div>
            <h2>Войти в «{pendingDungeonDef.name}»?</h2>
            <p>
              Рекомендуемые уровни:{' '}
              <b>
                {pendingDungeonDef.levelRange[0]}–{pendingDungeonDef.levelRange[1]}
              </b>
              . У героя {game.character.level}-й уровень — подземелье может оказаться сложнее, чем обычно.
            </p>
            <p>
              Войти можно и сейчас. Если выйти из подземелья, прогресс похода потеряется, а добыча останется с вами.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                data-dungeon-action="cancel"
                autoFocus
                onClick={() => setPendingDungeon(null)}
              >
                Отмена
              </button>
              <button
                type="button"
                className="btn btn-primary"
                data-dungeon-action="enter"
                onClick={handleDungeonConfirm}
              >
                Войти всё равно
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmReset && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h2>Сбросить профиль #21?</h2>
            <p>
              Будет удалён только новый профиль (v4). Профиль #12 и его резервная копия останутся на месте для отката;
              при следующем запуске перенос можно будет подтвердить заново.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmReset(false)}>
                Отмена
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmReset(false);
                  onReset();
                }}
              >
                Да, сбросить #21
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
