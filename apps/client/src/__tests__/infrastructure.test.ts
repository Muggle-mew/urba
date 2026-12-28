import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NotImplementedError, SAVE_KEY, SAVE_VERSION } from '@urba/shared';
import type { GameState } from '@urba/shared';
import { createInitialState } from '@urba/engine';
import { APP_CONFIG } from '../config/appConfig';
import { InteractiveScene } from '../components/InteractiveScene';
import { createGameRepository, LocalGameRepository, RemoteGameRepository } from '../repositories';
import {
  createServiceStubs,
  StubChatService,
  StubMarketService,
  StubPartyService,
  StubPvpService,
  StubTradeService,
} from '../services/stubs';

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.has(k) ? (this.data.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
  setRaw(k: string, v: string): void {
    this.data.set(k, v);
  }
}

describe('LocalGameRepository', () => {
  it('нормальный: save/load — состояние сохраняется в localStorage и читается обратно', async () => {
    const storage = new MemoryStorage();
    const repo = new LocalGameRepository(SAVE_KEY, () => storage as unknown as Storage);
    const state = createInitialState('ash', 'Ветеран', 2);
    await repo.save(state);
    const raw = storage.getItem(SAVE_KEY);
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!).version).toBe(SAVE_VERSION);
    const loaded = await repo.load();
    expect(loaded).not.toBeNull();
    expect(loaded!.character.name).toBe('Ветеран');
    expect(loaded!.character.faction).toBe('ash');
    expect(loaded!.locationId).toBe('loc_shelter12');
  });

  it('граничный: пустое хранилище → null; reset удаляет сохранение', async () => {
    const storage = new MemoryStorage();
    const repo = new LocalGameRepository(SAVE_KEY, () => storage as unknown as Storage);
    expect(await repo.load()).toBeNull();
    await repo.save(createInitialState('ark', 'Сброс', 0));
    expect(await repo.load()).not.toBeNull();
    await repo.reset();
    expect(await repo.load()).toBeNull();
  });

  it('ошибка: повреждённый JSON и несовместимая версия → null (без исключения)', async () => {
    const storage = new MemoryStorage();
    const repo = new LocalGameRepository(SAVE_KEY, () => storage as unknown as Storage);
    storage.setItem(SAVE_KEY, '{не json');
    expect(await repo.load()).toBeNull();
    const state = createInitialState('ark', 'Старый', 0);
    storage.setItem(SAVE_KEY, JSON.stringify({ ...state, version: 999 }));
    expect(await repo.load()).toBeNull();
  });

  it('нормальный: сохранение прототипа v1 читается через репозиторий и мигрируется в v2', async () => {
    const storage = new MemoryStorage();
    const repo = new LocalGameRepository(SAVE_KEY, () => storage as unknown as Storage);
    const state = createInitialState('ark', 'Ветеран', 0);
    const legacy = {
      ...state,
      version: 1,
      character: { ...state.character, faction: 'light' },
      locationId: 'loc_haven',
      equipment: { ...state.equipment, weapon: { id: 'w_rusty_sword', uid: 'it_1' } },
    };
    storage.setItem(SAVE_KEY, JSON.stringify(legacy));
    const loaded = await repo.load();
    expect(loaded).not.toBeNull();
    expect(loaded!.version).toBe(SAVE_VERSION);
    expect(loaded!.character.faction).toBe('ark');
    expect(loaded!.locationId).toBe('loc_shelter12');
    expect(loaded!.equipment.weapon?.id).toBe('w_rusty_pistol');
  });
});

describe('выбор реализации GameRepository по конфигу', () => {
  it('нормальный: конфиг local даёт LocalGameRepository, remote — RemoteGameRepository', () => {
    expect(APP_CONFIG.repository.kind).toBe('local');
    expect(createGameRepository(APP_CONFIG.repository)).toBeInstanceOf(LocalGameRepository);
    const remote = createGameRepository({ kind: 'remote', endpoint: 'https://example.invalid' });
    expect(remote).toBeInstanceOf(RemoteGameRepository);
    expect((remote as RemoteGameRepository).url).toBe('https://example.invalid');
  });

  it('ошибка: RemoteGameRepository не реализован и бросает NotImplementedError во всех методах', () => {
    const repo = new RemoteGameRepository('https://example.invalid');
    expect(() => repo.load()).toThrow(NotImplementedError);
    expect(() => repo.save({} as GameState)).toThrow(NotImplementedError);
    expect(() => repo.reset()).toThrow(NotImplementedError);
    try {
      repo.load();
    } catch (e) {
      expect(e).toBeInstanceOf(NotImplementedError);
      expect((e as Error).name).toBe('NotImplementedError');
      expect((e as Error).message).toContain('RemoteGameRepository.load');
    }
  });
});

