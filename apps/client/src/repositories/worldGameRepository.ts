// #21: профиль v4 (urba-save-v4). Старый профиль #12 (urba-save-v3) не изменяется:
// он источник подтверждённого переноса и остаётся для отката на прежнюю сборку.
import {
  STAGE_A_SAVE_KEY,
  WORLD_MIGRATION_BACKUP_KEY,
  WORLD_SAVE_KEY,
  WORLD_SAVE_VERSION,
} from '@urba/shared';
import type { GameState } from '@urba/shared';
import { migrateV3ToV4, normalizeStageASave, normalizeWorldSave, validateStageASave, validateWorldSave } from '@urba/engine';
import type { WorldMigrationReport } from '@urba/engine';
import { browserStorage } from './localGameRepository';

export type WorldInspectResult =
  | { kind: 'ready'; state: GameState }
  | {
      kind: 'migrate';
      /** Состояние v4, полученное в памяти для предпросмотра; в хранилище ещё не записано. */
      preview: GameState;
      report: WorldMigrationReport;
      /** Точный текст v3 на момент предпросмотра: при подтверждении сверяется побайтно. */
      v3Text: string;
    }
  | { kind: 'empty' }
  | { kind: 'corrupt-v3'; canRestoreBackup: boolean }
  | { kind: 'corrupt-v4' }
  /** Доступ к хранилищу отклонён при чтении: это не отсутствие профиля. */
  | { kind: 'read-error' }
  | { kind: 'unavailable' };

type ReadResult = { ok: true; value: string | null } | { ok: false };

function readText(storage: Storage, key: string): ReadResult {
  try {
    return { ok: true, value: storage.getItem(key) };
  } catch {
    return { ok: false };
  }
}

/**
 * Читает только профиль #21, если он есть. При его отсутствии и корректном v3 готовит
 * предпросмотр переноса, ничего не записывая. Повреждённый v4 не заменяется импортом v3.
 */
export function inspectWorldStorage(
  getStorage: () => Storage | null = browserStorage,
  now: number = Date.now(),
): WorldInspectResult {
  const storage = getStorage();
  if (!storage) return { kind: 'unavailable' };

  const v4Read = readText(storage, WORLD_SAVE_KEY);
  if (!v4Read.ok) return { kind: 'read-error' };
  const v4Text = v4Read.value;
  if (v4Text !== null) {
    try {
      const raw: unknown = JSON.parse(v4Text);
      const normalized = normalizeWorldSave(raw);
      if (normalized) return { kind: 'ready', state: normalized };
    } catch {
      // повреждённый v4: не импортируем v3 поверх нового прогресса
    }
    return { kind: 'corrupt-v4' };
  }

  const v3Read = readText(storage, STAGE_A_SAVE_KEY);
  if (!v3Read.ok) return { kind: 'read-error' };
  const v3Text = v3Read.value;
  if (v3Text === null) return { kind: 'empty' };
  let rawV3: unknown;
  try {
    rawV3 = JSON.parse(v3Text);
  } catch {
    return corruptV3(storage);
  }
  // Нормализуем только безопасные поля (settings, loadout боя); исходный текст v3
  // остаётся неприкосновенным и сверяется побайтно при подтверждении переноса.
  const normalizedV3 = normalizeStageASave(rawV3);
  if (!normalizedV3) return corruptV3(storage);
  const result = migrateV3ToV4(normalizedV3, now);
  if (!result.state || !result.report) return corruptV3(storage);
  return { kind: 'migrate', preview: result.state, report: result.report, v3Text };
}

/** Повреждён v3: сообщаем, есть ли валидная резервная копия для восстановления. */
function corruptV3(storage: Storage): WorldInspectResult {
  const backupRead = readText(storage, WORLD_MIGRATION_BACKUP_KEY);
  if (!backupRead.ok || backupRead.value === null) return { kind: 'corrupt-v3', canRestoreBackup: false };
  const backup = backupRead.value;
  try {
    const raw: unknown = JSON.parse(backup);
    return { kind: 'corrupt-v3', canRestoreBackup: validateStageASave(raw) };
  } catch {
    return { kind: 'corrupt-v3', canRestoreBackup: false };
  }
}

