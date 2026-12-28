# ADR 0002 — GameRepository: интерфейс хранилища, Local и Remote

- Статус: принято
- Дата: 2026-12-28

## Контекст

Сейчас прогресс хранится в `localStorage` (`urba-save`, схема v1 прототипа). В будущем появится серверная синхронизация. Клиент не должен зависеть от конкретного способа хранения.

## Решение

1. Интерфейс `GameRepository` — в `packages/shared/src/repository.ts`:
   ```ts
   interface GameRepository {
     load(): Promise<GameState | null>;
     save(state: GameState): Promise<void>;
     reset(): Promise<void>;
   }
   ```
   Методы асинхронные — чтобы будущая сетевая реализация не меняла контракт и вызывающий код.
2. **`LocalGameRepository`** (`apps/client/src/repositories/localGameRepository.ts`) — текущее localStorage-хранилище:
   - `load()` читает `urba-save`, разбирает JSON, вызывает `migrate` (валидация + миграция v1→v2) из `@urba/engine`; при повреждении/несовместимости возвращает `null` (и пишет предупреждение в консоль);
   - `save()` записывает `{ ...state, version: SAVE_VERSION, savedAt: Date.now() }`; ошибки записи не роняют игру;
   - `reset()` удаляет ключ.
3. **`RemoteGameRepository`** (`apps/client/src/repositories/remoteGameRepository.ts`) — заглушка: все три метода бросают `NotImplementedError` (`@urba/shared`). Хранит `endpoint` из конфигурации.
4. **Выбор реализации по конфигу**: `apps/client/src/config/appConfig.ts` → `APP_CONFIG.repository = { kind: 'local' }`; фабрика `createGameRepository(config)` в `apps/client/src/repositories/index.ts` возвращает `LocalGameRepository` или `RemoteGameRepository` (для `kind: 'remote'` с `endpoint`). Сейчас всегда Local.
5. **Клиент работает только через интерфейс**: `App.tsx` создаёт репозиторий фабрикой и вызывает `load/save/reset`; прямой доступ к `localStorage` из UI отсутствует. Загрузка — асинхронная (экран «Загрузка пустоши…» до ответа).
6. **Схема сохранения v2**: `GameState` получил `dungeon.dungeonId`, фракции и локации сменили id. `migrate` конвертирует v1: `light→ark`, `dark→ash`, `chaos→rusted`; `loc_haven→loc_shelter12`, `loc_forest→loc_dead_forest`, `loc_ruins→loc_old_city_ruins`; старые id предметов/заданий — в новые; подземелью прототипа назначается `dungeon_bunker`. Неизвестные версии отклоняются.

## Последствия

- Тесты: `LocalGameRepository` (save/load, пусто, повреждённый JSON, несовместимая версия, миграция v1), выбор реализации, `RemoteGameRepository` → `NotImplementedError`.
- Для включения сервера достаточно реализовать `RemoteGameRepository` и переключить `APP_CONFIG.repository`.
- Старые сохранения пользователей не теряются: они автоматически переводятся в новый сеттинг.
