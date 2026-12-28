// RemoteGameRepository — заглушка будущего серверного хранилища. Ничего не реализует (этап A).
import { NotImplementedError } from '@urba/shared';
import type { GameRepository, GameState } from '@urba/shared';

export class RemoteGameRepository implements GameRepository {
  private readonly endpoint: string;

  constructor(endpoint: string = '') {
    this.endpoint = endpoint;
  }

  get url(): string {
    return this.endpoint;
  }

  load(): Promise<GameState | null> {
    throw new NotImplementedError('RemoteGameRepository.load');
  }

  save(_state: GameState): Promise<void> {
    void _state;
    throw new NotImplementedError('RemoteGameRepository.save');
  }

  reset(): Promise<void> {
    throw new NotImplementedError('RemoteGameRepository.reset');
  }
}