export class WorldGameRepository {
  private readonly getStorage: () => Storage | null;

  constructor(getStorage: () => Storage | null = browserStorage) {
    this.getStorage = getStorage;
  }

  inspect(now: number = Date.now()): WorldInspectResult {
    return inspectWorldStorage(this.getStorage, now);
  }

  /** Сохраняет только v4; ошибка записи должна быть видна интерфейсу. */
  async save(state: GameState): Promise<void> {
    const storage = this.getStorage();
    if (!storage) throw new Error('Хранилище браузера недоступно — прогресс не сохранится.');
    const payload: GameState = { ...state, version: WORLD_SAVE_VERSION, savedAt: Date.now() };
    if (!validateWorldSave(payload)) throw new Error('Состояние не прошло проверку схемы v4 — запись отменена.');
    try {
      storage.setItem(WORLD_SAVE_KEY, JSON.stringify(payload));
    } catch (e) {
      console.warn('Не удалось сохранить игру v4:', e);
      throw new Error('Не удалось сохранить игру в браузере. Проверьте доступ к хранилищу.');
    }
  }

  /**
   * Подтверждённый перенос v3→v4: проверяет, что источник не изменился и нового профиля нет,
   * делает точную резервную копию v3, перечитывает её, записывает v4 и проверяет запись.
   * При любой ошибке v4 не остаётся; исходный v3 не изменяется.
   */
  async migrate(v3Text: string, now: number = Date.now()): Promise<GameState> {
    const storage = this.getStorage();
    if (!storage) throw new Error('Хранилище браузера недоступно — перенос невозможен.');

    const existingV4Read = readText(storage, WORLD_SAVE_KEY);
    if (!existingV4Read.ok) throw new Error('Не удалось прочитать хранилище. Перенос отменён, данные не изменены.');
    if (existingV4Read.value !== null) throw new Error('Профиль #21 уже существует. Обновите страницу — импорт v3 поверх него не выполняется.');
    const currentV3Read = readText(storage, STAGE_A_SAVE_KEY);
    if (!currentV3Read.ok) throw new Error('Не удалось прочитать профиль #12. Перенос отменён, данные не изменены.');
    const currentV3 = currentV3Read.value;
    if (currentV3 === null) throw new Error('Профиль #12 не найден — переносить нечего.');
    if (currentV3 !== v3Text) throw new Error('Профиль #12 изменился после предпросмотра. Обновите страницу и проверьте перенос заново.');

    const rawV3: unknown = JSON.parse(currentV3);
    const normalizedV3 = normalizeStageASave(rawV3);
    if (!normalizedV3) throw new Error('Профиль #12 не прошёл проверку.');

    // 1. Точная резервная копия и сверка байтов.
    try {
      storage.setItem(WORLD_MIGRATION_BACKUP_KEY, currentV3);
    } catch (e) {
      console.warn('Не удалось создать резервную копию v3:', e);
      throw new Error('Не удалось создать резервную копию профиля #12. Перенос отменён, исходные данные не изменены.');
    }
    const backupRead = readText(storage, WORLD_MIGRATION_BACKUP_KEY);
    if (!backupRead.ok || backupRead.value !== currentV3) {
      throw new Error('Резервная копия профиля #12 не совпала с оригиналом. Перенос отменён.');
    }

    // 2. Преобразование в памяти и проверка v4 до записи.
    const result = migrateV3ToV4(normalizedV3, now);
    if (!result.state || !result.report) throw new Error(result.error ?? 'Не удалось преобразовать профиль #12.');
    if (!validateWorldSave(result.state)) throw new Error('Результат переноса не прошёл проверку схемы v4. Запись отменена.');
    const payload: GameState = { ...result.state, version: WORLD_SAVE_VERSION, savedAt: now };

    // 3. Запись и перечитывание. При сбое убираем только что созданный v4; v3 и резервная копия целы.
    try {
      storage.setItem(WORLD_SAVE_KEY, JSON.stringify(payload));
      const readBackText = storage.getItem(WORLD_SAVE_KEY);
      if (readBackText === null) throw new Error('запись v4 не читается');
      const readBack: unknown = JSON.parse(readBackText);
      if (!validateWorldSave(readBack)) throw new Error('запись v4 не прошла проверку');
    } catch (e) {
      console.warn('Не удалось записать или проверить профиль v4:', e);
      try {
        storage.removeItem(WORLD_SAVE_KEY);
      } catch {
        // если удалить не удалось, не маскируем исходную ошибку
      }
      throw new Error('Не удалось сохранить перенесённый профиль. Профиль #12 не изменён; повторите попытку.');
    }

    // 4. Повторная сверка источника: v3 не должен был измениться.
    const afterV3Read = readText(storage, STAGE_A_SAVE_KEY);
    if (!afterV3Read.ok || afterV3Read.value !== currentV3) {
      // Не оставляем v4, собранный из уже устаревшего источника: иначе следующий запуск
      // прочитал бы его как основной профиль. Резервная копия и текущий v3 остаются.
      try {
        storage.removeItem(WORLD_SAVE_KEY);
      } catch {
        // исходная ошибка важнее
      }
      throw new Error('Профиль #12 изменился во время переноса. Проверьте данные перед продолжением.');
    }
    return payload;
  }

