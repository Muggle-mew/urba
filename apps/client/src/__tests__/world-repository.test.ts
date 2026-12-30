// #21: профиль v4 и подтверждённый перенос v3→v4 на уровне хранилища.
// Проверяем, что старый ключ не изменяется, резервная копия точна, а v4 пишется только после проверок.
import { describe, expect, it } from 'vitest';
import {
  STAGE_A_SAVE_KEY,
  WORLD_MIGRATION_BACKUP_KEY,
  WORLD_SAVE_KEY,
  WORLD_SAVE_VERSION,
  worldExpForLevel,
} from '@urba/shared';
import type { GameState } from '@urba/shared';
import { createStageAInitialState, expForLevel, validateWorldSave } from '@urba/engine';
import { WorldGameRepository, inspectWorldStorage } from '../repositories/worldGameRepository';

class MemoryStorage {
  private data = new Map<string, string>();
  failSetKey: string | null = null;
  failSetCount = 0;
  afterSet: ((key: string) => void) | null = null;

  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    if (this.failSetKey === key && this.failSetCount > 0) {
      this.failSetCount -= 1;
      throw new Error('QuotaExceededError');
    }
    this.data.set(key, String(value));
    this.afterSet?.(key);
  }
  raw(key: string): string | null {
    return this.getItem(key);
  }
}

function v3State(overrides: Partial<GameState> = {}): GameState {
  const base = createStageAInitialState('Илья', 0, 1_000);
  return {
    ...base,
    version: 3,
    locationId: 'loc_dead_forest',
    character: { ...base.character, level: 12, exp: 500 },
    ...overrides,
  };
}

function setup(v3: GameState = v3State()) {
  const storage = new MemoryStorage();
  const v3Text = JSON.stringify(v3);
  storage.setItem(STAGE_A_SAVE_KEY, v3Text);
  const repo = new WorldGameRepository(() => storage as unknown as Storage);
  return { storage, v3Text, repo };
}

