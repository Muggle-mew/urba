import { useMemo } from 'react';
import { CITY_BY_ID, CITIES, LOCATION_BY_ID, WORLD_MAP_LOCATIONS, levelRangeText } from '@urba/shared';
import type { GameState, LocationDef } from '@urba/shared';
import { isNeighbor, levelWarning } from '@urba/engine';
import { InteractiveScene } from '../components/InteractiveScene';
import type { SceneSprite } from '../components/InteractiveScene';

interface Props {
  game: GameState;
  selectedId: string;
  banner: string | null;
  error: string | null;
  onSelect: (id: string) => void;
  onTravel: (toId: string) => void;
  onOpenCity: (cityId: string) => void;
  onBack: () => void;
  onOpenInventory: () => void;
  onOpenLore: () => void;
  onDismissBanner: () => void;
  onClearError: () => void;
}

const MAP_BACKGROUND =
  'radial-gradient(circle at 50% 18%, rgba(214, 150, 70, 0.22), transparent 42%), radial-gradient(circle at 12% 84%, rgba(80, 120, 150, 0.25), transparent 45%), radial-gradient(circle at 88% 84%, rgba(220, 110, 55, 0.25), transparent 45%), linear-gradient(165deg, #14110d 0%, #0b0a09 55%, #141110 100%)';

const MAP_BACKGROUNDS = {
  landscape: 'assets/bg/world_map_landscape.webp',
  portrait: 'assets/bg/world_map_portrait.webp',
};

/** Соединительные линии между городами (равносторонний треугольник) рисуются SVG под спрайтами. */
function MapLines() {
  const [a, b, c] = CITIES;
  return (
    <svg className="map-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <line x1={a.mapX} y1={a.mapY} x2={b.mapX} y2={b.mapY} stroke="rgba(240, 210, 150, 0.35)" strokeWidth="0.5" strokeDasharray="1.6 1.4" />
      <line x1={a.mapX} y1={a.mapY} x2={c.mapX} y2={c.mapY} stroke="rgba(240, 210, 150, 0.35)" strokeWidth="0.5" strokeDasharray="1.6 1.4" />
      <line x1={b.mapX} y1={b.mapY} x2={c.mapX} y2={c.mapY} stroke="rgba(240, 210, 150, 0.35)" strokeWidth="0.5" strokeDasharray="1.6 1.4" />
      <circle cx={a.mapX} cy={a.mapY} r="0.7" fill="rgba(240, 210, 150, 0.5)" />
      <circle cx={b.mapX} cy={b.mapY} r="0.7" fill="rgba(240, 210, 150, 0.5)" />
      <circle cx={c.mapX} cy={c.mapY} r="0.7" fill="rgba(240, 210, 150, 0.5)" />
    </svg>
  );
}

