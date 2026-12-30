// #12, аудит PR #26. Repository различает «нет записи», «ошибку чтения» и «повреждение»;
// отказ removeItem — ошибка сброса; отказ getItem не даёт открыть создание поверх героя.
import { describe, expect, it } from 'vitest';
import { SAVE_KEY, STAGE_A_SAVE_KEY, STAGE_A_SAVE_VERSION } from '@urba/shared';
import type { GameState } from '@urba/shared';
import {
  createBattle,
  createInitialState,
  createStageAInitialState,
} from '@urba/engine';
import { StageAGameRepository } from '../repositories/stageAGameRepository';

class MemoryStorage {
  private data = new Map<string, string>();
  failGetKey: string | null = null;
  failSetKey: string | null = null;
  failRemoveKey: string | null = null;
  /** removeItem «успешен», но запись не удаляется (приватный режим/расширение). */
  silentRemove = false;
  silenceGetAfterRemove = false;
  constructor(seed: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(seed)) this.data.set(k, v);
  }
  getItem(k: string): string | null {
    if (this.silenceGetAfterRemove && !this.data.has(k)) throw new Error('SecurityError');
    if (this.failGetKey === k) throw new Error('SecurityError');
    return this.data.has(k) ? (this.data.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    if (this.failSetKey === k) throw new Error('QuotaExceededError');
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    if (this.failRemoveKey === k) throw new Error('SecurityError');
    if (this.silentRemove) return;
    this.data.delete(k);
  }
  snapshot(): Record<string, string> {
    return Object.fromEntries(this.data);
  }
}

function repo(storage: MemoryStorage | null): StageAGameRepository {
  return new StageAGameRepository(STAGE_A_SAVE_KEY, () =>
    storage === null ? null : (storage as unknown as Storage),
  );
}

const NOW = 1234;
const KEY = STAGE_A_SAVE_KEY;
const OLD_KEY = SAVE_KEY;

function hero(name = 'Лира'): GameState {
  return createStageAInitialState(name, 2, NOW);
}

function seed(state: unknown): Record<string, string> {
  return { [KEY]: JSON.stringify(state) };
}