describe('#21 · хранилище v4', () => {
  it('пустое хранилище: нового профиля и v3 нет', () => {
    const storage = new MemoryStorage();
    expect(inspectWorldStorage(() => storage as unknown as Storage, 100)).toEqual({ kind: 'empty' });
  });

  it('предпросмотр v3 ничего не пишет и показывает будущую точку, допуски и опыт', () => {
    const { storage, v3Text, repo } = setup();
    const res = repo.inspect(5_000);
    expect(res.kind).toBe('migrate');
    if (res.kind !== 'migrate') return;
    expect(res.v3Text).toBe(v3Text);
    expect(res.report.fromLocationId).toBe('loc_dead_forest');
    expect(res.report.toLocationId).toBe('loc_dead_forest');
    expect(res.report.permits).toEqual([]);
    expect(res.report.expBefore).toBe(500);
    // Остаток пересчитывается в новую шкалу: на 12-м уровне новый порог больше старого, поэтому 500 → 605.
    expect(res.report.expAfter).toBe(Math.floor((500 * worldExpForLevel(12)) / expForLevel(12)));
    expect(res.preview.version).toBe(4);
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBe(v3Text);
    expect(storage.getItem(WORLD_SAVE_KEY)).toBeNull();
    expect(storage.getItem(WORLD_MIGRATION_BACKUP_KEY)).toBeNull();
  });

  it('подтверждённый перенос: точная резервная копия, v4 проверяется, v3 не изменён', async () => {
    const { storage, v3Text, repo } = setup();
    const inspected = repo.inspect(5_000);
    if (inspected.kind !== 'migrate') throw new Error('ожидался предпросмотр');
    const state = await repo.migrate(inspected.v3Text, 6_000);
    expect(state.version).toBe(WORLD_SAVE_VERSION);
    expect(validateWorldSave(state)).toBe(true);
    expect(state.migration?.sourceVersion).toBe(3);
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBe(v3Text);
    expect(storage.getItem(WORLD_MIGRATION_BACKUP_KEY)).toBe(v3Text);
    const stored = JSON.parse(storage.getItem(WORLD_SAVE_KEY) as string) as GameState;
    expect(stored.version).toBe(4);
    expect(stored.savedAt).toBe(6_000);
    expect(stored.world?.visited).toEqual(['loc_dead_forest']);
    expect(repo.inspect(7_000).kind).toBe('ready');
  });

  it('v4 существует: читается только он, v3 не предлагается к импорту', async () => {
    const { storage, repo } = setup();
    const inspected = repo.inspect(5_000);
    if (inspected.kind !== 'migrate') throw new Error('ожидался предпросмотр');
    const migrated = await repo.migrate(inspected.v3Text, 6_000);
    storage.setItem(STAGE_A_SAVE_KEY, JSON.stringify(v3State({ gold: 999 })));
    const loaded = repo.inspect(7_000);
    expect(loaded.kind).toBe('ready');
    if (loaded.kind === 'ready') expect(loaded.state.gold).toBe(migrated.gold);
  });

  it('повреждённый v4 не заменяется импортом v3', () => {
    const { storage, repo } = setup();
    storage.setItem(WORLD_SAVE_KEY, '{"version":4,"битый":true}');
    expect(repo.inspect(5_000).kind).toBe('corrupt-v4');
    expect(storage.getItem(STAGE_A_SAVE_KEY)).not.toBeNull();
  });

  it('v1/v2 и битый JSON в старом ключе не считаются подтверждённым v3', () => {
    const storage = new MemoryStorage();
    storage.setItem(STAGE_A_SAVE_KEY, JSON.stringify({ version: 2, character: {} }));
    expect(inspectWorldStorage(() => storage as unknown as Storage, 100).kind).toBe('corrupt-v3');
    storage.setItem(STAGE_A_SAVE_KEY, '{битый');
    expect(inspectWorldStorage(() => storage as unknown as Storage, 100).kind).toBe('corrupt-v3');
  });

  it('повреждённый v3 с валидной резервной копией предлагает восстановление; копия возвращается байтами', async () => {
    const storage = new MemoryStorage();
    const backup = JSON.stringify(v3State({ gold: 321 }));
    storage.setItem(STAGE_A_SAVE_KEY, '{"version":3,"битый":true}');
    storage.setItem(WORLD_MIGRATION_BACKUP_KEY, backup);
    const repo = new WorldGameRepository(() => storage as unknown as Storage);
    const inspected = repo.inspect(5_000);
    expect(inspected).toEqual({ kind: 'corrupt-v3', canRestoreBackup: true });
    await repo.restoreV3FromBackup();
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBe(backup);
    expect(storage.getItem(WORLD_SAVE_KEY)).toBeNull();
    const after = repo.inspect(6_000);
    expect(after.kind).toBe('migrate');
  });

  it('невалидная резервная копия не предлагается, восстановление отклоняется', async () => {
    const storage = new MemoryStorage();
    storage.setItem(STAGE_A_SAVE_KEY, '{битый');
    storage.setItem(WORLD_MIGRATION_BACKUP_KEY, '{"version":2}');
    const repo = new WorldGameRepository(() => storage as unknown as Storage);
    expect(repo.inspect(5_000)).toEqual({ kind: 'corrupt-v3', canRestoreBackup: false });
    await expect(repo.restoreV3FromBackup()).rejects.toThrow(/не является подтверждённым/i);
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBe('{битый');
  });

  it('восстановление v3 не выполняется поверх существующего v4', async () => {
    const { storage, repo } = setup();
    const inspected = repo.inspect(5_000);
    if (inspected.kind !== 'migrate') throw new Error('ожидался предпросмотр');
    const migrated = await repo.migrate(inspected.v3Text, 6_000);
    await expect(repo.restoreV3FromBackup()).rejects.toThrow(/уже существует/i);
    const stored = JSON.parse(storage.getItem(WORLD_SAVE_KEY) as string) as GameState;
    expect(stored.character.name).toBe(migrated.character.name);
  });

  it('если v4 уже есть, подтверждение не пишет поверх него и не трогает v3/резервную копию', async () => {
    const { storage, v3Text, repo } = setup();
    const inspected = repo.inspect(5_000);
    if (inspected.kind !== 'migrate') throw new Error('ожидался предпросмотр');
    storage.setItem(WORLD_SAVE_KEY, '{"existing":true}');
    await expect(repo.migrate(inspected.v3Text, 6_000)).rejects.toThrow(/уже существует/i);
    expect(storage.getItem(WORLD_SAVE_KEY)).toBe('{"existing":true}');
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBe(v3Text);
    expect(storage.getItem(WORLD_MIGRATION_BACKUP_KEY)).toBeNull();
  });

  it('если v3 изменился после предпросмотра — отказ до резервной копии и записи', async () => {
    const { storage, repo } = setup();
    const inspected = repo.inspect(5_000);
    if (inspected.kind !== 'migrate') throw new Error('ожидался предпросмотр');
    const changed = JSON.stringify(v3State({ gold: 777 }));
    storage.setItem(STAGE_A_SAVE_KEY, changed);
    await expect(repo.migrate(inspected.v3Text, 6_000)).rejects.toThrow(/изменился/i);
    expect(storage.getItem(WORLD_SAVE_KEY)).toBeNull();
    expect(storage.getItem(WORLD_MIGRATION_BACKUP_KEY)).toBeNull();
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBe(changed);
  });

  it('ошибка резервной копии (квота) отменяет перенос: v4 не создаётся, v3 цел', async () => {
    const { storage, v3Text, repo } = setup();
    const inspected = repo.inspect(5_000);
    if (inspected.kind !== 'migrate') throw new Error('ожидался предпросмотр');
    storage.failSetKey = WORLD_MIGRATION_BACKUP_KEY;
    storage.failSetCount = 1;
    await expect(repo.migrate(inspected.v3Text, 6_000)).rejects.toThrow(/резервную копию/i);
    expect(storage.getItem(WORLD_SAVE_KEY)).toBeNull();
    expect(storage.getItem(WORLD_MIGRATION_BACKUP_KEY)).toBeNull();
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBe(v3Text);
  });

  it('ошибка записи v4 (квота) откатывает только v4; резервная копия и v3 целы', async () => {
    const { storage, v3Text, repo } = setup();
    const inspected = repo.inspect(5_000);
    if (inspected.kind !== 'migrate') throw new Error('ожидался предпросмотр');
    storage.failSetKey = WORLD_SAVE_KEY;
    storage.failSetCount = 1;
    await expect(repo.migrate(inspected.v3Text, 6_000)).rejects.toThrow(/Не удалось сохранить перенесённый профиль/i);
    expect(storage.getItem(WORLD_SAVE_KEY)).toBeNull();
    expect(storage.getItem(WORLD_MIGRATION_BACKUP_KEY)).toBe(v3Text);
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBe(v3Text);
  });

  it('если v3 изменился во время записи v4 — v4 удаляется, резервная копия остаётся', async () => {
    const { storage, v3Text, repo } = setup();
    const inspected = repo.inspect(5_000);
    if (inspected.kind !== 'migrate') throw new Error('ожидался предпросмотр');
    const changed = JSON.stringify(v3State({ gold: 313 }));
    storage.afterSet = (key) => {
      if (key === WORLD_SAVE_KEY && storage.getItem(STAGE_A_SAVE_KEY) === v3Text) {
        storage.setItem(STAGE_A_SAVE_KEY, changed);
      }
    };
    await expect(repo.migrate(inspected.v3Text, 6_000)).rejects.toThrow(/изменился во время/i);
    expect(storage.getItem(WORLD_SAVE_KEY)).toBeNull();
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBe(changed);
    expect(storage.getItem(WORLD_MIGRATION_BACKUP_KEY)).toBe(v3Text);
  });

  it('сохранение v4 проверяет схему и ставит версию/время', async () => {
    const { storage, repo } = setup();
    const inspected = repo.inspect(5_000);
    if (inspected.kind !== 'migrate') throw new Error('ожидался предпросмотр');
    const state = await repo.migrate(inspected.v3Text, 6_000);
    await repo.save({ ...state, gold: 123 });
    const stored = JSON.parse(storage.getItem(WORLD_SAVE_KEY) as string) as GameState;
    expect(stored.version).toBe(4);
    expect(stored.gold).toBe(123);
    expect(typeof stored.savedAt).toBe('number');
  });

  it('сброс удаляет только v4; v3 и резервная копия остаются', async () => {
    const { storage, v3Text, repo } = setup();
    const inspected = repo.inspect(5_000);
    if (inspected.kind !== 'migrate') throw new Error('ожидался предпросмотр');
    await repo.migrate(inspected.v3Text, 6_000);
    await repo.resetWorld();
    expect(storage.getItem(WORLD_SAVE_KEY)).toBeNull();
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBe(v3Text);
    expect(storage.getItem(WORLD_MIGRATION_BACKUP_KEY)).toBe(v3Text);
  });

  it('без хранилища: предпросмотр unavailable, сохранение сообщает об ошибке', async () => {
    expect(inspectWorldStorage(() => null, 100)).toEqual({ kind: 'unavailable' });
    const repo = new WorldGameRepository(() => null);
    const state = createStageAInitialState('Илья', 0, 1_000);
    await expect(repo.save({ ...state, version: 4 } as GameState)).rejects.toThrow(/недоступно/i);
  });
});
