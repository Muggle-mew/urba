import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BALANCE,
  CITY_BY_ID,
  DUNGEON_BY_ID,
  ENEMY_BY_ID,
  LOCATION_BY_ID,
  NPC_BY_ID,
  STARTING_RESOURCES,
  getItemDef,
} from '@urba/shared';
import type { BattleRewards, BattleState, EnemyDef, GameState, InventoryItem, PlayerAction } from '@urba/shared';
import {
  addItemById,
  advanceRoom,
  applyDefeatWithXp,
  applyRecovery,
  applyXp,
  canDropRewardItem,
  consumeItem,
  createBattle,
  createRng,
  enterDungeon,
  exitDungeon,
  isNeighbor,
  levelWarning,
  locationDungeons,
  markRoomResolved,
  onEnemyKilled,
  onTalkToNpc,
  resolveTravel,
  resolveTurn,
  startTravel,
} from '@urba/engine';
import { createStageAGameRepository, hasLegacySave } from '../repositories';
import type { StageASaveInspection } from '../repositories';
import { BattleScreen } from './BattleScreen';
import { CityScreen } from './CityScreen';
import { CreateScreen } from './CreateScreen';
import { DungeonScreen } from './DungeonScreen';
import { InventoryScreen } from './InventoryScreen';
import { LocationScreen } from './LocationScreen';
import { LoreScreen } from './LoreScreen';
import { NpcDialogScreen } from './NpcDialogScreen';
import { SaveRecoveryScreen } from './SaveRecoveryScreen';
import { StartWarning } from './StartWarning';
import { WorldMapScreen } from './WorldMapScreen';
import { playSound } from './sound';

type Screen = 'create' | 'location' | 'battle' | 'inventory' | 'npc' | 'dungeon' | 'map' | 'city' | 'lore';
type BattleSource = 'location' | 'dungeon';
/** Фаза чтения профиля: до успешного чтения или явного сброса запись поверх героя запрещена. */
type LoadPhase = 'loading' | 'ready' | 'recovery';
/** Случаи, в которых профиль нельзя открыть, но и затирать его нельзя. */
type RecoveryState = Extract<
  StageASaveInspection,
  { status: 'corrupt' } | { status: 'read-error' } | { status: 'unavailable' }
>;

/**
 * #12: новый профиль под отдельным ключом. Старое сохранение (urba-save) не читается
 * и не изменяется — оно остаётся для отката на прежнюю версию.
 */
const repository = createStageAGameRepository();

let uidCounter = 0;
function nextUid(): string {
  uidCounter += 1;
  return `it_${Date.now()}_${uidCounter}`;
}

/** Догоняющее завершение перехода и восстановление HP после загрузки. */
function prepareLoadedState(loaded: GameState): GameState {
  const now = Date.now();
  const travelRes = resolveTravel(loaded, now);
  // Во время незавершённого боя естественное восстановление не начисляем.
  if (travelRes.state.battle && travelRes.state.battle.status === 'ongoing') return travelRes.state;
  // Завершённый бой в сохранении не должен «воскресать» при следующей записи состояния.
  const cleaned: GameState = travelRes.state.battle
    ? { ...travelRes.state, battle: null, battleSource: 'location' }
    : travelRes.state;
  return applyRecovery(cleaned, now);
}

export interface BattleSummary {
  status: BattleState['status'];
  rewards: BattleRewards;
  goldLost: number;
  leveledUp: number[];
  itemName?: string;
}

