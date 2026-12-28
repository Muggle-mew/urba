# apps/server — заглушка будущего сервера

Серверная часть **не реализуется** на этапе A. Эта папка и этот файл фиксируют место для будущего сервера, чтобы структура монорепо была готова к мультиплееру.

## Что здесь появится позже

- HTTP/WebSocket-API для аккаунтов, облачных сохранений, рынка, чата, PvP и совместных походов.
- Реализации `RemoteGameRepository` и сервисов `ChatService`, `MarketService`, `TradeService`, `PvpService`, `PartyService` (их контракты уже лежат в `packages/shared/src/multiplayer.ts` и `packages/shared/src/repository.ts`).
- Авторитетная боевая логика на `@urba/engine`.

## Текущее состояние

- Никакого кода сервера нет.
- Клиент работает только с `LocalGameRepository` (localStorage).
- Заглушки сервисов в клиенте (`apps/client/src/services/`) бросают `NotImplementedError`.

См. ADR `docs/adr/0003-multiplayer-stubs.md`.
