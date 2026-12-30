// #12, PR3. Новый профиль под отдельным ключом: старые герои не переносятся и не меняются.
import { describe, expect, it } from 'vitest';
import { SAVE_KEY, STAGE_A_SAVE_KEY, STAGE_A_SAVE_VERSION } from '@urba/shared';
import { createInitialState, createStageAInitialState, validateStageASave } from '@urba/engine';
import { LocalGameRepository } from '../repositories/localGameRepository';
import {
  StageAGameRepository,
  hasLegacySave,
} from '../repositories/stageAGameRepository';
import { createStageAGameRepository } from '../repositories';

class MemoryStorage {
  private data = new Map<string, string>();
  failSetKey: string | null = null;
  constructor(seed: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(seed)) this.data.set(k, v);
  }
  getItem(k: string): string | null {
    return this.data.has(k) ? (this.data.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    if (this.failSetKey === k) throw new Error('QuotaExceededError');
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
  snapshot(): Record<string, string> {
    return Object.fromEntries(this.data);
  }
}

const OLD_STATE = createInitialState('ash', 'Старый герой', 2, 1111);
const OLD_RAW = JSON.stringify({ ...OLD_STATE, gold: 999, savedAt: 1111 });

function newRepo(storage: MemoryStorage): StageAGameRepository {
  return new StageAGameRepository(STAGE_A_SAVE_KEY, () => storage as unknown as Storage);
}
function oldRepo(storage: MemoryStorage): LocalGameRepository {
  return new LocalGameRepository(SAVE_KEY, () => storage as unknown as Storage);
}

describe('#12 · новый профиль v3', () => {
  it('сохраняет нейтрального героя под новым ключом и читается после перезапуска', async () => {
    const storage = new MemoryStorage();
    const state = createStageAInitialState('Новый', 0, 2222);
    await newRepo(storage).save(state);
    const keys = Object.keys(storage.snapshot());
    expect(keys).toEqual([STAGE_A_SAVE_KEY]);
    expect(STAGE_A_SAVE_KEY).not.toBe(SAVE_KEY);
    const raw = JSON.parse(storage.getItem(STAGE_A_SAVE_KEY)!);
    expect(raw.version).toBe(STAGE_A_SAVE_VERSION);
    expect(raw.character.faction).toBeNull();
    expect(raw.character.hasSworn).toBe(false);
    expect(storage.getItem(SAVE_KEY)).toBeNull();

    // «Перезапуск»: новый экземпляр репозитория читает то же состояние.
    const loaded = await newRepo(storage).load();
    expect(loaded).not.toBeNull();
    expect(loaded!.character.name).toBe('Новый');
    expect(loaded!.character.faction).toBeNull();
    expect(loaded!.version).toBe(STAGE_A_SAVE_VERSION);
  });

  it('нейтральный герой проходит проверку v3, а v1/v2 — нет', () => {
    const v3 = createStageAInitialState('v3', 0, 1);
    expect(validateStageASave(v3)).toBe(true);
    expect(validateStageASave(OLD_STATE)).toBe(false);
    expect(validateStageASave({ ...OLD_STATE, version: 1 })).toBe(false);
    expect(validateStageASave({ ...v3, version: 2 })).toBe(false);
    expect(validateStageASave({ ...v3, character: { ...v3.character, faction: 'ark' } })).toBe(false);
    expect(validateStageASave({ ...v3, character: { ...v3.character, hasSworn: 'да' } })).toBe(false);
  });
});

describe('#12 · старые герои не переносятся', () => {
  it('v2 под старым ключом не читается новым репозиторием, но виден старому', async () => {
    const storage = new MemoryStorage({ [SAVE_KEY]: OLD_RAW });
    expect(await newRepo(storage).load()).toBeNull();
    expect(hasLegacySave(() => storage as unknown as Storage)).toBe(true);
    const old = await oldRepo(storage).load();
    expect(old).not.toBeNull();
    expect(old!.character.name).toBe('Старый герой');
    expect(old!.character.faction).toBe('ash');
    expect(old!.gold).toBe(999);
  });

  it('v1 и v2, положенные в новый ключ, отклоняются без миграции', async () => {
    const storage = new MemoryStorage({
      [STAGE_A_SAVE_KEY]: OLD_RAW,
      [SAVE_KEY]: OLD_RAW,
    });
    expect(await newRepo(storage).load()).toBeNull();
    const v1 = JSON.stringify({ ...JSON.parse(OLD_RAW), version: 1 });
    storage.setItem(STAGE_A_SAVE_KEY, v1);
    expect(await newRepo(storage).load()).toBeNull();
    // Старый профиль при этом не пострадал.
    expect(storage.getItem(SAVE_KEY)).toBe(OLD_RAW);
  });

  it('подтверждение создаёт новый ключ, а отмена — нет', async () => {
    const storage = new MemoryStorage({ [SAVE_KEY]: OLD_RAW });
    const repo = newRepo(storage);
    // Отмена предупреждения: новый профиль не создаётся, старый ключ на месте.
    expect(hasLegacySave(() => storage as unknown as Storage)).toBe(true);
    expect(await repo.load()).toBeNull();
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBeNull();
    expect(storage.getItem(SAVE_KEY)).toBe(OLD_RAW);
    // Подтверждение и создание героя: пишется только новый ключ.
    await repo.save(createStageAInitialState('После подтверждения', 1, 3333));
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBeTruthy();
    expect(storage.getItem(SAVE_KEY)).toBe(OLD_RAW);
    expect(hasLegacySave(() => storage as unknown as Storage)).toBe(true);
  });

  it('старая версия восстанавливается из неизменённого старого ключа', async () => {
    const storage = new MemoryStorage({ [SAVE_KEY]: OLD_RAW });
    const repo = newRepo(storage);
    const state = createStageAInitialState('Новая', 0, 1);
    await repo.save({ ...state, gold: 777 });
    await repo.reset();
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBeNull();
    expect(storage.getItem(SAVE_KEY)).toBe(OLD_RAW);
    const restored = await oldRepo(storage).load();
    expect(restored).toMatchObject({ character: { name: 'Старый герой', faction: 'ash' }, gold: 999 });
  });
});

describe('#12 · ошибки записи и повреждения', () => {
  it('ошибка записи не создаёт профиль и не трогает старую запись', async () => {
    const storage = new MemoryStorage({ [SAVE_KEY]: OLD_RAW });
    storage.failSetKey = STAGE_A_SAVE_KEY;
    const repo = newRepo(storage);
    await expect(repo.save(createStageAInitialState('Не сохранится', 0, 1))).rejects.toThrow(
      /Не удалось сохранить/,
    );
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBeNull();
    expect(storage.getItem(SAVE_KEY)).toBe(OLD_RAW);
    expect(await repo.load()).toBeNull();
    // Хранилище снова доступно — сохранение проходит.
    storage.failSetKey = null;
    await repo.save(createStageAInitialState('Сохранится', 0, 2));
    expect(storage.getItem(STAGE_A_SAVE_KEY)).toBeTruthy();
    expect(storage.getItem(SAVE_KEY)).toBe(OLD_RAW);
  });

  it('повреждённый JSON в новом ключе → null; старый ключ не используется как запасной', async () => {
    const storage = new MemoryStorage({ [STAGE_A_SAVE_KEY]: '{не json', [SAVE_KEY]: OLD_RAW });
    expect(await newRepo(storage).load()).toBeNull();
    expect(storage.getItem(SAVE_KEY)).toBe(OLD_RAW);
  });

  it('повреждённый или чужой старый ключ не считается прежним героем', () => {
    const corrupt = new MemoryStorage({ [SAVE_KEY]: '{не json' });
    expect(hasLegacySave(() => corrupt as unknown as Storage)).toBe(false);
    const v3InOldKey = new MemoryStorage({
      [SAVE_KEY]: JSON.stringify(createStageAInitialState('Чужой формат', 0, 1)),
    });
    expect(hasLegacySave(() => v3InOldKey as unknown as Storage)).toBe(false);
    expect(hasLegacySave(() => new MemoryStorage() as unknown as Storage)).toBe(false);
  });

  it('без хранилища загрузка возвращает null, а сохранение сообщает об ошибке', async () => {
    const repo = new StageAGameRepository(STAGE_A_SAVE_KEY, () => null);
    expect(await repo.load()).toBeNull();
    expect(hasLegacySave(() => null)).toBe(false);
    await expect(repo.save(createStageAInitialState('Без хранилища', 0, 1))).rejects.toThrow(
      /Хранилище браузера недоступно/,
    );
    await expect(repo.reset()).resolves.toBeUndefined();
  });
});

describe('#12 · выбор репозитория', () => {
  it('createStageAGameRepository создаёт StageAGameRepository', () => {
    expect(createStageAGameRepository()).toBeInstanceOf(StageAGameRepository);
  });
});