describe('#12 · inspect: отсутствие, готовность, ошибка чтения, повреждение', () => {
  it('пустой ключ — empty (можно создавать героя)', async () => {
    const storage = new MemoryStorage();
    expect(await repo(storage).inspect()).toEqual({ status: 'empty' });
    expect(await repo(storage).load()).toBeNull();
  });

  it('готовая запись — ready с героем; load() остаётся совместимым', async () => {
    const state = { ...hero('Маяк'), gold: 777 };
    const storage = new MemoryStorage(seed(state));
    const inspected = await repo(storage).inspect();
    expect(inspected.status).toBe('ready');
    if (inspected.status !== 'ready') return;
    expect(inspected.normalized).toBe(false);
    expect(inspected.state.character.name).toBe('Маяк');
    expect(inspected.state.gold).toBe(777);
    expect((await repo(storage).load())?.character.name).toBe('Маяк');
  });

  it('отказ getItem — read-error, ключ не изменён; после снятия отказа читается исходный герой', async () => {
    const original = hero('Лира');
    const originalRaw = JSON.stringify(original);
    const storage = new MemoryStorage({ [KEY]: originalRaw });
    storage.failGetKey = KEY;
    const broken = repo(storage);

    expect(await broken.inspect()).toMatchObject({ status: 'read-error' });
    // Совместимый load() не различает причину, поэтому App обязан использовать inspect().
    expect(await broken.load()).toBeNull();
    // Ключ побайтно прежний: чтение ничего не пишет и не удаляет.
    expect(storage.snapshot()).toEqual({ [KEY]: originalRaw });

    // Доступ вернулся — читается тот же исходный герой, без потери данных.
    storage.failGetKey = null;
    const recovered = await broken.inspect();
    expect(recovered.status).toBe('ready');
    if (recovered.status === 'ready') {
      expect(recovered.state.character.name).toBe('Лира');
      expect(recovered.state.character.faction).toBeNull();
      expect(recovered.state.character.hasSworn).toBe(false);
      expect(recovered.state.savedAt).toBe(NOW);
    }
    expect((await broken.load())?.character.name).toBe('Лира');
    expect(storage.getItem(KEY)).toBe(originalRaw);
    expect(storage.getItem(OLD_KEY)).toBeNull();
  });

  it('хранилище недоступно — unavailable (а не empty)', async () => {
    expect(await repo(null).inspect()).toEqual({ status: 'unavailable' });
    expect(await repo(null).load()).toBeNull();
  });

  it('битый JSON — corrupt/json, исходник не тронут', async () => {
    const storage = new MemoryStorage({ [KEY]: '{не json' });
    expect(await repo(storage).inspect()).toEqual({ status: 'corrupt', problem: 'json' });
    expect(storage.snapshot()).toEqual({ [KEY]: '{не json' });
  });

  it('неизвестная версия и v2 в новом ключе — corrupt/version (переноса нет)', async () => {
    const v3 = hero();
    const unknown = new MemoryStorage(seed({ ...v3, version: 99 }));
    expect(await repo(unknown).inspect()).toEqual({ status: 'corrupt', problem: 'version' });
    const v2 = createInitialState('ark', 'Старый', 0, NOW);
    const storageV2 = new MemoryStorage(seed(v2));
    expect(await repo(storageV2).inspect()).toEqual({ status: 'corrupt', problem: 'version' });
    expect(storageV2.snapshot()).toEqual(seed(v2));
  });

  it('неполные и повреждённые v3 отклоняются с точной причиной', async () => {
    const base = hero();
    const withBattle = { ...base, battle: createBattle(base, 'en_raider', 1), battleSource: 'location' };
    const cases: [string, unknown, string][] = [
      ['нет quests', { ...base, quests: undefined }, 'quests'],
      ['невалидный locationId', { ...base, locationId: 'loc_nowhere' }, 'location'],
      ['неполный dungeon', { ...base, dungeon: { dungeonId: 'dungeon_bunker', floor: 0, roomIndex: 0 } }, 'dungeon'],
      ['неполный battle', (() => {
        const copy = JSON.parse(JSON.stringify(withBattle)) as GameState;
        delete (copy.battle as unknown as Record<string, unknown>).enemyId;
        return copy;
      })(), 'battle'],
    ];
    for (const [name, state, problem] of cases) {
      const raw = JSON.stringify(state);
      const storage = new MemoryStorage({ [KEY]: raw });
      const res = await repo(storage).inspect();
      expect(res, name).toEqual({ status: 'corrupt', problem });
      expect(storage.getItem(KEY), name).toBe(raw);
      expect(await repo(storage).load(), name).toBeNull();
    }
  });

  it('отсутствующий settings — ready с sound=true, герой загружается, исходник не переписан', async () => {
    const state = hero('Без настроек');
    const raw = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    delete raw.settings;
    const rawText = JSON.stringify(raw);
    const storage = new MemoryStorage({ [KEY]: rawText });
    const res = await repo(storage).inspect();
    expect(res.status).toBe('ready');
    if (res.status !== 'ready') return;
    expect(res.normalized).toBe(true);
    expect(res.state.settings).toEqual({ sound: true });
    expect(res.state.character.name).toBe('Без настроек');
    // Чтение само по себе ничего не записывает: исходник до первого действия игрока прежний.
    expect(storage.getItem(KEY)).toBe(rawText);
    expect((await repo(storage).load())?.settings.sound).toBe(true);
  });

  it('сохранённый бой v3 с подменёнными приёмами нормализуется при загрузке', async () => {
    const base = { ...hero('Боец'), character: { ...hero('Боец').character, level: 11 } };
    const battle = createBattle(base, 'en_raider', 1);
    battle.player.abilities = ['ab_medkit'];
    battle.playerCombos = ['combo_burst'];
    const storage = new MemoryStorage(seed({ ...base, battle, battleSource: 'location' }));
    const res = await repo(storage).inspect();
    expect(res.status).toBe('ready');
    if (res.status !== 'ready') return;
    expect(res.normalized).toBe(true);
    expect(res.state.battle?.player.abilities).toEqual([]);
    expect(res.state.battle?.playerCombos).toEqual([]);
    // В хранилище до записи остаётся исходник: нормализация не является скрытым «лечением» диска.
    expect(JSON.parse(storage.getItem(KEY)!).battle.player.abilities).toEqual(['ab_medkit']);
  });
});

