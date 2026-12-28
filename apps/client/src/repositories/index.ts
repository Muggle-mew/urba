// Выбор реализации GameRepository по конфигу. Клиент работает только через интерфейс.
import type { GameRepository, RepositoryConfig } from '@urba/shared';
import { LocalGameRepository } from './localGameRepository';
import { RemoteGameRepository } from './remoteGameRepository';

export { LocalGameRepository } from './localGameRepository';
export { RemoteGameRepository } from './remoteGameRepository';

export function createGameRepository(config: RepositoryConfig): GameRepository {
  switch (config.kind) {
    case 'local':
      return new LocalGameRepository();
    case 'remote':
      return new RemoteGameRepository(config.endpoint);
  }
}
