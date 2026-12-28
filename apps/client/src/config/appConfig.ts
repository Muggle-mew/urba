// Конфигурация клиента. Реализация хранилища выбирается здесь; пока всегда Local.
import type { RepositoryConfig } from '@urba/shared';

export interface AppConfig {
  repository: RepositoryConfig;
  /** Флаг будущего мультиплеера: на этапе A всегда false, серверные функции — заглушки. */
  features: {
    multiplayer: boolean;
  };
}

export const APP_CONFIG: AppConfig = {
  repository: { kind: 'local' },
  features: { multiplayer: false },
};
