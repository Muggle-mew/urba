import { useState } from 'react';
import { DUNGEON_BY_ID, LOCATION_BY_ID } from '@urba/shared';
import type { DungeonRoomKind, GameState } from '@urba/shared';
import {
  advanceRoom,
  currentRoom,
  generateDungeon,
  isRoomResolved,
  recalcDerived,
  resolveChest,
  resolveHazard,
  resolveRest,
  roomKey,
} from '@urba/engine';
import { createRng } from '@urba/engine';
import { InteractiveScene } from '../components/InteractiveScene';
import type { SceneSprite } from '../components/InteractiveScene';
import { playSound } from './sound';

interface Props {
  game: GameState;
  banner: string | null;
  error: string | null;
  onDismissBanner: () => void;
  onClearError: () => void;
  onChange: (state: GameState) => void;
  onStartBattle: (enemyId: string) => void;
  onExit: () => void;
  onCompleted: () => void;
}

const ROOM_ICONS: Record<DungeonRoomKind, string> = {
  combat: '⚔',
  chest: '🧰',
  hazard: '⚠',
  rest: '🔥',
  boss: '👑',
};

const ROOM_TITLES: Record<DungeonRoomKind, string> = {
  combat: 'Логово обитателей',
  chest: 'Забытый контейнер',
  hazard: 'Опасный участок',
  rest: 'Безопасный привал',
  boss: 'Логово Псионика-Владыки',
};

const ROOM_DESCRIPTIONS: Record<DungeonRoomKind, string> = {
  combat: 'Во тьме слышится шорох и лязг. Кто-то не рад гостям.',
  chest: 'В углу стоит окованный контейнер, покрытый пылью веков.',
  hazard: 'Пол осыпается, из щелей тянет гарью — здесь легко угодить в ловушку.',
  rest: 'Старая жаровня ещё хранит тепло. Можно отдохнуть и перезарядиться.',
  boss: 'Огромная зала. В центре, скрестив руки, стоит Псионик-Владыка.',
};

const DUNGEON_SCENE_BACKGROUND =
  'radial-gradient(circle at 50% 15%, rgba(160, 110, 220, 0.22), transparent 50%), radial-gradient(circle at 15% 85%, rgba(40, 30, 60, 0.7), transparent 60%), linear-gradient(170deg, #17111f 0%, #0a0810 60%, #120d18 100%)';