  /** Сбрасывает только v4. Профиль #12 и резервная копия остаются для отката. */
  async resetWorld(): Promise<void> {
    const storage = this.getStorage();
    if (!storage) throw new Error('Хранилище браузера недоступно — профиль #21 не сброшен.');
    try {
      storage.removeItem(WORLD_SAVE_KEY);
    } catch (e) {
      console.warn('Не удалось сбросить профиль v4:', e);
      throw new Error('Не удалось сбросить профиль #21: браузер отклонил удаление. Профиль не изменён.');
    }
  }

  /**
   * Восстановление повреждённого v3 из резервной копии (только по явному подтверждению).
   * Не выполняется, если есть v4; копия должна быть валидным v3; запись сверяется байтами.
   */
  async restoreV3FromBackup(): Promise<void> {
    const storage = this.getStorage();
    if (!storage) throw new Error('Хранилище браузера недоступно — восстановление невозможно.');
    const existing = readText(storage, WORLD_SAVE_KEY);
    if (!existing.ok) throw new Error('Не удалось прочитать хранилище — восстановление отменено.');
    if (existing.value !== null) {
      throw new Error('Профиль #21 уже существует: восстанавливать v3 поверх него нельзя.');
    }
    const backupRead = readText(storage, WORLD_MIGRATION_BACKUP_KEY);
    if (!backupRead.ok) throw new Error('Не удалось прочитать резервную копию профиля #12.');
    const backup = backupRead.value;
    if (backup === null) throw new Error('Резервная копия профиля #12 не найдена.');
    let raw: unknown;
    try {
      raw = JSON.parse(backup);
    } catch {
      throw new Error('Резервная копия профиля #12 повреждена и не может быть восстановлена.');
    }
    if (!validateStageASave(raw)) throw new Error('Резервная копия не является подтверждённым профилем v3.');
    try {
      storage.setItem(STAGE_A_SAVE_KEY, backup);
    } catch (e) {
      console.warn('Не удалось восстановить v3 из резервной копии:', e);
      throw new Error('Не удалось записать восстановленный профиль #12. Проверьте доступ к хранилищу.');
    }
    const check = readText(storage, STAGE_A_SAVE_KEY);
    if (!check.ok || check.value !== backup) {
      throw new Error('Восстановленный профиль #12 не совпал с резервной копией.');
    }
  }
}
