// #21: приложение мира трёх карт (v4). Старые экраны #12 остаются в проекте для откатных
// сценариев и legacy-походов; новый профиль живёт под ключом urba-save-v4.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  DUNGEON_BY_ID,
  WORLD21_CITY_BY_ID,
  WORLD21_DUNGEON_BY_ID,
  WORLD21_LOCATION_BY_ID,
  WORLD21_NPC_BY_ID,
  WORLD21_REGION_BY_ID,
  getWorldItemDef,
  type BattleRewards,
  type BattleState,
  type AttackZone,
  type EncounterState,
  type GameState,
  type PlayerAction,
  type WorldRegionId,
} from '@urba/shared';
import {
  advanceRoom as legacyAdvanceRoom,
  applyDungeonDefeatWithXp,
  applyDefeatWithXp,
  applyFieldDefeatWithXp,
  applyRecovery,
  consumeItem,
  createBattle,
  createRng,
  createWorldDungeonBattle,
  createWorldEncounterBattle,
  exitDungeon as legacyExitDungeon,
  markRoomResolved as legacyMarkRoomResolved,
  resolveTurn,
  resolveWorldTravel,
  startWorldTravel,
  worldApplyVictoryRewards,
  worldCanDropRewardItem,
  worldCompleteLegacyActivity,
  worldCurrentRoom,
  worldEnsureEncounters,
  worldEnterDungeon,
  worldExitDungeon,
  worldFlushPendingRewards,
  worldMarkRoomResolved,
  worldOnEnemyKilled,
  worldOnTalkNpc,
  worldRefreshQuestStatuses,
  worldResolveEncounter,
  worldTravelError,
} from '@urba/engine';
import type { WorldMigrationReport } from '@urba/engine';
import { WorldGameRepository } from '../../repositories/worldGameRepository';
import type { WorldInspectResult } from '../../repositories/worldGameRepository';
import type { BattleSummary } from '../App';
import { BattleScreen } from '../BattleScreen';
import { CreateScreen } from '../CreateScreen';
import { DungeonScreen } from '../DungeonScreen';
import { InventoryScreen } from '../InventoryScreen';
import { LoreScreen } from '../LoreScreen';
import { playSound } from '../sound';
import { MigrationScreen } from './MigrationScreen';
import { WorldDungeon } from './WorldDungeon';
import { WorldLocation } from './WorldLocation';
import { WorldMap } from './WorldMap';
import { WorldNpc } from './WorldNpc';
import type { NpcTab } from './worldTypes';

type Screen = 'boot-error' | 'restore-v3' | 'migrate' | 'declined' | 'create' | 'location' | 'map' | 'npc' | 'inventory' | 'battle' | 'dungeon' | 'lore';
type BattleSource = 'location' | 'dungeon';

interface MigrationPreview {
  preview: GameState;
  report: WorldMigrationReport;
  v3Text: string;
}

const repository = new WorldGameRepository();

function nextSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 1_000_000_007)) >>> 0;
}

function locationName(id: string): string {
  return WORLD21_LOCATION_BY_ID[id]?.name ?? id;
}

/** Догоняющее завершение перехода, встреча и восстановление после загрузки v4. */
function prepareLoadedState(loaded: GameState): GameState {
  const now = Date.now();
  if (loaded.battle && loaded.battle.status === 'ongoing') return loaded;
  let state = loaded;
  if (state.version >= 4) {
    if (state.travel) {
      const travel = resolveWorldTravel(state, now);
      state = travel.state;
      if (travel.arrived) state = worldEnsureEncounters(state, state.locationId);
    }
    if (state.migration?.pendingRelocation && !state.battle && !state.dungeon) {
      const rel = worldCompleteLegacyActivity(state);
      if (rel.ok) state = rel.state;
    }
    if (!state.migration?.pendingRelocation) state = worldEnsureEncounters(state, state.locationId);
    const recovered = applyRecovery(state, now);
    if (recovered !== state) state = recovered;
    const flushed = worldFlushPendingRewards(state);
    if (flushed.granted.length > 0) state = flushed.state;
    state = worldRefreshQuestStatuses(state);
  } else {
    const recovered = applyRecovery(state, now);
    if (recovered !== state) state = recovered;
  }
  return state;
}

