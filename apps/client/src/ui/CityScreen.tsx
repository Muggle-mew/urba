// Экран города: описание, уровневая привязка, локации города и подземелья региона.
// Сцена — InteractiveScene с плейсхолдерами (спрайты заменяются на PNG без изменения кода).
import { CITY_BY_ID, DUNGEONS, LOCATION_BY_ID, levelRangeText } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { isNeighbor, levelWarning } from '@urba/engine';
import { InteractiveScene } from '../components/InteractiveScene';
import type { SceneSprite } from '../components/InteractiveScene';

interface Props {
  game: GameState;
  cityId: string;
  banner: string | null;
  error: string | null;
  onGoToLocation: (locationId: string) => void;
  onEnterDungeon: (dungeonId: string) => void;
  onBackToMap: () => void;
  onOpenInventory: () => void;
  onDismissBanner: () => void;
  onClearError: () => void;
}

export function CityScreen({
  game,
  cityId,
  banner,
  error,
  onGoToLocation,
  onEnterDungeon,
  onBackToMap,
  onOpenInventory,
  onDismissBanner,
  onClearError,
}: Props) {
  const city = CITY_BY_ID[cityId];
  if (!city) return null;

  const cityLoc = city.locationIds.map((id) => LOCATION_BY_ID[id]).filter(Boolean);
  const dungeons = DUNGEONS.filter((d) => d.cityId === city.id);
  const warning = levelWarning(game.character.level, city.levelRange, city.name);

  const locationSlot = (index: number): { x: number; y: number } => {
    if (cityLoc.length === 1) return { x: 32, y: 36 };
    return index === 0 ? { x: 30, y: 32 } : { x: 70, y: 32 };
  };

  const sprites: SceneSprite[] = [
    ...cityLoc.map<SceneSprite>((loc, index) => {
      const pos = locationSlot(index);
      return {
        id: `loc:${loc.id}`,
        src: `assets/map/${loc.id}.webp`,
        label: `${loc.name}\n${levelRangeText(loc.levelRange)}`,
        x: pos.x,
        y: pos.y,
        width: 24,
        tone: loc.nodeKind === 'inner' ? 'ruins' : 'city',
        active: loc.id === game.locationId,
        ariaLabel: `Локация ${loc.name}, ${levelRangeText(loc.levelRange)}`,
      };
    }),
    ...dungeons.map<SceneSprite>((d) => ({
      id: `dungeon:${d.id}`,
      src: `assets/map/${d.id}.webp`,
      label: `${d.name}\n${levelRangeText(d.levelRange)}`,
      x: d.mapX,
      y: d.mapY,
      width: 24,
      tone: 'dungeon',
      ariaLabel: `Подземелье ${d.name}, ${levelRangeText(d.levelRange)}`,
    })),
  ];

  const handleArea = (id: string) => {
    if (!id) return;
    if (id.startsWith('loc:')) {
      onGoToLocation(id.slice('loc:'.length));
      return;
    }
    if (id.startsWith('dungeon:')) {
      onEnterDungeon(id.slice('dungeon:'.length));
    }
  };

  return (
    <div className="game-shell city-shell">
      <header className="top-bar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Город · {city.name}</span>
        </div>
        <div className="top-bar-right">
          <span className="gold-badge">🪙 {game.gold}</span>
          <button type="button" className="btn btn-ghost btn-small" onClick={onOpenInventory}>
            Инвентарь
          </button>
          <button type="button" className="btn btn-primary btn-small" onClick={onBackToMap}>
            К карте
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

      <main className="city-layout">
        <section className="city-scene-card">
          <div className="city-head">
            <div className="location-kicker">Город · {levelRangeText(city.levelRange)}</div>
            <h1 className="location-title">{city.name}</h1>
            <p className="location-desc">{city.description}</p>
            {warning && <div className="scene-warning">{warning}</div>}
          </div>
          <div className="city-scene-wrap">
            <InteractiveScene
              background={city.background}
              backgrounds={city.backgrounds}
              sprites={sprites}
              onAreaClick={handleArea}
              aspectRatio="1 / 1"
              className="city-scene"
            />
          </div>
          <p className="hint-text small">
            Нажмите на изображение локации или подземелья, чтобы перейти. Для недоступных мест кнопки продублированы
            в списке справа.
          </p>
        </section>

        <aside className="side-panel city-panel">
          <div className="section-title small">Локации города</div>
          {cityLoc.map((loc) => {
            const here = loc.id === game.locationId;
            const adjacent = isNeighbor(game.locationId, loc.id);
            return (
              <div key={loc.id} className="city-item">
                <div className="city-item-info">
                  <div className="city-item-name">{loc.name}</div>
                  <div className="city-item-sub">
                    {levelRangeText(loc.levelRange)} · {loc.nodeKind === 'inner' ? 'внутренняя локация' : 'городская локация'}
                  </div>
                </div>
                {here ? (
                  <span className="tag tag-muted">Вы здесь</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    disabled={!adjacent || Boolean(game.travel)}
                    title={adjacent ? undefined : 'Нет прямой дороги из текущей локации'}
                    onClick={() => onGoToLocation(loc.id)}
                  >
                    Отправиться
                  </button>
                )}
              </div>
            );
          })}

          <div className="section-title small mt">Подземелья региона</div>
          {dungeons.map((d) => {
            const entrance = LOCATION_BY_ID[d.locationId];
            const canEnter = game.locationId === d.locationId;
            return (
              <div key={d.id} className="city-item city-dungeon-item">
                <div className="city-item-info">
                  <div className="city-item-name">
                    {d.name} <span className="enemy-level">{levelRangeText(d.levelRange)}</span>
                  </div>
                  <div className="city-item-sub">Вход: «{entrance?.name ?? d.locationId}»</div>
                </div>
                <button
                  type="button"
                  className="btn btn-danger btn-small"
                  disabled={!canEnter || Boolean(game.travel) || game.character.hp <= 0}
                  title={canEnter ? undefined : `Вход в «${entrance?.name ?? d.locationId}»`}
                  onClick={() => onEnterDungeon(d.id)}
                >
                  Спуститься
                </button>
              </div>
            );
          })}
          <p className="hint-text small">
            В подземелье можно спуститься, только находясь во входной локации. Вне боя здоровье восстанавливается само,
            в том числе внутри подземелья.
          </p>

          <button type="button" className="btn btn-primary btn-wide" onClick={onBackToMap}>
            Открыть карту пустоши
          </button>
        </aside>
      </main>
    </div>
  );
}
