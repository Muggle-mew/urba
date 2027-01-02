// #21 · регрессии аудита на уровне хранилища: ошибка чтения не равна пустому профилю,
// неполный v4 не затирается, сброс не врёт об успехе, миграция сохраняет v3 побайтно.
import { describe, expect, it } from 'vitest';
import {
  STAGE_A_SAVE_KEY,
  WORLD_MIGRATION_BACKUP_KEY,
  WORLD_SAVE_KEY,
} from '@urba/shared';
import type { GameState } from '@urba/shared';
import {
  createBattle,
  createStageAInitialState,
  createWorldInitialState,
  enterDungeon,
} from '@urba/engine';
import { WorldGameRepository, inspectWorldStorage } from '../repositories/worldGameRepository';

class FaultyStorage {
  data = new Map<string, string>();
  failGet = new Set<string>();
  failRemove = new Set<string>();
  failSet = new Set<string>();

  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    if (this.failGet.has(key)) throw new Error('SecurityError');
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    if (this.failRemove.has(key)) throw new Error('SecurityError');
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    if (this.failSet.has(key)) throw new Error('QuotaExceededError');
    this.data.set(key, String(value));
  }
  raw(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
}

const NOW = 1_000_000;

function v4(): GameState {
  return createWorldInitialState('Маяк', 0, NOW, 42);
}

function v3(overrides: Partial<GameState> = {}): GameState {
  return { ...createStageAInitialState('Лира', 0, NOW), ...overrides };
}

function asStorage(storage: FaultyStorage): Storage {
  return storage as unknown as Storage;
}

function repoFor(storage: FaultyStorage): WorldGameRepository {
  return new WorldGameRepository(() => asStorage(storage));
}

