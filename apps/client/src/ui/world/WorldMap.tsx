// #21: карта трёх регионов. Текущая карта доступна для переходов, чужие — только просмотр.
import { useMemo } from 'react';
import {
  WORLD21_CITY_BY_ID,
  WORLD21_LOCATIONS,
  WORLD21_LOCATION_BY_ID,
  WORLD21_REGIONS,
  WORLD21_REGION_BY_ID,
  levelRangeText,
  type GameState,
  type WorldRegionId,
} from '@urba/shared';
import { travelRequirementError, worldTravelError } from '@urba/engine';
import { boundaryRequirementHint, NODE_EMOJI } from './worldDisplay';

interface Props {
  game: GameState;
  region: WorldRegionId;
  selectedId: string;
  banner: string | null;
  error: string | null;
  onSelect: (id: string) => void;
  onRegion: (region: WorldRegionId) => void;
  onTravel: (toId: string) => void;
  onGoToHero: () => void;
  onBack: () => void;
  onOpenInventory: () => void;
  onOpenLore: () => void;
  onDismissBanner: () => void;
  onClearError: () => void;
}

const MAP_BACKGROUND =
  'radial-gradient(circle at 55% 20%, rgba(214, 150, 70, 0.2), transparent 45%), radial-gradient(circle at 10% 85%, rgba(80, 120, 150, 0.25), transparent 45%), radial-gradient(circle at 90% 80%, rgba(220, 110, 55, 0.22), transparent 45%), linear-gradient(165deg, #14110d 0%, #0b0a09 55%, #141110 100%)';