export default function App() {
  const [game, setGame] = useState<GameState | null>(null);
  const [loadPhase, setLoadPhase] = useState<LoadPhase>('loading');
  /** Причина, по которой показан экран восстановления (read-error/unavailable/corrupt). */
  const [recovery, setRecovery] = useState<RecoveryState | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const loadSeq = useRef(0);
  /** Очередь сохранений: параллельные коммиты (тикер, действия игрока) не обгоняют друг друга. */
  const commitChain = useRef<Promise<unknown>>(Promise.resolve());
  /** Последнее успешно записанное состояние: тикер не должен работать со stale-замыканием. */
  const gameRef = useRef<GameState | null>(null);
  /** Предупреждение о новом старте, если найден профиль прежней версии. */
  const [legacyNotice, setLegacyNotice] = useState<'none' | 'warning' | 'declined'>('none');
  const [screen, setScreen] = useState<Screen>('create');
  const [battle, setBattle] = useState<BattleState | null>(null);
  const [battleSource, setBattleSource] = useState<BattleSource>('location');
  const [banner, setBanner] = useState<string | null>(null);
  const [battleSummary, setBattleSummary] = useState<BattleSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeNpcId, setActiveNpcId] = useState<string | null>(null);
  const [mapSelected, setMapSelected] = useState<string>('');
  const [cityId, setCityId] = useState<string | null>(null);
  /** Куда вернуться с экрана «Лор»: на карту или на локацию (панель героя). */
  const [loreReturn, setLoreReturn] = useState<'location' | 'map'>('location');

  /**
   * Осмотр профиля. Важно различать «записи нет» (можно создавать героя) и
   * «прочитать не удалось / запись повреждена» (только экран восстановления,
   * без записи поверх исходника).
   */
  const loadProfile = useCallback(async () => {
    const seq = ++loadSeq.current;
    const legacy = hasLegacySave();
    let inspected: StageASaveInspection;
    try {
      inspected = await repository.inspect();
    } catch (e) {
      console.warn('Не удалось загрузить сохранение:', e);
      inspected = { status: 'read-error', error: e };
    }
    if (seq !== loadSeq.current) return;
    if (inspected.status === 'ready') {
      const prepared = prepareLoadedState(inspected.state);
      gameRef.current = prepared;
      setGame(prepared);
      setRecovery(null);
      setError(null);
      if (prepared.battle && prepared.battle.status === 'ongoing') {
        // Возвращаем игрока к следующему решению прерванного боем хода.
        setBattle(prepared.battle);
        setBattleSource(prepared.battleSource ?? 'location');
        setScreen('battle');
      } else {
        setBattle(null);
        setScreen(prepared.dungeon ? 'dungeon' : 'location');
      }
      setLoadPhase('ready');
      return;
    }
    gameRef.current = null;
    setGame(null);
    setBattle(null);
    if (inspected.status === 'empty') {
      setRecovery(null);
      setLoadPhase('ready');
      if (legacy) {
        // Старый герой не переносится: сначала спрашиваем, начинать ли новую версию.
        setLegacyNotice('warning');
      } else {
        setLegacyNotice('none');
        setScreen('create');
      }
      return;
    }
    // read-error / unavailable / corrupt: НЕ открываем создание и ничего не пишем.
    setRecovery(inspected);
    setLoadPhase('recovery');
  }, []);

  // Загрузка через GameRepository (асинхронный интерфейс — задел под RemoteGameRepository).
  useEffect(() => {
    void loadProfile();
    return () => {
      // Устаревший ответ после размонтирования/повторного чтения не применяем.
      loadSeq.current += 1;
    };
  }, [loadProfile]);

  /**
   * Транзакционный коммит: state/UI меняются только после успешной записи.
   * При отказе setItem герой остаётся прежним (ни членство, ни HP, ни крышки не меняются),
   * а ошибка показывается интерфейсу. Очередь сохраняет порядок параллельных коммитов
   * (тикер восстановления HP и действия игрока).
   */
  const commit = useCallback((next: GameState): Promise<boolean> => {
    const stamped = { ...next, savedAt: Date.now() };
    const run = commitChain.current.then(async (): Promise<boolean> => {
      try {
        await repository.save(stamped);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Не удалось сохранить игру.');
        return false;
      }
      gameRef.current = stamped;
      setGame(stamped);
      setError(null);
      return true;
    });
    commitChain.current = run.catch(() => undefined);
    return run;
  }, []);

  // Тикер: раз в секунду завершает переход, начисляет восстановление HP и сохраняет состояние.
  useEffect(() => {
    if (loadPhase !== 'ready' || screen === 'create' || screen === 'battle') return;
    const tick = () => {
      // Берём последнее записанное состояние: коммит мог завершиться после рендера эффекта.
      const current = gameRef.current;
      if (!current) return;
      const now = Date.now();
      let next = current;
      const travelRes = resolveTravel(next, now);
      if (travelRes.arrived) {
        next = travelRes.state;
        setBanner(`Вы прибыли в «${LOCATION_BY_ID[next.locationId]?.name ?? next.locationId}».`);
        playSound('travel', next.settings.sound);
      } else if (travelRes.state !== next) {
        next = travelRes.state;
      }
      const recovered = applyRecovery(next, now);
      if (recovered !== next) next = recovered;
      if (next !== current) commit(next);
    };
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [screen, commit, loadPhase]);

  const handleCreated = async (state: GameState) => {
    setError(null);
    const stamped = { ...state, savedAt: Date.now() };
    try {
      await repository.save(stamped);
    } catch (e) {
      // Новый профиль не создан: остаёмся на экране создания и показываем причину.
      setError(e instanceof Error ? e.message : 'Не удалось сохранить игру.');
      return;
    }
    gameRef.current = stamped;
    setGame(stamped);
    setScreen('location');
    setBanner('Добро пожаловать в пустошь! Загляните в инвентарь и примерьте снаряжение.');
  };

  const handleToggleSound = async () => {
    const current = gameRef.current;
    if (!current) return;
    const next = { ...current, settings: { ...current.settings, sound: !current.settings.sound } };
    const saved = await commit(next);
    if (saved && next.settings.sound) playSound('click', true);
  };

  /** Быстрое использование расходника (стимулятор/антирад) из подготовки к бою или экрана награды. */
  const handleUseItem = (uid: string) => {
    if (!game) return;
    const res = consumeItem(game, uid);
    if (!res.ok) {
      setError(res.error ?? 'Не удалось использовать предмет');
      return;
    }
    commit(res.state);
    playSound('heal', res.state.settings.sound);
  };

  const handleStartBattle = (enemy: EnemyDef) => {
    if (!game) return;
    if (game.travel) {
      setError('Сначала завершите переход.');
      return;
    }
    const seed = (Date.now() ^ Math.floor(Math.random() * 1_000_000_007)) >>> 0;
    const nextBattle = createBattle(game, enemy.id, seed);
    setBattle(nextBattle);
    setBattleSource('location');
    setBattleSummary(null);
    setError(null);
    playSound('click', game.settings.sound);
    setScreen('battle');
    // Сохраняем бой сразу при входе в него: перезагрузка вернёт к этому же бою.
    commit({ ...game, battle: nextBattle, battleSource: 'location' });
  };

  const handleStartDungeonBattle = (enemyId: string) => {
    if (!game) return;
    if (!game.dungeon) {
      setError('Вы не в подземелье.');
      return;
    }
    if (!ENEMY_BY_ID[enemyId]) {
      setError('Неизвестный противник.');
      return;
    }
    const seed = (Date.now() ^ Math.floor(Math.random() * 1_000_000_007)) >>> 0;
    const nextBattle = createBattle(game, enemyId, seed);
    setBattle(nextBattle);
    setBattleSource('dungeon');
    setBattleSummary(null);
    setError(null);
    playSound('click', game.settings.sound);
    setScreen('battle');
    commit({ ...game, battle: nextBattle, battleSource: 'dungeon' });
  };

  const handleTurn = (action: PlayerAction) => {
    if (!battle || battle.status !== 'ongoing' || !game) return;
    const seed = (Date.now() ^ Math.floor(Math.random() * 1_000_000_007)) >>> 0;
    const next = resolveTurn(battle, action, createRng(seed));
    const sound = game.settings.sound;
    setBattle(next);
    if (next.player.hp < battle.player.hp) playSound('hit', sound);
    else if (next.enemy.hp < battle.enemy.hp) playSound('hit', sound);
    else playSound('click', sound);
    if (next.status === 'ongoing') {
      // Сохраняем завершённый ход целиком (ресурсы, эффекты и их сроки, история) — до следующего решения игрока.
      commit({ ...game, battle: next, battleSource });
      return;
    }

    let g: GameState = {
      ...game,
      battle: null,
      battleSource: 'location',
      settings: { ...game.settings, battleTutorialDone: true },
      character: {
        ...game.character,
        hp: Math.max(0, next.player.hp),
        spirit: next.player.spirit,
        // Восстановление вне боя отсчитывается от окончания схватки.
        hpUpdatedAt: Date.now(),
      },
    };
    let leveledUp: number[] = [];
    let goldLost = 0;
    let itemName: string | undefined;
    let rewards: BattleRewards = { exp: 0, gold: 0 };

    if (next.status === 'victory') {
      rewards = { ...next.rewards };
      const expRes = applyXp(g, rewards.exp);
      g = expRes.state;
      leveledUp = expRes.leveledUp;
      g = { ...g, gold: g.gold + rewards.gold };
      // Квестовые предметы падают только под активное задание; без него награда-предмет не выдаётся.
      if (rewards.itemId && !canDropRewardItem(g, rewards.itemId)) {
        rewards.itemId = undefined;
      }
      if (rewards.itemId) {
        const def = getItemDef(rewards.itemId);
        if (def) {
          const inv: InventoryItem[] = [...g.inventory];
          g = { ...g, inventory: inv };
          if (addItemById(g, def, nextUid())) {
            itemName = def.name;
          } else {
            // Сумка полна — предмет не выдан.
            itemName = undefined;
          }
        }
      }
      // Прогресс заданий на убийство.
      g = onEnemyKilled(g, battle.enemyId);
      let bossDefeated = false;
      if (battleSource === 'dungeon' && g.dungeon) {
        g = markRoomResolved(g);
        const dungeonDef = g.dungeon ? DUNGEON_BY_ID[g.dungeon.dungeonId] : undefined;
        if (dungeonDef && battle.enemyId === dungeonDef.bossId) {
          const adv = advanceRoom(g);
          g = adv.state;
          bossDefeated = true;
        }
      }
      if (bossDefeated) {
        setBanner('Подземелье пройдено! Псионик-Владыка повержен.');
      } else if (leveledUp.length > 0) {
        const pts = leveledUp.length * BALANCE.progression.pointsPerLevel;
        setBanner(`Уровень ${g.character.level}! +${pts} ${pointsWord(pts)} характеристик. Откройте инвентарь, чтобы распределить очки.`);
      } else if (battleSource === 'dungeon') {
        setBanner('Победа! Комната пройдена — можно идти дальше.');
      } else {
        setBanner('Победа! Награда получена — загляните к смотрителю, если взяли задание.');
      }
      playSound(leveledUp.length > 0 ? 'levelup' : 'victory', sound);
    } else if (next.status === 'defeat') {
      const result = applyDefeatWithXp(g, next.rewards.exp);
      goldLost = g.gold - result.state.gold;
      g = result.state;
      rewards = result.rewards;
      leveledUp = result.leveledUp;
      setBanner(`Вы возродились в «${LOCATION_BY_ID[STARTING_RESOURCES.startLocationId]?.name ?? 'Убежище 12'}». Потеряно крышек: ${goldLost}.`);
      playSound('defeat', sound);
    }
    commit(g);
    setBattleSummary({ status: next.status, rewards, goldLost, leveledUp, itemName });
  };

  const handleLeaveBattle = () => {
    const src = battleSource;
    setBattle(null);
    setBattleSource('location');
    setBattleSummary(null);
    if (src === 'dungeon' && game?.dungeon) {
      setScreen('dungeon');
    } else {
      setScreen('location');
    }
  };

  const handleEnterDungeon = (dungeonId: string) => {
    if (!game) return;
    if (game.travel) {
      setError('Сначала завершите переход.');
      return;
    }
    const allowed = locationDungeons(game.locationId).some((d) => d.id === dungeonId);
    if (!allowed) {
      const d = DUNGEON_BY_ID[dungeonId];
      const entrance = d ? LOCATION_BY_ID[d.locationId] : undefined;
      setError(
        d
          ? `Вход в подземелье «${d.name}» находится в локации «${entrance?.name ?? d.locationId}».`
          : 'Подземелье недоступно.',
      );
      setScreen('location');
      return;
    }
    const next = enterDungeon(game, dungeonId);
    commit(next);
    setError(null);
    setBanner(null);
    playSound('travel', game.settings.sound);
    setScreen('dungeon');
  };

  const handleExitDungeon = () => {
    if (!game) return;
    const backName = LOCATION_BY_ID[game.locationId]?.name ?? 'локацию';
    commit(exitDungeon(game));
    setScreen('location');
    setBanner(`Вы покинули подземелье и вернулись в «${backName}».`);
  };

  const handleDungeonCompleted = () => {
    setScreen('location');
    setBanner('Подземелье пройдено! Псионик-Владыка повержен.');
    if (game) playSound('victory', game.settings.sound);
  };

  const handleTravel = (toId: string) => {
    if (!game) return;
    if (game.travel) {
      setError('Переход уже идёт — дождитесь прибытия.');
      return;
    }
    const target = LOCATION_BY_ID[toId];
    if (!target) {
      setError('Локация недоступна.');
      return;
    }
    try {
      const next = startTravel(game, toId);
      commit(next);
      setError(null);
      const warn = levelWarning(game.character.level, target.levelRange, target.name);
      setBanner(`Вы отправились в «${target.name}». В пути — ${travelSecondsText(next)}.${warn ? ` ${warn}` : ''}`);
      playSound('travel', game.settings.sound);
      setScreen('location');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось начать переход');
    }
  };

  const handleTalkNpc = (npcId: string) => {
    if (!game) return;
    if (game.travel) {
      setError('Сначала завершите переход.');
      return;
    }
    if (!NPC_BY_ID[npcId]) {
      setError('Собеседник недоступен.');
      return;
    }
    const noted = onTalkToNpc(game, npcId);
    if (noted !== game) commit(noted);
    setActiveNpcId(npcId);
    setScreen('npc');
    setBanner(null);
    setError(null);
    playSound('click', game.settings.sound);
  };

  const handleOpenMap = () => {
    if (!game) return;
    setMapSelected(game.locationId);
    setError(null);
    setScreen('map');
  };

  const handleOpenCity = (id: string) => {
    if (!CITY_BY_ID[id]) return;
    setCityId(id);
    setError(null);
    setScreen('city');
  };

  const handleOpenLore = (from: 'location' | 'map') => {
    setLoreReturn(from);
    setError(null);
    setScreen('lore');
  };

  const handleCloseLore = () => {
    setScreen(loreReturn);
    // Возвращаем фокус на кнопку, с которой открыли «Лор», и гарантируем, что она
    // в области просмотра (на телефоне панель героя ниже экрана — иначе фокус уезжает за край).
    requestAnimationFrame(() => {
      const selector = loreReturn === 'map' ? '.map-lore-btn' : '.hero-lore-btn';
      const btn = document.querySelector<HTMLElement>(selector);
      if (!btn) return;
      btn.focus();
      const rect = btn.getBoundingClientRect();
      const outside =
        rect.top < 0 || rect.bottom > window.innerHeight || rect.left < 0 || rect.right > window.innerWidth;
      if (outside) btn.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
  };

  const handleCityGoToLocation = (locationId: string) => {
    if (!game) return;
    if (locationId === game.locationId) {
      setScreen('location');
      return;
    }
    if (isNeighbor(game.locationId, locationId)) {
      handleTravel(locationId);
      return;
    }
    const target = LOCATION_BY_ID[locationId];
    setError(`Нет прямой дороги в «${target?.name ?? locationId}» из текущей локации.`);
  };

  /**
   * Сброс нового профиля. Сначала дожидаемся удаления и убеждаемся, что ключ v3 пуст:
   * при отказе removeItem герой и экран остаются прежними, показывается ошибка.
   */
  const resetProfile = useCallback(async (): Promise<boolean> => {
    try {
      await repository.reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сбросить профиль.');
      return false;
    }
    let check: StageASaveInspection;
    try {
      check = await repository.inspect();
    } catch (e) {
      check = { status: 'read-error', error: e };
    }
    if (check.status !== 'empty') {
      setError('Профиль не удалось сбросить: запись всё ещё доступна в хранилище.');
      return false;
    }
    return true;
  }, []);

  const handleReset = async () => {
    setError(null);
    const cleared = await resetProfile();
    if (!cleared) return;
    const hasOld = hasLegacySave();
    gameRef.current = null;
    setGame(null);
    setBattle(null);
    setActiveNpcId(null);
    setScreen('create');
    setBanner(null);
    setError(null);
    setCityId(null);
    // Если старый профиль на месте, перед новым стартом снова показываем предупреждение.
    setLegacyNotice(hasOld ? 'warning' : 'none');
  };

  const handleRetryLoad = async () => {
    if (recoveryBusy) return;
    setRecoveryBusy(true);
    setError(null);
    await loadProfile();
    setRecoveryBusy(false);
  };

  /** Явный сброс с экрана восстановления: только после подтверждения и успешного удаления. */
  const handleRecoveryReset = async () => {
    if (recoveryBusy) return;
    setRecoveryBusy(true);
    setError(null);
    const cleared = await resetProfile();
    if (!cleared) {
      setRecoveryBusy(false);
      return;
    }
    const hasOld = hasLegacySave();
    gameRef.current = null;
    setGame(null);
    setBattle(null);
    setActiveNpcId(null);
    setRecovery(null);
    setBanner(null);
    setError(null);
    setCityId(null);
    setScreen('create');
    setLegacyNotice(hasOld ? 'warning' : 'none');
    setLoadPhase('ready');
    setRecoveryBusy(false);
  };

  if (loadPhase === 'loading') {
    return (
      <div className="loading-screen">
        <div className="loading-mark">✦</div>
        <div>Загрузка пустоши…</div>
      </div>
    );
  }

  // Пока чтение не удалось или запись повреждена, создавать героя и писать поверх нельзя.
  if (loadPhase === 'recovery' && recovery) {
    return (
      <SaveRecoveryScreen
        kind={recovery.status}
        problem={recovery.status === 'corrupt' ? recovery.problem : undefined}
        busy={recoveryBusy}
        error={error}
        onRetry={() => void handleRetryLoad()}
        onReload={() => window.location.reload()}
        onReset={() => void handleRecoveryReset()}
      />
    );
  }

  // На экранах без собственного баннера ошибки (бой, инвентарь, NPC, «Лор»)
  // показываем фиксированное уведомление о несохранённом прогрессе.
  const errorToast = error ? (
    <div className="banner banner-error app-error-toast" role="alert">
      <span>{error}</span>
      <button
        type="button"
        className="banner-close"
        aria-label="Закрыть уведомление"
        onClick={() => setError(null)}
      >
        ×
      </button>
    </div>
  ) : null;

  if (legacyNotice !== 'none') {
    return (
      <StartWarning
        declined={legacyNotice === 'declined'}
        onConfirm={() => {
          setLegacyNotice('none');
          setScreen('create');
        }}
        onDecline={() => setLegacyNotice('declined')}
      />
    );
  }

  if (screen === 'create' || !game) {
    return (
      <CreateScreen
        onCreated={handleCreated}
        onReset={handleReset}
        hasSave={Boolean(game)}
        saveError={error}
      />
    );
  }

  if (screen === 'battle' && battle) {
    return (
      <>
        {errorToast}
        <BattleScreen
          battle={battle}
          game={game}
          summary={battleSummary}
          onTurn={handleTurn}
          onClose={handleLeaveBattle}
          onUseItem={handleUseItem}
        />
      </>
    );
  }

  if (screen === 'inventory') {
    return (
      <>
        {errorToast}
        <InventoryScreen
          game={game}
          onChange={commit}
          onBack={() => setScreen('location')}
        />
      </>
    );
  }

  if (screen === 'lore') {
    // Возврат — в исходное представление: на карту или на локацию (панель героя).
    return (
      <>
        {errorToast}
        <LoreScreen onClose={handleCloseLore} />
      </>
    );
  }

  if (screen === 'dungeon' && game.dungeon) {
    return (
      <DungeonScreen
        game={game}
        banner={banner}
        error={error}
        onDismissBanner={() => setBanner(null)}
        onClearError={() => setError(null)}
        onChange={commit}
        onStartBattle={handleStartDungeonBattle}
        onExit={handleExitDungeon}
        onCompleted={handleDungeonCompleted}
      />
    );
  }

  if (screen === 'map') {
    return (
      <WorldMapScreen
        game={game}
        selectedId={mapSelected || game.locationId}
        banner={banner}
        error={error}
        onSelect={(id) => {
          setMapSelected(id);
          setError(null);
        }}
        onTravel={handleTravel}
        onOpenCity={handleOpenCity}
        onBack={() => setScreen('location')}
        onOpenInventory={() => setScreen('inventory')}
        onOpenLore={() => handleOpenLore('map')}
        onDismissBanner={() => setBanner(null)}
        onClearError={() => setError(null)}
      />
    );
  }

  if (screen === 'city' && cityId && CITY_BY_ID[cityId]) {
    return (
      <CityScreen
        game={game}
        cityId={cityId}
        banner={banner}
        error={error}
        onGoToLocation={handleCityGoToLocation}
        onEnterDungeon={(dungeonId) => {
          const d = DUNGEON_BY_ID[dungeonId];
          if (d && d.locationId === game.locationId) handleEnterDungeon(dungeonId);
          else
            setError(
              d
                ? `Вход в подземелье «${d.name}» находится в локации «${LOCATION_BY_ID[d.locationId]?.name ?? d.locationId}». Сначала доберитесь туда.`
                : 'Подземелье недоступно.',
            );
        }}
        onBackToMap={handleOpenMap}
        onOpenInventory={() => setScreen('inventory')}
        onDismissBanner={() => setBanner(null)}
        onClearError={() => setError(null)}
      />
    );
  }

  if (screen === 'npc' && activeNpcId && NPC_BY_ID[activeNpcId]) {
    return (
      <>
        {errorToast}
        <NpcDialogScreen
          game={game}
          npc={NPC_BY_ID[activeNpcId]}
          onChange={commit}
          onBack={() => {
            setActiveNpcId(null);
            setScreen('location');
          }}
        />
      </>
    );
  }

  return (
    <LocationScreen
      game={game}
      banner={banner}
      error={error}
      onDismissBanner={() => setBanner(null)}
      onClearError={() => setError(null)}
      enemyById={(id) => ENEMY_BY_ID[id]}
      onStartBattle={handleStartBattle}
      onOpenInventory={() => setScreen('inventory')}
      onOpenLore={() => handleOpenLore('location')}
      onTalkNpc={handleTalkNpc}
      onTravel={handleTravel}
      onEnterDungeon={handleEnterDungeon}
      onOpenMap={handleOpenMap}
      onOpenCity={handleOpenCity}
      onToggleSound={handleToggleSound}
      onUseItem={handleUseItem}
      onReset={handleReset}
    />
  );
}

function pointsWord(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'очко';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'очка';
  return 'очков';
}

function travelSecondsText(state: GameState): string {
  if (!state.travel) return '0 с';
  return `${Math.max(1, Math.round((state.travel.endsAt - state.travel.startedAt) / 1000))} с`;
}