describe('#21 · аудит: различение отсутствия, ошибки чтения и повреждения', () => {
  it('ошибка getItem для v4 — read-error, а не empty; после восстановления доступа герой читается', () => {
    const storage = new FaultyStorage();
    const hero = v4();
    storage.setItem(WORLD_SAVE_KEY, JSON.stringify(hero));
    storage.failGet.add(WORLD_SAVE_KEY);
    const repo = repoFor(storage);
    const before = storage.raw(WORLD_SAVE_KEY);
    expect(repo.inspect(NOW).kind).toBe('read-error');
    // Ключ и байты не изменены; v3 отсутствует, но создать нового героя поверх нельзя.
    expect(storage.raw(WORLD_SAVE_KEY)).toBe(before);
    expect(repo.inspect(NOW)).toEqual({ kind: 'read-error' });
    storage.failGet.delete(WORLD_SAVE_KEY);
    const loaded = repo.inspect(NOW);
    expect(loaded.kind).toBe('ready');
    if (loaded.kind === 'ready') {
      expect(loaded.state.character.name).toBe('Маяк');
      expect(loaded.state.version).toBe(4);
    }
  });

  it('ошибка чтения v4 при наличии v3 не запускает перенос поверх нового профиля', () => {
    const storage = new FaultyStorage();
    const old = v3();
    storage.setItem(STAGE_A_SAVE_KEY, JSON.stringify(old));
    storage.setItem(WORLD_SAVE_KEY, JSON.stringify(v4()));
    storage.failGet.add(WORLD_SAVE_KEY);
    expect(inspectWorldStorage(() => asStorage(storage), NOW)).toEqual({ kind: 'read-error' });
    storage.failGet.delete(WORLD_SAVE_KEY);
    expect(inspectWorldStorage(() => asStorage(storage), NOW).kind).toBe('ready');
  });

  it('ошибка чтения v3 без v4 — read-error, а не empty', () => {
    const storage = new FaultyStorage();
    storage.setItem(STAGE_A_SAVE_KEY, JSON.stringify(v3()));
    storage.failGet.add(STAGE_A_SAVE_KEY);
    expect(inspectWorldStorage(() => asStorage(storage), NOW)).toEqual({ kind: 'read-error' });
    storage.failGet.delete(STAGE_A_SAVE_KEY);
    expect(inspectWorldStorage(() => asStorage(storage), NOW).kind).toBe('migrate');
  });

  it('v4 без settings загружается с безопасными настройками и не переписывает исходник', () => {
    const storage = new FaultyStorage();
    const raw = v4() as unknown as Record<string, unknown>;
    delete raw.settings;
    const text = JSON.stringify(raw);
    storage.setItem(WORLD_SAVE_KEY, text);
    const loaded = repoFor(storage).inspect(NOW);
    expect(loaded.kind).toBe('ready');
    if (loaded.kind === 'ready') {
      expect(loaded.state.character.name).toBe('Маяк');
      expect(loaded.state.settings.sound).toBe(true);
    }
    expect(storage.raw(WORLD_SAVE_KEY)).toBe(text);
  });

  it('v4 со старым боем и выбором из двух зон — ready, а не восстановление; выбор сводится к одной зоне', () => {
    const storage = new FaultyStorage();
    const base = v4();
    const battle = createBattle(base, 'en_raider', 1);
    battle.selectedZones = { attackZones: [1, 2], defenseZones: [2, 3] };
    const text = JSON.stringify({ ...base, battle, battleSource: 'location' });
    storage.setItem(WORLD_SAVE_KEY, text);
    const loaded = inspectWorldStorage(() => asStorage(storage), NOW);
    expect(loaded.kind).toBe('ready');
    if (loaded.kind === 'ready') {
      expect(loaded.state.battle?.selectedZones).toEqual({ attackZones: [1], defenseZones: [2] });
      expect(loaded.state.battle?.status).toBe('ongoing');
    }
    // Исходный текст сохранения не переписывается до следующей записи.
    expect(storage.raw(WORLD_SAVE_KEY)).toBe(text);
  });

  it.each([
    ['битый JSON', '{битый', 'corrupt-v4'],
    ['неизвестная версия', JSON.stringify({ ...v4(), version: 99 }), 'corrupt-v4'],
    ['нет quests', JSON.stringify((() => { const s = v4() as unknown as Record<string, unknown>; delete s.quests; return s; })()), 'corrupt-v4'],
    ['неверная локация', JSON.stringify({ ...v4(), locationId: 'loc_unknown' }), 'corrupt-v4'],
    ['неполный бой', JSON.stringify({ ...v4(), battle: { status: 'ongoing' } }), 'corrupt-v4'],
  ])('v4: %s → %s без затирания', (_label, text, kind) => {
    const storage = new FaultyStorage();
    storage.setItem(WORLD_SAVE_KEY, text);
    expect(inspectWorldStorage(() => asStorage(storage), NOW).kind).toBe(kind);
    expect(storage.raw(WORLD_SAVE_KEY)).toBe(text);
  });

  it('v3 без quests или с неполным боем не предлагается к переносу и не затирается', () => {
    for (const raw of [
      (() => { const s = v3() as unknown as Record<string, unknown>; delete s.quests; return s; })(),
      { ...v3(), battle: { status: 'ongoing' } },
    ]) {
      const storage = new FaultyStorage();
      const text = JSON.stringify(raw);
      storage.setItem(STAGE_A_SAVE_KEY, text);
      expect(inspectWorldStorage(() => asStorage(storage), NOW)).toEqual({ kind: 'corrupt-v3', canRestoreBackup: false });
      expect(storage.raw(STAGE_A_SAVE_KEY)).toBe(text);
    }
  });

  it('отсутствие v4 и v3 — empty; недоступное хранилище — unavailable', () => {
    expect(inspectWorldStorage(() => asStorage(new FaultyStorage()), NOW)).toEqual({ kind: 'empty' });
    expect(inspectWorldStorage(() => null, NOW)).toEqual({ kind: 'unavailable' });
  });
});