export function DungeonScreen({
  game,
  banner,
  error,
  onDismissBanner,
  onClearError,
  onChange,
  onStartBattle,
  onExit,
  onCompleted,
}: Props) {
  const [flash, setFlash] = useState<string | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);

  const dungeon = game.dungeon;
  if (!dungeon) return null;
  const def = DUNGEON_BY_ID[dungeon.dungeonId];
  if (!def) return null;

  const floors = generateDungeon(dungeon.dungeonId, dungeon.seed).floors;
  const rooms = floors[dungeon.floor] ?? [];
  const room = currentRoom(game);
  const derived = recalcDerived(game.character, game.equipment);
  const hpPercent = Math.max(0, Math.min(100, (game.character.hp / derived.maxHp) * 100));
  const spiritPercent = Math.max(0, Math.min(100, (game.character.spirit / derived.maxSpirit) * 100));
  const resolved = room ? isRoomResolved(game, dungeon.floor, dungeon.roomIndex) : false;
  const sound = game.settings.sound;

  const randomSeed = (): number => (Date.now() ^ Math.floor(Math.random() * 1_000_000_000)) >>> 0;

  const handleChest = () => {
    const res = resolveChest(game, createRng(randomSeed()));
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось открыть контейнер');
      return;
    }
    onChange(res.state);
    playSound('buy', sound);
    setFlash(`В контейнере ${res.gold} крышек${res.itemName ? ` и предмет «${res.itemName}»` : ''}.`);
  };

  const handleHazard = () => {
    const res = resolveHazard(game, createRng(randomSeed()));
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось пройти участок');
      return;
    }
    onChange(res.state);
    playSound(res.dodged ? 'travel' : 'hit', sound);
    setFlash(
      res.dodged
        ? 'Вы ловко увернулись от ловушки и прошли невредимым.'
        : `Ловушка сработала! Потеряно ${res.damage} здоровья.`,
    );
  };

  const handleRest = () => {
    const res = resolveRest(game);
    if (!res.ok) {
      setFlash(res.error ?? 'Не удалось отдохнуть');
      return;
    }
    onChange(res.state);
    playSound('heal', sound);
    setFlash(
      res.healedHp === 0 && res.healedSpirit === 0
        ? 'Вы и так полны сил.'
        : `Отдых восстановил ${res.healedHp ?? 0} здоровья и ${res.healedSpirit ?? 0} ед. заряда.`,
    );
  };

  const handleAdvance = () => {
    const adv = advanceRoom(game);
    if (!adv.ok) {
      setFlash(adv.error ?? 'Нельзя идти дальше');
      return;
    }
    onChange(adv.state);
    if (adv.completed) {
      setFlash(null);
      onCompleted();
    } else {
      setFlash('Вы двинулись дальше.');
      playSound('click', sound);
    }
  };

  const handlePrimaryAction = () => {
    if (!room) return;
    if (resolved) {
      handleAdvance();
      return;
    }
    switch (room.kind) {
      case 'combat':
        onStartBattle(room.enemyId ?? def.enemyPool[0]);
        break;
      case 'boss':
        onStartBattle(def.bossId);
        break;
      case 'chest':
        handleChest();
        break;
      case 'hazard':
        handleHazard();
        break;
      case 'rest':
        handleRest();
        break;
    }
  };

  const handleLeave = () => {
    setConfirmExit(false);
    onExit();
  };

  const isLastRoom = dungeon.floor === def.floors - 1 && dungeon.roomIndex === def.roomsPerFloor - 1;
  const backName = LOCATION_BY_ID[game.locationId]?.name ?? 'локацию';

  const roomSprites: SceneSprite[] = rooms.map((r, index) => ({
    id: `room:${index}`,
    label: `Комната ${index + 1}\n${ROOM_TITLES[r.kind]}`,
    x: rooms.length === 1 ? 50 : 15 + (index * 70) / (rooms.length - 1),
    y: 26,
    width: 20,
    tone: 'wild',
    active: index === dungeon.roomIndex,
    ariaLabel: `Комната ${index + 1}: ${ROOM_TITLES[r.kind]}`,
  }));
  const actionLabel = !room
    ? ''
    : resolved
      ? isLastRoom
        ? 'Завершить поход'
        : 'Идти дальше'
      : room.kind === 'combat' || room.kind === 'boss'
        ? 'Сразиться'
        : room.kind === 'chest'
          ? 'Открыть контейнер'
          : room.kind === 'hazard'
            ? 'Пройти осторожно'
            : 'Передохнуть';
  const sceneSprites: SceneSprite[] = [
    ...roomSprites,
    ...(room
      ? [{ id: 'action', label: `${ROOM_ICONS[room.kind]}\n${actionLabel}`, x: 50, y: 72, width: 34, tone: 'action' as const, ariaLabel: actionLabel }]
      : []),
  ];

  const handleArea = (id: string) => {
    if (id === 'action') handlePrimaryAction();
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
            {rooms.map((r, index) => {
              const isCurrent = index === dungeon.roomIndex;
              const isDone = dungeon.resolved.includes(roomKey(dungeon.floor, index));
              return (
                <div
                  key={index}
                  className={`dungeon-room ${isCurrent ? 'current' : ''} ${isDone ? 'done' : ''}`}
                  title={ROOM_TITLES[r.kind]}
                >
                  <div className="dungeon-room-icon">{ROOM_ICONS[r.kind]}</div>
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
        </section>

        {room && (
          <section className="dungeon-room-card">
            <div className="dungeon-room-head">
              <div className="dungeon-room-big-icon">{ROOM_ICONS[room.kind]}</div>
              <div>
                <div className="location-kicker">Комната {dungeon.roomIndex + 1} из {def.roomsPerFloor}</div>
                <h1 className="dungeon-room-title">{ROOM_TITLES[room.kind]}</h1>
                <p className="dungeon-room-desc">{ROOM_DESCRIPTIONS[room.kind]}</p>
              </div>
            </div>

            <div className="dungeon-scene-wrap">
              <InteractiveScene
                background={DUNGEON_SCENE_BACKGROUND}
                backgrounds={def.backgrounds}
                sprites={sceneSprites}
                onAreaClick={handleArea}
                aspectRatio="16 / 10"
                className="dungeon-scene"
              />
            </div>

            {room.kind === 'boss' && !resolved && (
              <p className="hint-text">
                Псионик-Владыка — главный противник подземелья. На половине здоровья он впадает в ярость: урон и броня
                растут. Победа завершит поход.
              </p>
            )}

            <div className="dungeon-actions">
              {room.kind === 'combat' && !resolved && (
                <button type="button" className="btn btn-danger" onClick={() => onStartBattle(room.enemyId ?? def.enemyPool[0])}>
                  Сразиться
                </button>
              )}
              {room.kind === 'boss' && !resolved && (
                <button type="button" className="btn btn-danger" onClick={() => onStartBattle(def.bossId)}>
                  Сразиться с Псиоником-Владыкой
                </button>
              )}
              {room.kind === 'chest' && !resolved && (
                <button type="button" className="btn btn-primary" onClick={handleChest}>
                  Открыть контейнер
                </button>
              )}
              {room.kind === 'hazard' && !resolved && (
                <button type="button" className="btn btn-primary" onClick={handleHazard}>
                  Пройти осторожно
                </button>
              )}
              {room.kind === 'rest' && !resolved && (
                <button type="button" className="btn btn-primary" onClick={handleRest}>
                  Передохнуть
                </button>
              )}
              {resolved && (
                <>
                  <span className="tag tag-muted">Комната пройдена</span>
                  <button type="button" className="btn btn-primary" onClick={handleAdvance}>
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
            Вне боя здоровье восстанавливается само, в том числе в подземелье. Отдыхайте в комнатах с жаровней и не
            забывайте о припасах.
          </p>
          <div className="hint-text small">
            Этаж {dungeon.floor + 1} из {def.floors}. Подземелье рассчитано на уровни {def.levelRange[0]}–{def.levelRange[1]}.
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
