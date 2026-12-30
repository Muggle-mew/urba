import { useState } from 'react';
import {
  BALANCE,
  CITY_BY_ID,
  LOCATION_BY_ID,
  NPC_BY_ID,
  NPC_ROLE_NAMES,
  QUEST_BY_ID,
  factionConfig,
  levelRangeText,
} from '@urba/shared';
import type { EnemyDef, GameState, InventoryItem } from '@urba/shared';
import { levelWarning, locationDungeons, questProgress, recalcDerived, travelRemaining } from '@urba/engine';
import { InteractiveScene } from '../components/InteractiveScene';
import type { SceneSprite } from '../components/InteractiveScene';
import { ChatPanel } from './ChatPanel';
import { HeroPanel } from './HeroPanel';
import { QuestsPanel } from './QuestsPanel';

interface Props {
  game: GameState;
  banner: string | null;
  error: string | null;
  enemyById: (id: string) => EnemyDef | undefined;
  onDismissBanner: () => void;
  onClearError: () => void;
  onStartBattle: (enemy: EnemyDef) => void;
  onOpenInventory: () => void;
  onOpenLore: () => void;
  onTalkNpc: (npcId: string) => void;
  onTravel: (toId: string) => void;
  onEnterDungeon: (dungeonId: string) => void;
  onOpenMap: () => void;
  onOpenCity: (cityId: string) => void;
  onToggleSound: () => void;
  onUseItem: (uid: string) => void;
  onReset: () => void;
}

/** Эмодзи-заглушки для NPC без спрайта (у представителей фракций пока нет своих изображений). */
const NPC_EMOJI: Record<string, string> = {
  trader: '🧔',
  quest: '👴',
  healer: '🌿',
  representative: '🤝',
};

/**
 * Экран локации. Десктоп (≥900px): всё в одно окно — шапка со статусом, слева 60% ширины:
 * сцена локации высотой 60vh и чат под ней; справа 40%: панель персонажа (60vh) и задания.
 * Мобильные (<900px): вертикальная лента (сцена → персонаж → задания → чат) с прокруткой.
 */