describe('#21 · аудит: сброс и миграция без потери v3', () => {
  it('отказ removeItem не считается успешным сбросом; ключ остаётся', async () => {
    const storage = new FaultyStorage();
    const hero = v4();
    storage.setItem(WORLD_SAVE_KEY, JSON.stringify(hero));
    storage.setItem(STAGE_A_SAVE_KEY, JSON.stringify(v3()));
    storage.failRemove.add(WORLD_SAVE_KEY);
    const repo = repoFor(storage);
    await expect(repo.resetWorld()).rejects.toThrow(/Не удалось сбросить/);
    expect(storage.raw(WORLD_SAVE_KEY)).not.toBeNull();
    expect(repo.inspect(NOW).kind).toBe('ready');
    expect(storage.raw(STAGE_A_SAVE_KEY)).not.toBeNull();
  });

  it('успешный сброс удаляет только v4, сохраняя v3 и резервную копию', async () => {
    const storage = new FaultyStorage();
    storage.setItem(WORLD_SAVE_KEY, JSON.stringify(v4()));
    storage.setItem(STAGE_A_SAVE_KEY, 'v3-original');
    storage.setItem(WORLD_MIGRATION_BACKUP_KEY, 'v3-backup');
    await repoFor(storage).resetWorld();
    expect(storage.raw(WORLD_SAVE_KEY)).toBeNull();
    expect(storage.raw(STAGE_A_SAVE_KEY)).toBe('v3-original');
    expect(storage.raw(WORLD_MIGRATION_BACKUP_KEY)).toBe('v3-backup');
  });

  it('v3 без settings переносится с sound=true; v3 и резервная копия совпадают побайтно', async () => {
    const storage = new FaultyStorage();
    const old = v3() as unknown as Record<string, unknown>;
    delete old.settings;
    const v3Text = JSON.stringify(old);
    storage.setItem(STAGE_A_SAVE_KEY, v3Text);
    const repo = repoFor(storage);
    const preview = repo.inspect(NOW);
    expect(preview.kind).toBe('migrate');
    if (preview.kind !== 'migrate') return;
    const migrated = await repo.migrate(preview.v3Text, NOW + 1000);
    expect(migrated.version).toBe(4);
    expect(migrated.settings.sound).toBe(true);
    expect(storage.raw(STAGE_A_SAVE_KEY)).toBe(v3Text);
    expect(storage.raw(WORLD_MIGRATION_BACKUP_KEY)).toBe(v3Text);
    expect(repo.inspect(NOW + 2000).kind).toBe('ready');
  });

  it('v3 с активным походом переносится с отложенным переселением; v3 не изменён', async () => {
    const storage = new FaultyStorage();
    const old = enterDungeon(v3(), 'dungeon_bunker', 7, NOW);
    const v3Text = JSON.stringify(old);
    storage.setItem(STAGE_A_SAVE_KEY, v3Text);
    const repo = repoFor(storage);
    const preview = repo.inspect(NOW);
    expect(preview.kind).toBe('migrate');
    if (preview.kind !== 'migrate') return;
    expect(preview.report.deferred).toBe(true);
    const migrated = await repo.migrate(preview.v3Text, NOW + 1000);
    expect(migrated.dungeon?.rules).toBe('v3');
    expect(migrated.migration?.pendingRelocation).toBeTruthy();
    expect(storage.raw(STAGE_A_SAVE_KEY)).toBe(v3Text);
    expect(storage.raw(WORLD_MIGRATION_BACKUP_KEY)).toBe(v3Text);
  });

  it('v3 с активным боем и отсутствующим playerCombos не открывает связки после миграции', async () => {
    const storage = new FaultyStorage();
    const base = v3({ character: { ...v3().character, level: 11 } });
    const battle = createBattle(base, 'en_raider', 3);
    battle.player.abilities = ['ab_medkit'];
    delete battle.playerCombos;
    const old = { ...base, battle, battleSource: 'location' as const };
    const v3Text = JSON.stringify(old);
    storage.setItem(STAGE_A_SAVE_KEY, v3Text);
    const repo = repoFor(storage);
    const preview = repo.inspect(NOW);
    expect(preview.kind).toBe('migrate');
    if (preview.kind !== 'migrate') return;
    const migrated = await repo.migrate(preview.v3Text, NOW + 1000);
    expect(migrated.battle?.player.abilities).toEqual([]);
    expect(migrated.battle?.playerCombos).toEqual([]);
    expect(storage.raw(STAGE_A_SAVE_KEY)).toBe(v3Text);
  });
});