export default function WorldApp() {
  const [game, setGame] = useState<GameState | null>(null);
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState<Screen>('create');
  const [battle, setBattle] = useState<BattleState | null>(null);
  const [battleSource, setBattleSource] = useState<BattleSource>('location');
  const [summary, setSummary] = useState<BattleSummary | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [activeNpcId, setActiveNpcId] = useState<string | null>(null);
  const [activeNpcTab, setActiveNpcTab] = useState<NpcTab>('talk');
  const [loreReturn, setLoreReturn] = useState<'location' | 'map'>('location');
  const [mapRegion, setMapRegion] = useState<WorldRegionId>('ostrog');
  const [mapSelected, setMapSelected] = useState('');
  const [migration, setMigration] = useState<MigrationPreview | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  /** Причина экрана восстановления: ошибка чтения, недоступность хранилища или повреждённый v4. */
  const [bootKind, setBootKind] = useState<'read-error' | 'unavailable' | 'corrupt' | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);
  const [confirmBootReset, setConfirmBootReset] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const gameRef = useRef<GameState | null>(null);
  /** Позиция прокрутки локации до входа в диалог NPC (мобильные экраны). */
  const locationScrollRef = useRef(0);

  const showToast = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((m) => (m === text ? null : m)), 5200);
  }, []);

  /** Сохранение v4 с автоматическим переселением из старого похода/боя и выдачей отложенных наград. */
  const commit = useCallback(
    async (next: GameState): Promise<boolean> => {
      let stamped: GameState = { ...next, savedAt: Date.now() };
      const toasts: string[] = [];
      if (stamped.version >= 4) {
        if (stamped.migration?.pendingRelocation && !stamped.battle && !stamped.dungeon) {
          const rel = worldCompleteLegacyActivity(stamped);
          if (rel.ok) {
            stamped = rel.state;
            toasts.push(
              rel.respawned
                ? 'Старый бой завершился гибелью: герой возродился в «Убежище 12».'
                : `Старый поход/бой завершён. Герой переселён в «${locationName(stamped.locationId)}».`,
            );
          } else if (rel.error) {
            setError(rel.error);
            return false;
          }
        }
        if (!stamped.migration?.pendingRelocation) stamped = worldEnsureEncounters(stamped, stamped.locationId);
        const flushed = worldFlushPendingRewards(stamped);
        if (flushed.granted.length > 0) {
          stamped = flushed.state;
          const names = flushed.granted.map((g) => getWorldItemDef(g.itemId)?.name ?? g.itemId);
          toasts.push(`Из отложенных наград выдано: ${names.join(', ')}.`);
        }
        // Выданный из очереди предмет (например, сыворотка О3) должен сразу обновить статус задания.
        stamped = worldRefreshQuestStatuses(stamped);
      }
      try {
        // Сначала запись, затем состояние интерфейса: при отказе Storage герой и UI
        // остаются ровно такими, какими были до действия (в т.ч. присяга и звук).
        await repository.save(stamped);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Не удалось сохранить игру.');
        return false;
      }
      gameRef.current = stamped;
      setGame(stamped);
      setError(null);
      for (const text of toasts) showToast(text);
      return true;
    },
    [showToast],
  );

  // Загрузка: сначала v4, затем подтверждённый v3 как предпросмотр переноса; ничего не пишем.
  const applyInspection = useCallback((inspected: WorldInspectResult) => {
    setBootError(null);
    setBootKind(null);
    if (inspected.kind === 'ready') {
      const prepared = prepareLoadedState(inspected.state);
      gameRef.current = prepared;
      setGame(prepared);
      if (prepared.battle && prepared.battle.status === 'ongoing') {
        setBattle(prepared.battle);
        setBattleSource(prepared.battleSource ?? 'location');
        setScreen('battle');
      } else if (prepared.dungeon) {
        setScreen('dungeon');
      } else {
        setScreen('location');
      }
    } else if (inspected.kind === 'migrate') {
      setMigration({ preview: inspected.preview, report: inspected.report, v3Text: inspected.v3Text });
      setScreen('migrate');
    } else if (inspected.kind === 'empty') {
      setScreen('create');
    } else if (inspected.kind === 'corrupt-v3') {
      if (inspected.canRestoreBackup) {
        setRestoreError(null);
        setConfirmRestore(false);
        setScreen('restore-v3');
      } else {
        setCreateNotice('Профиль #12 повреждён или не является подтверждённой версией. Он не изменён и не переносится; можно начать нового героя #21 — старый ключ останется на месте.');
        setScreen('create');
      }
    } else if (inspected.kind === 'corrupt-v4') {
      setBootKind('corrupt');
      setBootError('Профиль #21 повреждён. Импорт #12 поверх него не выполняется, чтобы не потерять новый прогресс. Исходные данные не изменены: можно перезагрузить страницу, повторить чтение или осознанно сбросить только v4 — профиль #12 и резервная копия останутся.');
      setScreen('boot-error');
    } else if (inspected.kind === 'read-error') {
      setBootKind('read-error');
      setBootError('Не удалось прочитать профиль #21: браузер отклонил доступ к хранилищу. Данные не изменены и не перезаписаны. Разрешите доступ к хранилищу и нажмите «Повторить чтение» — исходный герой должен загрузиться; можно также перезагрузить страницу.');
      setScreen('boot-error');
    } else {
      setBootKind('unavailable');
      setBootError('Хранилище браузера недоступно. Прогресс не сохранится; проверьте настройки браузера, затем нажмите «Повторить чтение» или перезагрузите страницу.');
      setScreen('boot-error');
    }
    setReady(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Читаем хранилище после первого рендера (как асинхронный репозиторий), чтобы не менять состояние синхронно в effect.
    void Promise.resolve().then(() => {
      if (cancelled) return;
      applyInspection(repository.inspect(Date.now()));
    });
    return () => {
      cancelled = true;
    };
  }, [applyInspection]);

  const handleRetryRead = () => {
    applyInspection(repository.inspect(Date.now()));
  };

  // Тикер: завершает переход, начисляет восстановление вне боя, сохраняет состояние.
  useEffect(() => {
    if (!ready || !game || screen === 'create' || screen === 'battle' || screen === 'boot-error') return;
    if (game.battle && game.battle.status === 'ongoing') return;
    const id = window.setInterval(() => {
      const now = Date.now();
      let next = game;
      if (next.travel) {
        const travel = resolveWorldTravel(next, now);
        if (travel.arrived) {
          next = worldEnsureEncounters(travel.state, travel.state.locationId);
          setBanner(`Вы прибыли в «${locationName(next.locationId)}».`);
          playSound('travel', next.settings.sound);
        } else if (travel.state !== next) {
          next = travel.state;
        }
      }
      const recovered = applyRecovery(next, now);
      if (recovered !== next) next = recovered;
      if (next !== game) void commit(next);
    }, 1000);
    return () => window.clearInterval(id);
  }, [ready, game, screen, commit]);

  const handleCreated = async (state: GameState) => {
    setError(null);
    const stamped = { ...state, savedAt: Date.now() };
    try {
      await repository.save(stamped);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить игру.');
      return;
    }
    gameRef.current = stamped;
    setGame(stamped);
    setScreen('location');
    setBanner('Добро пожаловать в мир трёх карт! Осмотрите встречи у Убежища и загляните к Мирону.');
  };

  const handleMigrationConfirm = async () => {
    if (!migration || migrating) return;
    setMigrating(true);
    setMigrationError(null);
    try {
      const state = await repository.migrate(migration.v3Text, Date.now());
      let next = state;
      if (!next.battle && !next.dungeon) {
        if (next.migration?.pendingRelocation) {
          const rel = worldCompleteLegacyActivity(next);
          if (rel.ok) next = rel.state;
        }
        next = worldEnsureEncounters(next, next.locationId);
        const flushed = worldFlushPendingRewards(next);
        if (flushed.granted.length > 0) next = flushed.state;
        next = worldRefreshQuestStatuses(next);
      }
      gameRef.current = next;
      setGame(next);
      setMigration(null);
      setMigrationError(null);
      if (next.battle && next.battle.status === 'ongoing') {
        setBattle(next.battle);
        setBattleSource(next.battleSource ?? 'location');
        setScreen('battle');
        setBanner('Перенос завершён. Старый бой продолжается по прежним правилам — после него герой переедет на новое место.');
      } else if (next.dungeon) {
        setScreen('dungeon');
        setBanner('Перенос завершён. Старый поход продолжается по прежним правилам — после выхода герой переедет на новое место.');
      } else {
        setScreen('location');
        setBanner('Перенос завершён. Добро пожаловать в мир трёх карт!');
      }
    } catch (e) {
      setMigrationError(e instanceof Error ? e.message : 'Не удалось выполнить перенос.');
    } finally {
      setMigrating(false);
    }
  };

  const handleReset = async () => {
    try {
      await repository.resetWorld();
    } catch (e) {
      // Профиль не удалён: остаёмся на месте и показываем причину, а не открываем создание.
      setError(e instanceof Error ? e.message : 'Не удалось сбросить профиль #21.');
      return;
    }
    gameRef.current = null;
    setGame(null);
    setBattle(null);
    setActiveNpcId(null);
    setScreen('create');
    setBanner(null);
    setError(null);
    setBootError(null);
    setBootKind(null);
    setMigration(null);
    setCreateNotice('Профиль #21 сброшен. Профиль #12 и резервная копия сохранены; при следующей загрузке перенос можно подтвердить заново.');
  };

  const handleToggleSound = () => {
    if (!game) return;
    const next = { ...game, settings: { ...game.settings, sound: !game.settings.sound } };
    void commit(next).then((saved) => {
      if (saved && next.settings.sound) playSound('click', true);
    });
  };

  const handleUseItem = (uid: string) => {
    if (!game) return;
    const res = consumeItem(game, uid);
    if (!res.ok) {
      setError(res.error ?? 'Не удалось использовать предмет');
      return;
    }
    void commit(res.state);
    playSound('heal', res.state.settings.sound);
  };

  const handleTravel = async (toId: string) => {
    if (!game) return;
    const travelError = worldTravelError(game, toId);
    if (travelError) {
      setError(travelError);
      return;
    }
    try {
      const next = startWorldTravel(game, toId);
      const target = WORLD21_LOCATION_BY_ID[toId];
      const saved = await commit(next);
      setError(null);
      setBanner(`Вы отправились в «${target?.name ?? toId}». В пути — ${travelSecondsText(next)}.`);
      playSound('travel', game.settings.sound);
      if (saved) setScreen('location');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось начать переход');
    }
  };

  const handleTalkNpc = async (npcId: string, tab: NpcTab = 'talk') => {
    if (!game) return;
    if (game.travel) {
      setError('Сначала завершите переход.');
      return;
    }
    const npc = WORLD21_NPC_BY_ID[npcId];
    if (!npc) {
      setError('Собеседник недоступен.');
      return;
    }
    if (npc.locationId !== game.locationId) {
      setError('Этот NPC находится в другой локации.');
      return;
    }
    locationScrollRef.current = window.scrollY;
    const noted = worldOnTalkNpc(game, npcId);
    if (noted !== game) await commit(noted);
    setActiveNpcId(npcId);
    setActiveNpcTab(tab);
    setScreen('npc');
    setBanner(null);
    setError(null);
    playSound('click', game.settings.sound);
  };

  const handleCloseNpc = () => {
    setActiveNpcId(null);
    setScreen('location');
    requestAnimationFrame(() => window.scrollTo(0, locationScrollRef.current));
  };

  const handleStartEncounter = (card: EncounterState) => {
    if (!game) return;
    if (game.travel) {
      setError('Сначала завершите переход.');
      return;
    }
    if (game.battle && game.battle.status === 'ongoing') return;
    try {
      const nextBattle = createWorldEncounterBattle(game, card.id, nextSeed());
      setBattle(nextBattle);
      setBattleSource('location');
      setSummary(null);
      setError(null);
      setScreen('battle');
      // Сохраняем бой сразу при входе: перезагрузка вернёт к этому же бою и карточке.
      void commit({ ...game, battle: nextBattle, battleSource: 'location' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось начать бой');
    }
  };

  const handleEnterDungeon = async (dungeonId: string) => {
    if (!game) return;
    if (game.travel) {
      setError('Сначала завершите переход.');
      return;
    }
    const def = WORLD21_DUNGEON_BY_ID[dungeonId];
    if (!def || def.locationId !== game.locationId) {
      setError('Вход в это подземелье находится в другой локации.');
      return;
    }
    if (game.character.hp <= 0) {
      setError('Герой слишком слаб для похода.');
      return;
    }
    try {
      const next = worldEnterDungeon(game, dungeonId, nextSeed(), Date.now());
      const saved = await commit(next);
      setError(null);
      setBanner(null);
      playSound('travel', game.settings.sound);
      if (saved) setScreen('dungeon');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось войти в подземелье');
    }
  };

  const handleStartWorldDungeonBattle = () => {
    if (!game || !game.dungeon) return;
    if (game.travel) {
      setError('Сначала завершите переход.');
      return;
    }
    try {
      const nextBattle = createWorldDungeonBattle(game, nextSeed());
      setBattle(nextBattle);
      setBattleSource('dungeon');
      setSummary(null);
      setError(null);
      setScreen('battle');
      void commit({ ...game, battle: nextBattle, battleSource: 'dungeon' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось начать бой');
    }
  };

  /** Старый поход после переноса: бой создаётся по старым данным и получает пометку v3. */
  const handleLegacyDungeonBattle = (enemyId: string) => {
    if (!game) return;
    if (!game.dungeon || game.dungeon.rules === 'v4') return;
    if (!DUNGEON_BY_ID[game.dungeon.dungeonId]) {
      setError('Старый поход повреждён.');
      return;
    }
    const nextBattle: BattleState = { ...createBattle(game, enemyId, nextSeed()), rules: 'v3' };
    setBattle(nextBattle);
    setBattleSource('dungeon');
    setSummary(null);
    setError(null);
    setScreen('battle');
    void commit({ ...game, battle: nextBattle, battleSource: 'dungeon' });
  };

  const handleDungeonExit = async () => {
    if (!game || !game.dungeon) return;
    const legacy = game.dungeon.rules !== 'v4';
    const next = legacy ? legacyExitDungeon(game) : worldExitDungeon(game);
    const saved = await commit(next);
    const finalState = gameRef.current ?? next;
    setScreen('location');
    setBanner(
      legacy
        ? `Старый поход завершён. Герой вернулся в «${locationName(finalState.locationId)}».`
        : `Вы покинули подземелье и вернулись в «${locationName(finalState.locationId)}».`,
    );
    if (saved) setError(null);
  };

  const handleDungeonCompleted = (bossName: string) => {
    const current = gameRef.current;
    setScreen('location');
    setBanner(`Подземелье пройдено! ${bossName} повержен.`);
    if (current) playSound('victory', current.settings.sound);
  };

  /** #21: выбранные в бою зоны сохраняем сразу, чтобы F5 возвращал к тому же выбору. */
  const handleZoneChange = (attackZones: AttackZone[], defenseZones: AttackZone[], auto = false) => {
    if (!game || !battle) return;
    // task-30: ручной выбор сохраняется, авто-рекомендации помечаются auto и пересчитываются
    // при следующем ходе/загрузке.
    const nextBattle: BattleState = {
      ...battle,
      selectedZones: { attackZones, defenseZones, ...(auto ? { auto: true } : {}) },
    };
    setBattle(nextBattle);
    void commit({ ...game, battle: nextBattle, battleSource });
  };

  /** #21: скрытая вручную обучающая подсказка не должна возвращаться после F5. */
  const handleDismissTutorial = () => {
    const current = gameRef.current ?? game;
    if (!current) return;
    void commit({ ...current, settings: { ...current.settings, battleTutorialDone: true } });
  };

  const handleTurn = (action: PlayerAction) => {
    if (!battle || battle.status !== 'ongoing' || !game) return;
    const next = resolveTurn(battle, action, createRng(nextSeed()));
    // Фиксируем выбор зон в самом бое: после хода и F5 он останется прежним.
    next.selectedZones = action.selectedZones ?? battle.selectedZones ?? {
      attackZones: [...action.attackZones],
      defenseZones: [...action.defenseZones],
    };
    const sound = game.settings.sound;
    setBattle(next);
    if (next.player.hp < battle.player.hp) playSound('hit', sound);
    else if (next.enemy.hp < battle.enemy.hp) playSound('hit', sound);
    else playSound('click', sound);
    if (next.status === 'ongoing') {
      void commit({ ...game, battle: next, battleSource });
      return;
    }

    const legacyBattle = battle.rules !== 'v4';
    let g: GameState = {
      ...game,
      battle: null,
      battleSource: 'location',
      settings: { ...game.settings, battleTutorialDone: true },
      character: {
        ...game.character,
        hp: Math.max(0, next.player.hp),
        spirit: next.player.spirit,
        hpUpdatedAt: Date.now(),
      },
    };
    let leveledUp: number[] = [];
    let goldLost = 0;
    let itemName: string | undefined;
    let itemPending = false;
    let rewards: BattleRewards = { exp: 0, gold: 0 };
    let bossDefeated = false;
    let v4BossAwaitingFinish = false;

    if (next.status === 'victory') {
      const applied = worldApplyVictoryRewards(g, next, {
        canDropItem: (s, itemId) => worldCanDropRewardItem(s, itemId),
      });
      if (applied.ok) {
        g = applied.state;
        leveledUp = applied.leveledUp ?? [];
        itemName = applied.itemName;
        itemPending = Boolean(applied.itemPending);
        rewards = {
          exp: applied.exp ?? 0,
          gold: applied.gold ?? 0,
          ...(applied.itemId ? { itemId: applied.itemId } : {}),
        };
      } else if (applied.error) {
        setError(applied.error);
      }

      // Прогресс заданий: в подземелье явно передаём «не узел мира», чтобы С2/С4/К3 не засчитались.
      g = worldOnEnemyKilled(g, battle.enemyId, battleSource === 'dungeon' ? undefined : g.locationId);

      if (battleSource === 'dungeon' && g.dungeon) {
        if (g.dungeon.rules === 'v3') {
          // Старый поход: прежние правила комнат и босса до выхода.
          const oldDef = DUNGEON_BY_ID[g.dungeon.dungeonId];
          g = legacyMarkRoomResolved(g);
          if (oldDef && battle.enemyId === oldDef.bossId) {
            const adv = legacyAdvanceRoom(g);
            g = adv.state;
            bossDefeated = adv.completed;
          }
        } else {
          // Новый поход: отмечаем комнату; после победы над боссом игрок сам нажмёт «Завершить поход».
          const wasBoss = worldCurrentRoom(g)?.kind === 'boss';
          g = worldMarkRoomResolved(g);
          if (wasBoss) {
            bossDefeated = true;
            v4BossAwaitingFinish = true;
          }
        }
      } else if (battle.encounterId) {
        g = worldResolveEncounter(g, battle.encounterId);
      }

      if (bossDefeated) {
        setBanner(
          v4BossAwaitingFinish
            ? `Босс повержен: ${next.enemy.name}! Завершите поход в подземелье.`
            : `Подземелье пройдено! ${next.enemy.name} повержен.`,
        );
      } else if (leveledUp.length > 0) {
        const pts = leveledUp.length * 2;
        setBanner(`Уровень ${g.character.level}! +${pts} очка характеристик. Откройте инвентарь, чтобы распределить очки.`);
      } else if (battleSource === 'dungeon') {
        setBanner('Победа! Комната пройдена — можно идти дальше.');
      } else {
        setBanner(
          legacyBattle
            ? 'Победа! Награда получена. Старый бой завершён — герой переедет на новое место.'
            : 'Победа! Награда получена — загляните к NPC, если взяли задание.',
        );
      }
      playSound(leveledUp.length > 0 ? 'levelup' : 'victory', sound);
    } else if (next.status === 'defeat') {
      // Решение автора (02.01.2027, уточнено): после любого поражения герой остаётся в той
      // локации, где шёл бой. В подземелье сохраняются поход и комната; в поле — локация и
      // карточка встречи (можно восстановиться/использовать аптечку и повторить бой).
      // Legacy-бои v3 при переносе сохраняют прежнее поведение (возврат в Убежище 12).
      const defeatInDungeon = battleSource === 'dungeon' && Boolean(g.dungeon);
      const legacyFieldDefeat = !defeatInDungeon && battle.rules !== 'v4';
      const result = defeatInDungeon
        ? applyDungeonDefeatWithXp(g, next.rewards.exp)
        : legacyFieldDefeat
          ? applyDefeatWithXp(g, next.rewards.exp)
          : applyFieldDefeatWithXp(g, next.rewards.exp);
      g = result.state;
      rewards = result.rewards;
      leveledUp = result.leveledUp;
      if (defeatInDungeon) {
        setBanner(
          'Поражение. Вы остались в подземелье — можно восстановиться или использовать аптечку и повторить бой.',
        );
      } else if (legacyFieldDefeat) {
        setBanner('Вы возродились в «Убежище 12».');
      } else {
        setBanner(
          `Поражение. Вы остались в локации «${locationName(g.locationId)}» — можно восстановиться или использовать аптечку и повторить бой.`,
        );
      }
      playSound('defeat', sound);
    } else {
      // Ничья: без наград; полевая карточка в новом мире обновляется, комната похода остаётся непройденной.
      if (battleSource === 'location' && battle.rules === 'v4' && battle.encounterId) {
        g = worldResolveEncounter(g, battle.encounterId);
      }
    }

    setSummary({
      status: next.status,
      rewards,
      goldLost,
      leveledUp,
      itemName,
      itemPending,
    });
    void commit(g);
  };

  const handleLeaveBattle = () => {
    const src = battleSource;
    setBattle(null);
    setBattleSource('location');
    setSummary(null);
    setError(null);
    if (src === 'dungeon' && gameRef.current?.dungeon) setScreen('dungeon');
    else setScreen('location');
  };

  const handleOpenMap = () => {
    if (!game) return;
    const loc = WORLD21_LOCATION_BY_ID[game.locationId];
    setMapRegion((loc?.region as WorldRegionId | undefined) ?? 'ostrog');
    setMapSelected(game.locationId);
    setError(null);
    setScreen('map');
  };

  const handleMapRegion = (region: WorldRegionId) => {
    setMapRegion(region);
    const reg = WORLD21_REGION_BY_ID[region];
    const currentLoc = game ? WORLD21_LOCATION_BY_ID[game.locationId] : undefined;
    if (currentLoc?.region === region && currentLoc) {
      setMapSelected(currentLoc.id);
      return;
    }
    const city = reg?.cityId ? WORLD21_CITY_BY_ID[reg.cityId] : undefined;
    setMapSelected(city?.hubLocationId ?? reg?.locationIds[0] ?? '');
  };

  const handleGoToHero = () => {
    if (!game) return;
    const loc = WORLD21_LOCATION_BY_ID[game.locationId];
    if (!loc) return;
    setMapRegion(loc.region as WorldRegionId);
    setMapSelected(loc.id);
  };

  const handleOpenLore = (from: 'location' | 'map') => {
    setLoreReturn(from);
    setError(null);
    setScreen('lore');
  };

  const handleCloseLore = () => setScreen(loreReturn);

  const handleBootReset = async () => {
    try {
      await repository.resetWorld();
      window.location.reload();
    } catch (e) {
      setConfirmBootReset(false);
      setBootError(e instanceof Error ? e.message : 'Не удалось сбросить профиль #21. Исходные данные не изменены.');
    }
  };

  const handleRestoreV3 = async () => {
    setRestoreError(null);
    try {
      await repository.restoreV3FromBackup();
      window.location.reload();
    } catch (e) {
      setConfirmRestore(false);
      setRestoreError(e instanceof Error ? e.message : 'Не удалось восстановить профиль #12.');
    }
  };

  if (!ready) {
    return (
      <div className="loading-screen">
        <div className="loading-mark">✦</div>
        <div>Загрузка трёх земель…</div>
      </div>
    );
  }

  let content: ReactNode = null;

  if (screen === 'boot-error') {
    content = (
      <div className="migration-screen">
        <div className="migration-card">
          <div className="logo">
            <span className="logo-mark">✦</span> URBA <span className="logo-sub">Профиль #21</span>
          </div>
          <h1 className="migration-title">Нужно восстановление</h1>
          <p className="create-lead">{bootError}</p>
          <div className="modal-actions">
            {(bootKind === 'read-error' || bootKind === 'unavailable') && (
              <button type="button" className="btn btn-primary" onClick={handleRetryRead}>
                Повторить чтение
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Перезагрузить
            </button>
            {confirmBootReset ? (
              <>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirmBootReset(false)}>
                  Отмена
                </button>
                <button type="button" className="btn btn-danger" onClick={() => void handleBootReset()}>
                  Точно сбросить #21
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-danger" onClick={() => setConfirmBootReset(true)}>
                Сбросить только профиль #21
              </button>
            )}
          </div>
          <p className="hint-text small">
            Сброс удалит только новый ключ v4. Профиль #12 и резервная копия останутся; при следующем запуске можно
            будет подтвердить перенос заново. Сброс недоступен, пока чтение хранилища не восстановится, либо выполняется
            только по явному подтверждению — автоматически данные не затираются.
          </p>
        </div>
      </div>
    );
  } else if (screen === 'migrate' && migration) {
    content = (
      <MigrationScreen
        report={migration.report}
        heroName={migration.preview.character.name}
        busy={migrating}
        error={migrationError}
        onConfirm={() => void handleMigrationConfirm()}
        onCancel={() => {
          setMigrationError(null);
          setScreen('declined');
        }}
      />
    );
  } else if (screen === 'restore-v3') {
    content = (
      <div className="migration-screen">
        <div className="migration-card">
          <div className="logo">
            <span className="logo-mark">✦</span> URBA <span className="logo-sub">Восстановление профиля #12</span>
          </div>
          <h1 className="migration-title">Профиль #12 повреждён</h1>
          <p className="create-lead">
            Основной ключ <b>urba-save-v3</b> не читается, но найдена резервная копия{' '}
            <b>urba-save-v3-backup</b>, созданная перед прошлым переносом. Её можно вернуть в ключ #12 — это заменит
            повреждённую запись проверенной копией. Профиль #21 при этом не создаётся.
          </p>
          {restoreError && (
            <div className="banner banner-error" role="alert">
              <span>{restoreError}</span>
            </div>
          )}
          <div className="modal-actions">
            {confirmRestore ? (
              <>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirmRestore(false)}>
                  Отмена
                </button>
                <button type="button" className="btn btn-primary" onClick={() => void handleRestoreV3()}>
                  Подтвердить восстановление #12
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-primary" onClick={() => setConfirmRestore(true)}>
                  Восстановить #12 из копии
                </button>
              </>
            )}
          </div>
          {!confirmRestore && (
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => {
                setCreateNotice('Профиль #12 не изменён: повреждённый ключ и резервная копия остались на месте. Можно начать нового героя #21.');
                setScreen('create');
              }}
            >
              Начать нового героя #21, не трогая #12
            </button>
          )}
          <p className="hint-text small">
            После восстановления страница перезагрузится и покажет обычный предпросмотр переноса. Если решите не
            восстанавливать, вернуться к прежней сборке #12 можно с резервной копией вручную.
          </p>
        </div>
      </div>
    );
  } else if (screen === 'declined') {
    content = (
      <div className="migration-screen">
        <div className="migration-card">
          <div className="logo">
            <span className="logo-mark">✦</span> URBA <span className="logo-sub">Перенос отменён</span>
          </div>
          <h1 className="migration-title">Профиль #12 не изменён</h1>
          <p className="create-lead">
            В хранилище ничего не записано. Вы можете вернуться в прежнюю сборку #12 или повторить перенос в мир трёх
            карт. Новый герой создаётся только под отдельным ключом v4 и не затрагивает профиль #12.
          </p>
          <div className="modal-actions">
            <button type="button" className="btn btn-primary" onClick={() => setScreen('migrate')}>
              Повторить перенос
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setScreen('create')}>
              Начать нового героя в #21
            </button>
          </div>
        </div>
      </div>
    );
  } else if (screen === 'create' || !game) {
    content = (
      <CreateScreen
        mode="world"
        notice={createNotice}
        onCreated={handleCreated}
        onReset={() => void handleReset()}
        hasSave={false}
        saveError={error}
      />
    );
  } else if (screen === 'battle' && battle) {
    content = (
      <BattleScreen
        battle={battle}
        game={game}
        summary={summary}
        onTurn={handleTurn}
        onClose={handleLeaveBattle}
        onUseItem={handleUseItem}
        onZoneChange={handleZoneChange}
        onDismissTutorial={handleDismissTutorial}
        defeatInDungeon={battleSource === 'dungeon' && Boolean(game.dungeon)}
      />
    );
  } else if (screen === 'inventory') {
    content = (
      <InventoryScreen
        game={game}
        onChange={(next) => {
          void commit(next);
        }}
        onBack={() => setScreen('location')}
      />
    );
  } else if (screen === 'lore') {
    content = <LoreScreen onClose={handleCloseLore} />;
  } else if (screen === 'dungeon' && game.dungeon) {
    const legacy = game.dungeon.rules !== 'v4';
    content = legacy ? (
      <DungeonScreen
        game={game}
        banner={banner}
        error={error}
        onDismissBanner={() => setBanner(null)}
        onClearError={() => setError(null)}
        onChange={(next) => {
          void commit(next);
        }}
        onStartBattle={handleLegacyDungeonBattle}
        onExit={() => void handleDungeonExit()}
        onCompleted={() => handleDungeonCompleted('Псионик-Владыка')}
      />
    ) : (
      <WorldDungeon
        game={game}
        banner={banner}
        error={error}
        onChange={commit}
        onStartBattle={handleStartWorldDungeonBattle}
        onExit={() => void handleDungeonExit()}
        onCompleted={handleDungeonCompleted}
        onDismissBanner={() => setBanner(null)}
        onClearError={() => setError(null)}
      />
    );
  } else if (screen === 'map') {
    content = (
      <WorldMap
        game={game}
        region={mapRegion}
        selectedId={mapSelected || game.locationId}
        banner={banner}
        error={error}
        onSelect={(id) => {
          setMapSelected(id);
          setError(null);
        }}
        onRegion={handleMapRegion}
        onTravel={(id) => void handleTravel(id)}
        onGoToHero={handleGoToHero}
        onBack={() => setScreen('location')}
        onOpenInventory={() => setScreen('inventory')}
        onOpenLore={() => handleOpenLore('map')}
        onDismissBanner={() => setBanner(null)}
        onClearError={() => setError(null)}
      />
    );
  } else if (screen === 'npc' && activeNpcId && WORLD21_NPC_BY_ID[activeNpcId]) {
    content = (
      <WorldNpc
        key={activeNpcId}
        game={game}
        npcId={activeNpcId}
        initialTab={activeNpcTab}
        onChange={commit}
        onBack={handleCloseNpc}
      />
    );
  } else {
    content = (
      <WorldLocation
        game={game}
        banner={banner}
        error={error}
        onChange={commit}
        onStartEncounter={handleStartEncounter}
        onEnterDungeon={(id) => void handleEnterDungeon(id)}
        onTravel={(id) => void handleTravel(id)}
        onTalkNpc={(npcId, tab) => void handleTalkNpc(npcId, tab)}
        onOpenMap={handleOpenMap}
        onOpenInventory={() => setScreen('inventory')}
        onOpenLore={() => handleOpenLore('location')}
        onToggleSound={handleToggleSound}
        onReset={() => void handleReset()}
        onDismissBanner={() => setBanner(null)}
        onClearError={() => setError(null)}
      />
    );
  }

  const inlineError = screen === 'location' || screen === 'map' || screen === 'dungeon';
  return (
    <>
      {content}
      {error && !inlineError && (
        <div className="banner banner-error app-error-toast" role="alert">
          <span>{error}</span>
          <button type="button" className="banner-close" aria-label="Закрыть уведомление" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}
      {toast && (
        <div className="banner app-pending-toast" role="status">
          <span>{toast}</span>
          <button type="button" className="banner-close" aria-label="Закрыть уведомление" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      )}
    </>
  );
}

function travelSecondsText(state: GameState): string {
  if (!state.travel) return '0 с';
  return `${Math.max(1, Math.round((state.travel.endsAt - state.travel.startedAt) / 1000))} с`;
}
