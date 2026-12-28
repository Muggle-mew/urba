// Контракт хранилища игры (GameRepository) и конфигурация выбора реализации.
// Клиент работает только через этот интерфейс; выбор Local/Remote — по конфигу.
import type { GameState } from './types';

export interface GameRepository {
  /** Загрузить сохранение; null — сохранения нет или оно несовместимо. */
  load(): Promise<GameState | null>;
  /** Сохранить состояние (реализация сама проставляет версию/метку времени при необходимости). */
  save(state: GameState): Promise<void>;
  /** Полностью удалить сохранение. */
  reset(): Promise<void>;
}

export type RepositoryConfig =
  | { kind: 'local' }
  | { kind: 'remote'; endpoint: string };

/** Имя класса-заглушки для удалённого репозитория и мультиплеерных сервисов. */
export type RepositoryKind = RepositoryConfig['kind'];
