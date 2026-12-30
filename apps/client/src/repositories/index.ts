// Выбор реализации GameRepository по конфигу. Клиент работает только через интерфейс.
import type { GameRepository, RepositoryConfig } from '@urba/shared';
import { LocalGameRepository } from './localGameRepository';
import { RemoteGameRepository } from './remoteGameRepository';
import { StageAGameRepository } from './stageAGameRepository';

export { LocalGameRepository } from './localGameRepository';
export { RemoteGameRepository } from './remoteGameRepository';
export { StageAGameRepository, hasLegacySave } from './stageAGameRepository';
export type { StageASaveInspection } from './stageAGameRepository';

/** Профиль этапа A (#12): отдельный ключ, без чтения и переноса старых героев. */
export function createStageAGameRepository(): StageAGameRepository {
  return new StageAGameRepository();
}

export function createGameRepository(config: RepositoryConfig): GameRepository {
  switch (config.kind) {
    case 'local':
      return new LocalGameRepository();
    case 'remote':
      return new RemoteGameRepository(config.endpoint);
  }
}
