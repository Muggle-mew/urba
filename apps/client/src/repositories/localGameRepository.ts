// LocalGameRepository — сохранение в localStorage браузера (текущее поведение прототипа).
import { SAVE_KEY, SAVE_VERSION } from '@urba/shared';
import type { GameRepository, GameState } from '@urba/shared';
import { migrate } from '@urba/engine';

export function browserStorage(): Storage | null {
  try {
    if (typeof globalThis.localStorage === 'undefined') return null;
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export class LocalGameRepository implements GameRepository {
  private readonly key: string;
  private readonly getStorage: () => Storage | null;

  constructor(key: string = SAVE_KEY, getStorage: () => Storage | null = browserStorage) {
    this.key = key;
    this.getStorage = getStorage;
  }

  async load(): Promise<GameState | null> {
    const st = this.getStorage();
    if (!st) return null;
    let raw: unknown;
    try {
      const text = st.getItem(this.key);
      if (!text) return null;
      raw = JSON.parse(text);
    } catch (e) {
      console.warn('Повреждённое сохранение, сброшено:', e);
      return null;
    }
    const migrated = migrate(raw);
    if (!migrated) {
      console.warn('Сохранение несовместимо или повреждено — начата новая игра.');
      return null;
    }
    return migrated;
  }

  async save(state: GameState): Promise<void> {
    const st = this.getStorage();
    if (!st) return;
    try {
      const payload: GameState = { ...state, version: SAVE_VERSION, savedAt: Date.now() };
      st.setItem(this.key, JSON.stringify(payload));
    } catch (e) {
      console.warn('Не удалось сохранить игру:', e);
    }
  }

  async reset(): Promise<void> {
    const st = this.getStorage();
    if (!st) return;
    try {
      st.removeItem(this.key);
    } catch (e) {
      console.warn('Не удалось сбросить сохранение:', e);
    }
  }
}
