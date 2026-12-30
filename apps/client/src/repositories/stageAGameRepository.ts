// StageAGameRepository — новый профиль #12 (схема v3) под отдельным ключом.
// Старый ключ urba-save не читается и не изменяется: он остаётся для отката на прежнюю версию.
import { SAVE_KEY, STAGE_A_SAVE_KEY, STAGE_A_SAVE_VERSION } from '@urba/shared';
import type { GameRepository, GameState } from '@urba/shared';
import { migrate, normalizeStageASave, type StageASaveProblem } from '@urba/engine';
import { browserStorage } from './localGameRepository';

/**
 * Есть ли читаемое сохранение прежней версии (v1/v2) — повод показать предупреждение.
 * Повреждённая строка или чужой формат в старом ключе не считаются «прежним героем».
 */
export function hasLegacySave(getStorage: () => Storage | null = browserStorage): boolean {
  const st = getStorage();
  if (!st) return false;
  try {
    const text = st.getItem(SAVE_KEY);
    if (!text) return false;
    return migrate(JSON.parse(text)) !== null;
  } catch {
    return false;
  }
}

/**
 * Результат осмотра нового профиля. App обязан различать эти случаи:
 * отсутствие записи (можно создавать героя), ошибку доступа (нельзя писать поверх
 * исходника, нужен экран восстановления) и повреждение/несовместимость (тоже
 * восстановление, исходник не затирается).
 */
export type StageASaveInspection =
  | { status: 'ready'; state: GameState; normalized: boolean }
  | { status: 'empty' }
  | { status: 'corrupt'; problem: StageASaveProblem }
  | { status: 'read-error'; error: unknown }
  | { status: 'unavailable' };

export class StageAGameRepository implements GameRepository {
  private readonly key: string;
  private readonly getStorage: () => Storage | null;

  constructor(key: string = STAGE_A_SAVE_KEY, getStorage: () => Storage | null = browserStorage) {
    this.key = key;
    this.getStorage = getStorage;
  }

  /**
   * Осмотр записи без права записи. `getItem`, бросивший исключение, — это read-error,
   * а не «профиля нет»: иначе App открыл бы создание поверх существующего героя.
   */
  async inspect(): Promise<StageASaveInspection> {
    const st = this.getStorage();
    if (!st) return { status: 'unavailable' };
    let text: string | null;
    try {
      text = st.getItem(this.key);
    } catch (e) {
      console.warn('Не удалось прочитать сохранение новой версии:', e);
      return { status: 'read-error', error: e };
    }
    if (text === null) return { status: 'empty' };
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      console.warn('Повреждённое сохранение новой версии:', e);
      return { status: 'corrupt', problem: 'json' };
    }
    // Никакой миграции v1/v2: чужой формат в новом ключе отклоняется.
    const result = normalizeStageASave(raw);
    if (!result.ok) {
      console.warn('Сохранение новой версии несовместимо или повреждено.');
      return { status: 'corrupt', problem: result.problem };
    }
    return { status: 'ready', state: result.state, normalized: result.normalized };
  }

  /**
   * Совместимый API: готовый герой или null. Для решения «создавать / восстанавливать»
   * App использует inspect(): null здесь не означает отсутствие записи.
   */
  async load(): Promise<GameState | null> {
    const res = await this.inspect();
    return res.status === 'ready' ? res.state : null;
  }

  /** Ошибка записи должна быть видна интерфейсу: не глотаем исключение. */
  async save(state: GameState): Promise<void> {
    const st = this.getStorage();
    if (!st) throw new Error('Хранилище браузера недоступно — прогресс не сохранится.');
    const payload: GameState = { ...state, version: STAGE_A_SAVE_VERSION, savedAt: Date.now() };
    try {
      st.setItem(this.key, JSON.stringify(payload));
    } catch (e) {
      console.warn('Не удалось сохранить игру:', e);
      throw new Error('Не удалось сохранить игру в браузере. Проверьте доступ к хранилищу.');
    }
  }

  /**
   * Сбрасывает только новый профиль; старая запись для отката остаётся на месте.
   * Отказ removeItem (или нечитаемая проверка удаления) — ошибка: App не должен
   * открывать создание, пока ключ v3 не удалён.
   */
  async reset(): Promise<void> {
    const st = this.getStorage();
    if (!st) return;
    try {
      st.removeItem(this.key);
    } catch (e) {
      console.warn('Не удалось сбросить сохранение новой версии:', e);
      throw new Error('Не удалось сбросить профиль: хранилище браузера не приняло удаление.');
    }
    // Удаление считаем успешным только после проверки: removeItem может не бросить ошибку,
    // но фактически не удалить запись (поведение расширений/приватного режима).
    let remaining: string | null;
    try {
      remaining = st.getItem(this.key);
    } catch (e) {
      console.warn('Не удалось проверить сброс сохранения новой версии:', e);
      throw new Error('Не удалось проверить сброс профиля: хранилище браузера недоступно для чтения.');
    }
    if (remaining !== null) {
      throw new Error('Профиль не удалось сбросить: запись всё ещё в хранилище.');
    }
  }
}