export function WorldMap({
  game,
  region,
  selectedId,
  banner,
  error,
  onSelect,
  onRegion,
  onTravel,
  onGoToHero,
  onBack,
  onOpenInventory,
  onOpenLore,
  onDismissBanner,
  onClearError,
}: Props) {
  const current = WORLD21_LOCATION_BY_ID[game.locationId];
  const currentRegion = current?.region ?? 'ostrog';
  const regionDef = WORLD21_REGION_BY_ID[region];
  const selected = WORLD21_LOCATION_BY_ID[selectedId];
  const nodes = useMemo(() => WORLD21_LOCATIONS.filter((l) => l.region === region), [region]);
  const isCurrentRegion = region === currentRegion;
  const currentLoc = current;
  const selectedCity = selected?.cityId ? WORLD21_CITY_BY_ID[selected.cityId] : undefined;

  // Уникальные рёбра внутри региона: рисуем по одному разу.
  const edges: { from: string; to: string; locked: boolean }[] = [];
  for (const node of nodes) {
    for (const edge of node.neighbors) {
      const target = WORLD21_LOCATION_BY_ID[edge.id];
      if (!target || target.region !== region) continue;
      const key = [node.id, edge.id].sort().join('|');
      if (edges.some((e) => [e.from, e.to].sort().join('|') === key)) continue;
      edges.push({ from: node.id, to: edge.id, locked: Boolean(edge.requires) && travelRequirementError(game, edge.requires) !== null });
    }
  }
  const edgeTarget = (id: string) => WORLD21_LOCATION_BY_ID[id];
  // Пограничная дорога ведёт в соседний регион: выбранный узел может быть на чужой карте,
  // но если это прямой сосед героя, переход по нему доступен (с проверкой условий).
  const neighborEntry = selected && currentLoc
    ? currentLoc.neighbors.find((n) => n.id === selected.id)
    : undefined;
  const adjacent = Boolean(neighborEntry);
  const isHere = selected?.id === game.locationId;
  const travelError = selected && adjacent ? worldTravelError(game, selected.id) : null;
  const requirementHint = neighborEntry?.requires ? boundaryRequirementHint(game, neighborEntry.requires) : null;
  // Одна подсказка на панель: конкретная цепочка с NPC/действием вместо трёх повторов «нужен допуск».
  const travelHint = requirementHint ?? travelError;

  const roads = currentLoc?.neighbors ?? [];

  return (
    <div className="game-shell map-shell">
      <header className="top-bar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Карта трёх земель</span>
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

      <div className="region-tabs" role="tablist" aria-label="Карты регионов">
        {WORLD21_REGIONS.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            aria-selected={r.id === region}
            className={`btn btn-ghost region-tab${r.id === region ? ' active' : ''}`}
            onClick={() => onRegion(r.id)}
          >
            {r.name} · {r.levelRange[0]}–{r.levelRange[1]}
            {r.id === currentRegion ? ' · вы здесь' : ''}
          </button>
        ))}
        <button type="button" className="btn btn-primary btn-small region-to-hero" onClick={onGoToHero}>
          К герою
        </button>
      </div>

      <main className="map-layout">
        <section className="map-scene-card">
          <div className="map-scene-head">
            <h1 className="section-title">{regionDef?.title ?? 'Карта'} — пустоши и города</h1>
            <p className="hint-text small">
              {isCurrentRegion ? (
                <>
                  Это ваша карта: выбирайте соседний узел и смотрите условия дороги. Переходы между регионами — по
                  дорогам из текущей локации (они видны справа).
                </>
              ) : (
                <>Чужая карта открыта для осмотра. Перейти можно только по пограничной дороге из текущей локации; «К герою» вернёт на вашу землю.</>
              )}
            </p>
          </div>
          <div className="world-map-stage">
            <div className="world-map-canvas" style={{ background: MAP_BACKGROUND }}>
              <svg className="world-map-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                {edges.map((e) => {
                  const a = edgeTarget(e.from);
                  const b = edgeTarget(e.to);
                  if (!a || !b) return null;
                  return (
                    <line
                      key={`${e.from}-${e.to}`}
                      x1={a.mapX}
                      y1={a.mapY}
                      x2={b.mapX}
                      y2={b.mapY}
                      stroke={e.locked ? 'rgba(240, 120, 90, 0.4)' : 'rgba(240, 210, 150, 0.55)'}
                      strokeWidth="0.55"
                      strokeDasharray={e.locked ? '1.6 1.4' : undefined}
                    />
                  );
                })}
              </svg>
              {nodes.map((node) => {
                const isSel = selected?.id === node.id;
                const here = node.id === game.locationId;
                const city = node.cityId ? WORLD21_CITY_BY_ID[node.cityId] : undefined;
                return (
                  <button
                    key={node.id}
                    type="button"
                    data-node-id={node.id}
                    className={`world-node${isSel ? ' selected' : ''}${here ? ' here' : ''}${node.nodeKind === 'city' ? ' city' : ''}`}
                    style={{ left: `${node.mapX}%`, top: `${node.mapY}%` }}
                    onClick={() => onSelect(node.id)}
                    aria-label={`${node.name}${city ? `, город ${city.name}` : ''}, уровни ${node.levelRange[0]}–${node.levelRange[1]}${here ? ', вы здесь' : ''}`}
                  >
                    <span className="world-node-icon" aria-hidden="true">{node.nodeKind === 'city' ? (node.id === 'loc_shelter12' ? '🏠' : '🏰') : NODE_EMOJI[node.id] ?? '📍'}</span>
                    <span className="world-node-name">{node.name}</span>
                    <span className="world-node-levels">{node.levelRange[0]}–{node.levelRange[1]}</span>
                    {here && <span className="world-node-here">вы здесь</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <aside className="side-panel map-panel">
          {selected ? (
            <>
              <div className="location-kicker">
                {regionDef?.name} · {selectedCity ? `город ${selectedCity.name}` : selected.nodeKind === 'city' ? 'город' : 'пустошь'}
              </div>
              <h2 className="map-selected-name">{selected.name}</h2>
              <div className="tag tag-muted">Уровни {selected.levelRange[0]}–{selected.levelRange[1]}</div>
              <p className="hint-text">{selected.description}</p>
              {selected.npcs.length > 0 && (
                <p className="hint-text small">Здесь можно встретить NPC: {selected.npcs.length}.</p>
              )}
              {selected.dungeonIds?.length ? (
                <p className="hint-text small">Подземелья: {selected.dungeonIds.length}.</p>
              ) : null}
              {isHere ? (
                <button type="button" className="btn btn-primary btn-wide" onClick={onBack}>
                  Вы здесь — вернуться в локацию
                </button>
              ) : adjacent ? (
                <>
                  <div className="route-card">
                    <div className="route-title">Дорога из локации «{currentLoc?.name}»</div>
                    <div className="hint-text small">В пути: {neighborEntry?.seconds} с.</div>
                    {selected.region !== currentRegion && (
                      <div className="hint-text small">
                        Пограничная дорога в регион «{regionDef?.name}». После перехода откроется карта нового региона.
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-wide travel-btn"
                    disabled={Boolean(game.travel) || Boolean(travelError)}
                    title={travelHint ?? undefined}
                    onClick={() => onTravel(selected.id)}
                  >
                    Отправиться в «{selected.name}»
                  </button>
                  {travelHint && (
                    <div className="scene-warning" data-boundary-hint="map">
                      {travelHint}
                    </div>
                  )}
                </>
              ) : !isCurrentRegion ? (
                <>
                  <p className="hint-text small">Чужая карта — только просмотр. Переходы доступны с вашей карты и по пограничным дорогам.</p>
                  <button type="button" className="btn btn-primary btn-wide" onClick={onGoToHero}>
                    К герою
                  </button>
                </>
              ) : (
                <p className="hint-text small">
                  Прямой дороги из «{currentLoc?.name ?? game.locationId}» нет — двигайтесь по соседним узлам или
                  используйте дороги справа.
                </p>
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
            <div className="map-legend-row"><span className="map-dot map-dot-city" /> Города и хабы: 3</div>
            <div className="map-legend-row"><span className="map-dot map-dot-wild" /> Внешние узлы: 9</div>
            <div className="map-legend-row">Пунктир — закрытая условиями дорога</div>
          </div>

          <div className="map-roads">
            <div className="section-title small">Дороги из текущей локации</div>
            {roads.length === 0 && <p className="hint-text small">Дорог нет.</p>}
            {roads.map((n) => {
              const target = WORLD21_LOCATION_BY_ID[n.id];
              if (!target) return null;
              const requirement = n.requires ? travelRequirementError(game, n.requires) : null;
              return (
                <button
                  key={n.id}
                  type="button"
                  className="btn btn-ghost btn-small map-road-btn"
                  onClick={() => {
                    onRegion(target.region as WorldRegionId);
                    onSelect(target.id);
                  }}
                >
                  {target.name} · {levelRangeText(target.levelRange)} · {n.seconds} с
                  {n.requires ? ' · с условием' : ''}
                  {requirement ? ' 🔒' : ''}
                </button>
              );
            })}
          </div>
        </aside>
      </main>
    </div>
  );
}
