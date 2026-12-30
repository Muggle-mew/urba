// StageAGameRepository — новый профиль #12 (схема v3) под отдельным ключом.
// Старый ключ urba-save не читается и не изменяется: он остаётся для отката на прежнюю версию.
import { SAVE_KEY, STAGE_A_SAVE_KEY, STAGE_A_SAVE_VERSION } from '@urba/shared';
import type { GameRepository, GameState } from '@urba/shared';
import { migrate, validateStageASave } from '@urba/engine';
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

export class StageAGameRepository implements GameRepository {
  private readonly key: string;
  private readonly getStorage: () => Storage | null;

  constructor(key: string = STAGE_A_SAVE_KEY, getStorage: () => Storage | null = browserStorage) {
    this.key = key;
    this.getStorage = getStorage;
  }

  async load(): Promise<GameState | null> {
    const st = this.getStorage();
    if (!st) return null;
    let text: string | null;
    try {
      text = st.getItem(this.key);
    } catch (e) {
      console.warn('Не удалось прочитать сохранение новой версии:', e);
      return null;
    }
    if (!text) return null;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      console.warn('Повреждённое сохранение новой версии:', e);
      return null;
    }
    // Никакой миграции v1/v2: чужой формат в новом ключе отклоняется.
    if (!validateStageASave(raw)) {
      console.warn('Сохранение новой версии несовместимо или повреждено.');
      return null;
    }
    return raw;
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

  /** Сбрасывает только новый профиль; старая запись для отката остаётся на месте. */
  async reset(): Promise<void> {
    const st = this.getStorage();
    if (!st) return;
    try {
      st.removeItem(this.key);
    } catch (e) {
      console.warn('Не удалось сбросить сохранение новой версии:', e);
    }
  }
}