export function WorldMapScreen({
  game,
  selectedId,
  banner,
  error,
  onSelect,
  onTravel,
  onOpenCity,
  onBack,
  onOpenInventory,
  onOpenLore,
  onDismissBanner,
  onClearError,
}: Props) {
  const current = LOCATION_BY_ID[game.locationId];
  const selected: LocationDef | undefined = LOCATION_BY_ID[selectedId];
  const wild = useMemo(() => WORLD_MAP_LOCATIONS.filter((l) => l.nodeKind === 'wild'), []);

  const sprites: SceneSprite[] = [
    ...CITIES.map<SceneSprite>((city) => ({
      id: `city:${city.id}`,
      src: `assets/map/${city.id}.webp`,
      label: city.name,
      x: city.mapX,
      y: city.mapY,
      width: 14,
      tone: 'city',
      active: current?.cityId === city.id && current?.nodeKind === 'city',
      ariaLabel: `Город ${city.name}, ${levelRangeText(city.levelRange)}`,
    })),
    ...wild.map<SceneSprite>((loc) => ({
      id: loc.id,
      src: `assets/map/${loc.id}.webp`,
      label: loc.name,
      x: loc.mapX,
      y: loc.mapY,
      width: 12,
      tone: 'wild',
      active: game.locationId === loc.id,
      ariaLabel: `${loc.name}, ${levelRangeText(loc.levelRange)}`,
    })),
  ];

  const handleArea = (id: string) => {
    if (!id) return;
    if (id.startsWith('city:')) {
      onOpenCity(id.slice('city:'.length));
      return;
    }
    onSelect(id);
  };

  const adjacent = selected ? isNeighbor(game.locationId, selected.id) : false;
  const isHere = selected ? selected.id === game.locationId : false;
  const selectedCity = selected?.cityId ? CITY_BY_ID[selected.cityId] : undefined;
  const warning = selected ? levelWarning(game.character.level, selected.levelRange, selected.name) : null;

  return (
    <div className="game-shell map-shell">
      <header className="top-bar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Карта пустоши</span>
        </div>
        <div className="top-bar-right">
          <span className="gold-badge">🪙 {game.gold}</span>
          <button type="button" className="btn btn-ghost btn-small map-lore-btn" onClick={onOpenLore}>
            Лор
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={onOpenInventory}>
            Инвентарь
          </button>
          <button type="button" className="btn btn-primary btn-small" onClick={onBack}>
            К локации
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

      <main className="map-layout">
        <section className="map-scene-card">
          <div className="map-scene-head">
            <h1 className="section-title">Пустошь: три города и девять трактов</h1>
            <p className="hint-text small">
              Нажмите на город, чтобы открыть его экран, или на тракт — чтобы увидеть описание. Отсюда можно отправиться
              в соседнюю локацию.
            </p>
          </div>
          <div className="map-scene-wrap">
            <InteractiveScene
              background={MAP_BACKGROUND}
              backgrounds={MAP_BACKGROUNDS}
              sprites={sprites}
              onAreaClick={handleArea}
              aspectRatio="1 / 1"
              className="world-map-scene"
            >
              <MapLines />
            </InteractiveScene>
          </div>
        </section>

        <aside className="side-panel map-panel">
          {selected ? (
            <>
              <div className="location-kicker">{selectedCity ? `Город: ${selectedCity.name}` : 'Тракт пустоши'}</div>
              <h2 className="map-selected-name">{selected.name}</h2>
              <div className="tag tag-muted">
                Уровни {selected.levelRange[0]}–{selected.levelRange[1]}
              </div>
              <p className="hint-text">{selected.description}</p>
              {selected.npcs.length > 0 && <p className="hint-text small">Здесь можно встретить NPC: {selected.npcs.length}.</p>}
              {warning && <div className="scene-warning">{warning}</div>}
              {isHere ? (
                <button type="button" className="btn btn-primary btn-wide" onClick={onBack}>
                  Вы здесь — вернуться в локацию
                </button>
              ) : adjacent ? (
                <button type="button" className="btn btn-primary btn-wide travel-btn" disabled={Boolean(game.travel)} onClick={() => onTravel(selected.id)}>
                  Отправиться в «{selected.name}»
                </button>
              ) : (
                <p className="hint-text small">Прямой дороги отсюда нет — двигайтесь по соседним трактам.</p>
              )}
            </>
          ) : (
            <>
              <h2 className="map-selected-name">Выберите точку на карте</h2>
              <p className="hint-text">Текущая локация: «{current?.name ?? game.locationId}».</p>
            </>
          )}

          <div className="map-legend">
            <div className="section-title small">Обозначения</div>
            <div className="map-legend-row"><span className="map-dot map-dot-city" /> Города: Острог (1–8), Соль (8–15), Кузня (8–15)</div>
            <div className="map-legend-row"><span className="map-dot map-dot-wild" /> Тракты между городами: 9 локаций</div>
          </div>

          <div className="map-roads">
            <div className="section-title small">Дороги из текущей локации</div>
            {current?.neighbors.map((n) => {
              const target = LOCATION_BY_ID[n.id];
              if (!target) return null;
              return (
                <button
                  key={n.id}
                  type="button"
                  className="btn btn-ghost btn-small map-road-btn"
                  disabled={Boolean(game.travel)}
                  onClick={() => onSelect(n.id)}
                >
                  {target.name} · {levelRangeText(target.levelRange)} · {n.seconds} с
                </button>
              );
            })}
          </div>
        </aside>
      </main>
    </div>
  );
}