export function LocationScreen({
  game,
  banner,
  error,
  enemyById,
  onDismissBanner,
  onClearError,
  onStartBattle,
  onOpenInventory,
  onOpenLore,
  onTalkNpc,
  onTravel,
  onEnterDungeon,
  onOpenMap,
  onOpenCity,
  onToggleSound,
  onUseItem,
  onReset,
}: Props) {
  const [confirmReset, setConfirmReset] = useState(false);
  // Подготовка к бою: перед входом показываем состояние героя и даём быстро применить расходник.
  const [pendingEnemy, setPendingEnemy] = useState<EnemyDef | null>(null);
  const loc = LOCATION_BY_ID[game.locationId] ?? LOCATION_BY_ID['loc_shelter12'];
  const city = loc.cityId ? CITY_BY_ID[loc.cityId] : undefined;
  const dungeons = locationDungeons(loc.id);
  const faction = factionConfig(game.character.faction);

  const travelling = Boolean(game.travel);
  const secondsLeft = travelRemaining(game);
  const travelTarget = game.travel ? LOCATION_BY_ID[game.travel.toId] : undefined;
  const travelTotal = game.travel ? Math.max(1, (game.travel.endsAt - game.travel.startedAt) / 1000) : 1;
  const travelPct = game.travel
    ? Math.max(0, Math.min(100, 100 - (secondsLeft / travelTotal) * 100))
    : 0;
  const warning = levelWarning(game.character.level, loc.levelRange, loc.name);
  const derived = recalcDerived(game.character, game.equipment);
  // Задания, которые уже готовы к сдаче: подсвечиваем их выдающего NPC в сцене.
  const readyNpcIds = new Set(
    game.quests
      .filter((qs) => {
        if (qs.status === 'rewarded') return false;
        const def = QUEST_BY_ID[qs.id];
        return Boolean(def) && questProgress(game, qs.id) >= (def?.count ?? 1);
      })
      .map((qs) => QUEST_BY_ID[qs.id]?.npcId)
      .filter((id): id is string => Boolean(id)),
  );
  // Расходники для быстрого доступа (группируем одинаковые).
  const consumableGroups: { item: InventoryItem; count: number }[] = [];
  for (const item of game.inventory) {
    if (!item.use || (!item.use.hp && !item.use.spirit)) continue;
    const existing = consumableGroups.find((g) => g.item.id === item.id);
    if (existing) existing.count += 1;
    else consumableGroups.push({ item, count: 1 });
  }

  // Спрайты сцены (горизонтальная сцена 60vw × 60vh): NPC, противники, входы в подземелья.
  const npcSprites: SceneSprite[] = loc.npcs
    .map((npcId) => NPC_BY_ID[npcId])
    .filter(Boolean)
    .map((npc, i) => ({
      id: `npc:${npc.id}`,
      src: npc.icon,
      emoji: npc.icon ? undefined : NPC_EMOJI[npc.role] ?? '👤',
      label: npc.name,
      x: 17 + i * 16,
      y: 40,
      width: 14,
      tone: 'npc' as const,
      ariaLabel: `Поговорить: ${npc.name} (${NPC_ROLE_NAMES[npc.role]})${
        readyNpcIds.has(npc.id) ? ' · задание готово к сдаче' : ''
      }`,
      active: readyNpcIds.has(npc.id),
      disabled: travelling,
    }));
  const enemySprites: SceneSprite[] = loc.enemies
    .map((id) => enemyById(id))
    .filter((e): e is EnemyDef => Boolean(e))
    .map((enemy, i) => ({
      id: `enemy:${enemy.id}`,
      src: enemy.icon,
      label: enemy.name,
      x: 20 + i * 16,
      y: 66,
      width: 14,
      tone: 'enemy' as const,
      ariaLabel: `Сразиться: ${enemy.name} (ур. ${enemy.level})`,
      disabled: travelling || game.character.hp <= 0,
    }));
  const dungeonSprites: SceneSprite[] = dungeons.map((d, i) => ({
    id: `dungeon:${d.id}`,
    src: `assets/map/${d.id}.webp`,
    label: `${d.name} · ${levelRangeText(d.levelRange)}`,
    x: 66 + i * 20,
    y: 66,
    width: 17,
    tone: 'dungeon' as const,
    ariaLabel: `Вход в подземелье: ${d.name}`,
    disabled: travelling || game.character.hp <= 0,
  }));
  const sprites: SceneSprite[] = [...npcSprites, ...enemySprites, ...dungeonSprites];

  const handleArea = (id: string) => {
    if (!id || travelling) return;
    if (id.startsWith('npc:')) {
      onTalkNpc(id.slice('npc:'.length));
      return;
    }
    if (id.startsWith('enemy:')) {
      const enemy = enemyById(id.slice('enemy:'.length));
      if (enemy && game.character.hp > 0) setPendingEnemy(enemy);
      return;
    }
    if (id.startsWith('dungeon:')) {
      if (game.character.hp > 0) onEnterDungeon(id.slice('dungeon:'.length));
    }
  };

  return (
    <div className="game-shell location-shell" style={{ ['--accent' as string]: faction.colors.accent }}>
      <header className="top-bar location-topbar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Пустоши</span>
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
                {city ? `город ${city.name}` : 'тракт пустоши'} · ур. {loc.levelRange[0]}–{loc.levelRange[1]}
              </span>
            </div>
          )}
        </div>

        <div className="top-bar-right">
          <span className="gold-badge">🪙 {game.gold}</span>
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
          <button type="button" className="banner-close" onClick={onClearError}>
            ×
          </button>
        </div>
      )}

      <main className="location-grid">
        <section className="location-scene-cell" aria-label={`Локация: ${loc.name}`}>
          <InteractiveScene
            background={loc.background}
            backgrounds={loc.backgrounds}
            sprites={sprites}
            onAreaClick={handleArea}
            aspectRatio="16 / 10"
            className="location-scene"
          />

          <div className="scene-overlay-top">
            <div className="location-kicker">
              {city ? `Город: ${city.name}` : 'Тракт пустоши'}
              {loc.nodeKind === 'inner' ? ' · внутренняя локация' : ''}
            </div>
            <h1 className="location-title">{loc.name}</h1>
            <div className="location-badges">
              <span className="tag tag-muted level-badge">
                Уровни {loc.levelRange[0]}–{loc.levelRange[1]}
              </span>
              {city && (
                <button
                  type="button"
                  className="btn btn-ghost btn-small city-link-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenCity(city.id);
                  }}
                >
                  Город «{city.name}»
                </button>
              )}
            </div>
            <p className="location-desc">{loc.description}</p>
            {warning && <div className="scene-warning">{warning}</div>}
          </div>

          <div className="scene-roads" aria-label="Дороги">
            <span className="scene-roads-label">Дороги:</span>
            {loc.neighbors.map((n) => {
              const target = LOCATION_BY_ID[n.id];
              return (
                <button
                  key={n.id}
                  type="button"
                  className="btn btn-ghost btn-small travel-btn"
                  disabled={travelling}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTravel(n.id);
                  }}
                >
                  <span className="travel-btn-name">{target?.name ?? n.id}</span>
                  <span className="travel-btn-time">🚶 {n.seconds} с</span>
                </button>
              );
            })}
          </div>
        </section>

        <HeroPanel game={game} onOpenInventory={onOpenInventory} onOpenLore={onOpenLore} />

        <QuestsPanel game={game} />

        <ChatPanel />
      </main>

      {pendingEnemy && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Подготовка к бою: ${pendingEnemy.name}`}>
          <div className="modal-card prebattle-modal">
            <div className="location-kicker">Перед боем</div>
            <h2 className="prebattle-title">Противник: {pendingEnemy.name}</h2>
            <p className="prebattle-sub">
              Уровень {pendingEnemy.level} · урон {pendingEnemy.minDamage}–{pendingEnemy.maxDamage}. Ваш герой:{' '}
              <b>
                {game.character.hp}/{derived.maxHp} HP
              </b>
              , заряд{' '}
              <b>
                {game.character.spirit}/{derived.maxSpirit}
              </b>
              .
            </p>
            {game.character.hp < derived.maxHp * 0.5 && (
              <p className="prebattle-warn">
                Здоровье ниже половины. Можно подлечиться стимулятором, но решение за вами — в бой можно идти и так.
              </p>
            )}
            <div className="section-title small">Быстрое лечение</div>
            {consumableGroups.length === 0 && (
              <p className="hint-text small">
                Стимуляторов и антирада нет. Купить их можно у Скупщика Грэма в «Убежище 12».
              </p>
            )}
            {consumableGroups.length > 0 && (
              <div className="prebattle-items">
                {consumableGroups.map(({ item, count }) => (
                  <button
                    key={item.uid}
                    type="button"
                    className="btn btn-ghost btn-small prebattle-item-btn"
                    onClick={() => onUseItem(item.uid)}
                  >
                    Использовать «{item.name}»{item.use?.hp ? ` (+${item.use.hp} HP)` : ''}
                    {item.use?.spirit ? ` (+${item.use.spirit} ед. заряда)` : ''} · {count} шт.
                  </button>
                ))}
              </div>
            )}
            <p className="hint-text small">
              Вне боя здоровье восстанавливается само: +{BALANCE.recovery.hpPerTick} HP раз в{' '}
              {Math.round(BALANCE.recovery.intervalMs / 1000)} с. Заряд — только в бою: +{BALANCE.combat.spiritRegenPerTurn}{' '}
              ед. за ход, если бой не завершился этим ходом.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setPendingEnemy(null)}>
                Отмена
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const enemy = pendingEnemy;
                  setPendingEnemy(null);
                  onStartBattle(enemy);
                }}
              >
                В бой
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmReset && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h2>Сбросить сохранение?</h2>
            <p>Весь прогресс персонажа будет безвозвратно удалён с этого устройства.</p>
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
                Да, сбросить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
