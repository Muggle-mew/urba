// #21: экран нового подземелья (v4). 3 этажа × 4 комнаты, враги с фиксированным уровнем,
// босс в последней комнате; после победы над боссом комната отмечается и поход завершается вручную.
import { useState } from 'react';
import {
  BALANCE,
  WORLD21_ENEMY_BY_ID,
  WORLD21_LOCATION_BY_ID,
  type DungeonRoomKind,
  type GameState,
} from '@urba/shared';
import {
  createRng,
  recalcDerived,
  worldAdvanceRoom,
  worldCurrentDungeon,
  worldCurrentRoom,
  worldGenerateDungeon,
  worldIsRoomResolved,
  worldResolveChest,
  worldResolveHazard,
  worldResolveRest,
  worldRoomKey,
} from '@urba/engine';
import { InteractiveScene } from '../../components/InteractiveScene';
import { playSound } from '../sound';
import { dungeonEmoji, goldText } from './worldDisplay';

interface Props {
  game: GameState;
  banner: string | null;
  error: string | null;
  onChange: (state: GameState) => Promise<boolean>;
  onStartBattle: () => void;
  onExit: () => void;
  onCompleted: (bossName: string) => void;
  onDismissBanner: () => void;
  onClearError: () => void;
}

const ROOM_TITLES: Record<DungeonRoomKind, string> = {
  combat: 'Логово обитателей',
  chest: 'Забытый контейнер',
  hazard: 'Опасный участок',
  rest: 'Безопасный привал',
  boss: 'Логово босса',
};

const DUNGEON_SCENE_BACKGROUND =
  'radial-gradient(circle at 50% 15%, rgba(160, 110, 220, 0.22), transparent 50%), radial-gradient(circle at 15% 85%, rgba(40, 30, 60, 0.7), transparent 60%), linear-gradient(170deg, #17111f 0%, #0a0810 60%, #120d18 100%)';