describe('заглушки сервисов мультиплеера', () => {
  it('нормальный: фабрика возвращает 5 заглушек; все методы бросают NotImplementedError', () => {
    const services = createServiceStubs();
    expect(services.chat).toBeInstanceOf(StubChatService);
    expect(services.market).toBeInstanceOf(StubMarketService);
    expect(services.trade).toBeInstanceOf(StubTradeService);
    expect(services.pvp).toBeInstanceOf(StubPvpService);
    expect(services.party).toBeInstanceOf(StubPartyService);

    expect(() => services.chat.getMessages('general')).toThrow(NotImplementedError);
    expect(() => services.chat.sendMessage('general', 'привет')).toThrow(NotImplementedError);
    expect(() => services.chat.subscribe('general', () => undefined)).toThrow(NotImplementedError);
    expect(() => services.market.listListings()).toThrow(NotImplementedError);
    expect(() => services.market.createListing({ sellerId: 'a', item: {} as never, price: 1 })).toThrow(NotImplementedError);
    expect(() => services.market.cancelListing('l1', 'a')).toThrow(NotImplementedError);
    expect(() => services.market.buyListing('l1', 'b')).toThrow(NotImplementedError);
    expect(() => services.trade.proposeTrade('a', 'b', { caps: 0, itemUids: [] }, { caps: 0, itemUids: [] })).toThrow(NotImplementedError);
    expect(() => services.trade.acceptTrade('t1', 'a')).toThrow(NotImplementedError);
    expect(() => services.trade.declineTrade('t1', 'a')).toThrow(NotImplementedError);
    expect(() => services.trade.getTrade('t1')).toThrow(NotImplementedError);
    expect(() => services.pvp.findMatch('a')).toThrow(NotImplementedError);
    expect(() => services.pvp.getMatch('m1')).toThrow(NotImplementedError);
    expect(() => services.pvp.submitAction('m1', 'a', { attackZones: [2], defenseZones: [2] })).toThrow(NotImplementedError);
    expect(() => services.pvp.concede('m1', 'a')).toThrow(NotImplementedError);
    expect(() => services.party.createParty('a', 'dungeon_bunker')).toThrow(NotImplementedError);
    expect(() => services.party.joinParty('p1', 'b')).toThrow(NotImplementedError);
    expect(() => services.party.leaveParty('p1', 'b')).toThrow(NotImplementedError);
    expect(() => services.party.getParty('p1')).toThrow(NotImplementedError);
  });

  it('граничный: сообщение об ошибке содержит имя сервиса и метода, код ошибки — NotImplementedError', () => {
    const pvp = new StubPvpService();
    try {
      pvp.findMatch('acc-1');
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).message).toContain('PvpService.findMatch');
      expect((e as Error).message).toContain('не реализована');
    }
  });
});

describe('InteractiveScene', () => {
  it('нормальный: спрайты позиционируются в процентах, без src рисуется плейсхолдер с id', () => {
    const html = renderToStaticMarkup(
      createElement(InteractiveScene, {
        background: 'linear-gradient(#000, #111)',
        sprites: [
          { id: 'raider_spot', label: 'Рейдер', x: 25.5, y: 40, width: 22, tone: 'enemy' },
          { id: 'npc_medic', x: 70, y: 30, width: 18 },
        ],
      }),
    );
    expect(html).toContain('interactive-scene');
    expect(html).toContain('data-sprite-id="raider_spot"');
    expect(html).toContain('left:25.5%');
    expect(html).toContain('top:40%');
    expect(html).toContain('width:22%');
    expect(html).toContain('scene-placeholder');
    expect(html).toContain('raider_spot');
    expect(html).toContain('data-sprite-id="npc_medic"');
    expect(html).toContain('left:70%');
    expect(html).not.toContain('<img');
    expect(html).toContain('linear-gradient(#000, #111)');
  });

  it('граничный: спрайт с src рендерится как img (подмена плейсхолдера на PNG без изменения кода)', () => {
    const html = renderToStaticMarkup(
      createElement(InteractiveScene, {
        background: '#111',
        aspectRatio: '16 / 9',
        sprites: [{ id: 'city_ostrog', src: '/scenes/ostrog.png', label: 'Острог', x: 50, y: 18, width: 25 }],
      }),
    );
    expect(html).toContain('<img');
    expect(html).toContain('src="/scenes/ostrog.png"');
    expect(html).toContain('has-image');
    expect(html).toContain('aspect-ratio:16 / 9');
    expect(html).not.toContain('scene-placeholder');
  });

  it('ошибка/граничный: пустой список спрайтов не ломает рендер', () => {
    const html = renderToStaticMarkup(createElement(InteractiveScene, { background: '#000', sprites: [] }));
    expect(html).toContain('interactive-scene');
    expect(html).not.toContain('scene-sprite');
  });
});