describe('#12 · reset: ошибка удаления — ошибка, ключ остаётся', () => {
  it('отказ removeItem → reject, герой и ключ на месте', async () => {
    const raw = JSON.stringify(hero('Несбрасываемый'));
    const storage = new MemoryStorage({ [KEY]: raw, [OLD_KEY]: '{"старый":"герой"}' });
    storage.failRemoveKey = KEY;
    const r = repo(storage);
    await expect(r.reset()).rejects.toThrow(/Не удалось сбросить/);
    expect(storage.getItem(KEY)).toBe(raw);
    expect(storage.getItem(OLD_KEY)).toBe('{"старый":"герой"}');
    const inspected = await r.inspect();
    expect(inspected.status).toBe('ready');
    if (inspected.status === 'ready') expect(inspected.state.character.name).toBe('Несбрасываемый');
  });

  it('removeItem не бросил ошибку, но запись осталась → reject, создание не открывается', async () => {
    const raw = JSON.stringify(hero('Тихий отказ'));
    const storage = new MemoryStorage({ [KEY]: raw });
    storage.silentRemove = true;
    const r = repo(storage);
    await expect(r.reset()).rejects.toThrow(/всё ещё в хранилище/);
    expect(storage.getItem(KEY)).toBe(raw);
    expect((await r.inspect()).status).toBe('ready');
  });

  it('успешный сброс удаляет только v3: старый ключ для отката не тронут', async () => {
    const oldRaw = JSON.stringify(createInitialState('ash', 'Старый герой', 2, 1111));
    const storage = new MemoryStorage({ [KEY]: JSON.stringify(hero('Сбрасываемый')), [OLD_KEY]: oldRaw });
    const r = repo(storage);
    await expect(r.reset()).resolves.toBeUndefined();
    expect(storage.getItem(KEY)).toBeNull();
    expect(await r.inspect()).toEqual({ status: 'empty' });
    expect(storage.getItem(OLD_KEY)).toBe(oldRaw);
  });

  it('без хранилища reset() остаётся no-op (совместимость), но inspect — unavailable', async () => {
    const r = repo(null);
    await expect(r.reset()).resolves.toBeUndefined();
    expect(await r.inspect()).toEqual({ status: 'unavailable' });
  });
});

describe('#12 · запись: отказ setItem не меняет сохранённого героя', () => {
  it('save отклоняется, ключ прежний; после восстановления доступа сохраняется новый герой', async () => {
    const original = { ...hero('Исходный'), gold: 1000 };
    const raw = JSON.stringify(original);
    const storage = new MemoryStorage({ [KEY]: raw });
    storage.failSetKey = KEY;
    const r = repo(storage);
    await expect(r.save({ ...original, character: { ...original.character, faction: 'ustav', hasSworn: true }, gold: 500 })).rejects.toThrow(
      /Не удалось сохранить/,
    );
    expect(storage.getItem(KEY)).toBe(raw);
    const after = await r.inspect();
    expect(after.status).toBe('ready');
    if (after.status === 'ready') {
      expect(after.state.character.faction).toBeNull();
      expect(after.state.character.hasSworn).toBe(false);
      expect(after.state.gold).toBe(1000);
    }
    storage.failSetKey = null;
    await r.save({ ...original, gold: 500 });
    expect(JSON.parse(storage.getItem(KEY)!).gold).toBe(500);
    expect(JSON.parse(storage.getItem(KEY)!).version).toBe(STAGE_A_SAVE_VERSION);
  });
});