export function WorldDungeon({
  game,
  banner,
  error,
  onChange,
  onStartBattle,
  onExit,
  onCompleted,
  onDismissBanner,
  onClearError,
}: Props) {
  const [flash, setFlash] = useState<string | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);
  const [busy, setBusy] = useState(false);
  const dungeon = game.dungeon;
  if (!dungeon || dungeon.rules !== 'v4') return null;
  const def = worldCurrentDungeon(game);
  if (!def) return null;
  const room = worldCurrentRoom(game);
  // Карта этажа: комнаты тем же генератором, что и движок (детерминированно по seed).
  const floorRooms = worldGenerateDungeon(def.id, dungeon.seed).floors[dungeon.floor] ?? [];
  const derived = recalcDerived(game.character, game.equipment);
  const hpPercent = Math.max(0, Math.min(100, (game.character.hp / derived.maxHp) * 100));
  const spiritPercent = Math.max(0, Math.min(100, (game.character.spirit / derived.maxSpirit) * 100));
  const resolved = room ? worldIsRoomResolved(game, dungeon.floor, dungeon.roomIndex) : false;
  const sound = game.settings.sound;
  const boss = WORLD21_ENEMY_BY_ID[def.bossId];
  const bossName = boss?.name ?? 'Босс';
  const roomEnemy = room?.enemyId ? WORLD21_ENEMY_BY_ID[room.enemyId] : undefined;
  const isLastRoom = dungeon.floor === def.floors - 1 && dungeon.roomIndex === def.roomsPerFloor - 1;
  const backName = WORLD21_LOCATION_BY_ID[game.locationId]?.name ?? 'локацию';

  const randomSeed = (): number => (Date.now() ^ Math.floor(Math.random() * 1_000_000_000)) >>> 0;

  const showFlash = (text: string) => {
    setFlash(text);
    window.setTimeout(() => setFlash((m) => (m === text ? null : m)), 4000);
  };

  const handleChest = async () => {
    const res = worldResolveChest(game, createRng(randomSeed()));
    if (!res.ok) {
      showFlash(res.error ?? 'Не удалось открыть контейнер');
      return;
    }
    const saved = await onChange(res.state);
    if (!saved) return;
    playSound('buy', sound);
    showFlash(
      `В контейнере ${goldText(res.gold ?? 0)}${res.itemName ? ` и предмет «${res.itemName}»` : ''}${
        res.itemPending ? ' — предмет ждёт места в сумке (отложенная награда)' : ''
      }.`,
    );
  };

  const handleHazard = async () => {
    const res = worldResolveHazard(game, createRng(randomSeed()));
    if (!res.ok) {
      showFlash(res.error ?? 'Не удалось пройти участок');
      return;
    }
    const saved = await onChange(res.state);
    if (!saved) return;
    playSound(res.dodged ? 'travel' : 'hit', sound);
    showFlash(
      res.dodged
        ? 'Вы ловко увернулись от ловушки и прошли невредимым.'
        : `Ловушка сработала! Потеряно ${res.damage ?? 0} здоровья.`,
    );
  };

  const handleRest = async () => {
    const res = worldResolveRest(game);
    if (!res.ok) {
      showFlash(res.error ?? 'Не удалось отдохнуть');
      return;
    }
    const saved = await onChange(res.state);
    if (!saved) return;
    playSound('heal', sound);
    showFlash(
      (res.healedHp ?? 0) === 0 && (res.healedSpirit ?? 0) === 0
        ? 'Вы и так полны сил.'
        : `Отдых восстановил ${res.healedHp ?? 0} здоровья и ${res.healedSpirit ?? 0} ед. заряда.`,
    );
  };

  const handleAdvance = async () => {
    if (busy) return;
    const adv = worldAdvanceRoom(game);
    if (!adv.ok) {
      showFlash(adv.error ?? 'Нельзя идти дальше');
      return;
    }
    setBusy(true);
    const saved = await onChange(adv.state);
    setBusy(false);
    if (!saved) return;
    if (adv.completed) {
      onCompleted(bossName);
    } else {
      showFlash('Вы двинулись дальше.');
      playSound('click', sound);
    }
  };

  const handleLeave = () => {
    setConfirmExit(false);
    onExit();
  };

  const descriptionFor = (kind: DungeonRoomKind): string => {
    switch (kind) {
      case 'combat':
        return roomEnemy
          ? `${room?.enemyLevel ? `Уровень ${room.enemyLevel}. ` : ''}Во тьме слышится шорох и лязг: ${roomEnemy.name}.`
          : 'Во тьме слышится шорох и лязг. Кто-то не рад гостям.';
      case 'chest':
        return 'В углу стоит окованный контейнер, покрытый пылью веков.';
      case 'hazard':
        return 'Пол осыпается, из щелей тянет гарью — здесь легко угодить в ловушку.';
      case 'rest':
        return 'Старая жаровня ещё хранит тепло. Можно отдохнуть и перезарядиться.';
      case 'boss':
        return `Огромная зала. В центре — ${bossName}. На половине здоровья он усиливает урон и броню.`;
      default:
        return '';
    }
  };

  return (
    <div className="game-shell dungeon-shell">
      <header className="top-bar">
        <div className="logo">
          <span className="logo-mark">✦</span> URBA <span className="logo-sub">Подземелье · {def.name}</span>
        </div>
        <div className="top-bar-right">
          <span className="gold-badge">🪙 {game.gold}</span>
          <span className="dungeon-floor-badge">
            Этаж {dungeon.floor + 1} / {def.floors}
          </span>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmExit(true)}>
            Покинуть подземелье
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
        <div className="banner banner-dungeon" role="status">
          <span>{flash}</span>
          <button type="button" className="banner-close" aria-label="Закрыть уведомление" onClick={() => setFlash(null)}>
            ×
          </button>
        </div>
      )}

      <main className="dungeon-layout">
        <section className="dungeon-map">
          <h2 className="section-title">Карта этажа · {def.name}</h2>
          <div className="dungeon-rooms">
            {floorRooms.map((roomDef, index) => {
              const isCurrent = index === dungeon.roomIndex;
              const isDone = dungeon.resolved.includes(worldRoomKey(dungeon.floor, index));
              return (
                <div key={index} className={`dungeon-room ${isCurrent ? 'current' : ''} ${isDone ? 'done' : ''}`}>
                  <div className="dungeon-room-icon">{dungeonEmoji(roomDef.kind)}</div>
                  <div className="dungeon-room-label">Комната {index + 1}</div>
                  {isDone && <div className="dungeon-room-check">✓</div>}
                </div>
              );
            })}
          </div>
          <div className="dungeon-legend">
            <span>⚔ бой</span>
            <span>🧰 контейнер</span>
            <span>⚠ ловушка</span>
            <span>🔥 привал</span>
            <span>👑 босс</span>
          </div>
          <p className="hint-text small">
            Рекомендуемые уровни: {def.levelRange[0]}–{def.levelRange[1]}. В обычных комнатах уровень противника
            фиксируется при входе в поход; босс — {bossName} · {boss?.level ?? '?'} ур.
          </p>
        </section>

        {room && (
          <section className="dungeon-room-card">
            <div className="dungeon-room-head">
              <div className="dungeon-room-big-icon">{dungeonEmoji(room.kind)}</div>
              <div>
                <div className="location-kicker">
                  Комната {dungeon.roomIndex + 1} из {def.roomsPerFloor}
                </div>
                <h1 className="dungeon-room-title">{room.kind === 'boss' ? `Логово: ${bossName}` : ROOM_TITLES[room.kind]}</h1>
                <p className="dungeon-room-desc">{descriptionFor(room.kind)}</p>
              </div>
            </div>

            <div className="dungeon-scene-wrap">
              <InteractiveScene
                background={DUNGEON_SCENE_BACKGROUND}
                backgrounds={def.backgrounds}
                sprites={[]}
                onAreaClick={() => undefined}
                aspectRatio="16 / 8"
                className="dungeon-scene"
              />
            </div>

            {room.kind === 'boss' && !resolved && (
              <p className="hint-text">
                {bossName} — главный противник подземелья. На половине здоровья он впадает в ярость: урон и броня
                растут. Победа над ним откроет выход; затем завершите поход.
              </p>
            )}

            <div className="dungeon-actions">
              {room.kind === 'combat' && !resolved && (
                <button type="button" className="btn btn-danger" onClick={onStartBattle}>
                  Сразиться{roomEnemy ? `: ${roomEnemy.name}` : ''}
                </button>
              )}
              {room.kind === 'boss' && !resolved && (
                <button type="button" className="btn btn-danger" onClick={onStartBattle}>
                  Сразиться с {bossName}
                </button>
              )}
              {room.kind === 'chest' && !resolved && (
                <button type="button" className="btn btn-primary" onClick={() => void handleChest()}>
                  Открыть контейнер
                </button>
              )}
              {room.kind === 'hazard' && !resolved && (
                <button type="button" className="btn btn-primary" onClick={() => void handleHazard()}>
                  Пройти осторожно
                </button>
              )}
              {room.kind === 'rest' && !resolved && (
                <button type="button" className="btn btn-primary" onClick={() => void handleRest()}>
                  Передохнуть
                </button>
              )}
              {resolved && (
                <>
                  <span className="tag tag-muted">Комната пройдена</span>
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleAdvance()}>
                    {isLastRoom ? 'Завершить поход' : 'Идти дальше'}
                  </button>
                </>
              )}
            </div>
          </section>
        )}

        <aside className="side-panel dungeon-side">
          <div className="stat-line">
            <span>Здоровье</span>
            <span className="stat-value">{game.character.hp} / {derived.maxHp}</span>
          </div>
          <div className="bar bar-hp">
            <div className="bar-fill" style={{ width: `${hpPercent}%` }} />
          </div>
          <div className="stat-line">
            <span>Заряд</span>
            <span className="stat-value">{game.character.spirit} / {derived.maxSpirit}</span>
          </div>
          <div className="bar bar-spirit">
            <div className="bar-fill" style={{ width: `${spiritPercent}%` }} />
          </div>
          <p className="hint-text small">
            Вне боя здоровье восстанавливается само: +{BALANCE.recovery.hpPerTick} HP раз в{' '}
            {Math.round(BALANCE.recovery.intervalMs / 1000)} с, в том числе в подземелье. Отдых у жаровни и припасы
            помогут быстрее; после поражения герой остаётся здесь и может повторить бой. Награды выдаются после победы;
            при полной сумке предмет ждёт в отложенных наградах.
          </p>
          <div className="hint-text small">
            Этаж {dungeon.floor + 1} из {def.floors}. При выходе прогресс похода теряется, добыча остаётся.
          </div>
        </aside>
      </main>

      {confirmExit && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h2>Покинуть подземелье?</h2>
            <p>Вы вернётесь в «{backName}». Прогресс внутри подземелья будет потерян, награды останутся с вами.</p>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmExit(false)}>
                Остаться
              </button>
              <button type="button" className="btn btn-danger" onClick={handleLeave}>
                Да, выйти
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
