# ADR 0003 — Заглушки сервисов мультиплеера (не реализуем)

- Статус: принято
- Дата: 2026-12-28

## Контекст

Задача этапа A — заложить фундамент под будущий мультиплеер, не реализуя его: сервер, чат, PvP, кооп и полноценная торговля между игроками сейчас запрещены ограничениями. При этом контракты должны быть готовы, чтобы клиентский код и будущий сервер опирались на один интерфейс.

## Решение

1. **Типы задела** — в `packages/shared/src/multiplayer.ts` (только типы, без логики): `Account`, `MarketListing`, `Trade`, `TradeOffer`, `ChatMessage`, `PvpMatch`, `DungeonRun`, `Party`, `FriendRelation`, `PlayerSnapshot`.
2. **Интерфейсы сервисов** (там же) — методы описаны по смыслу:
   - `ChatService`: `getMessages`, `sendMessage`, `subscribe`;
   - `MarketService`: `listListings`, `createListing`, `cancelListing`, `buyListing`;
   - `TradeService`: `proposeTrade`, `acceptTrade`, `declineTrade`, `getTrade`;
   - `PvpService`: `findMatch`, `getMatch`, `submitAction`, `concede`;
   - `PartyService`: `createParty`, `joinParty`, `leaveParty`, `getParty`.
3. **Реализации-заглушки** — `apps/client/src/services/stubs.ts`: `StubChatService`, `StubMarketService`, `StubTradeService`, `StubPvpService`, `StubPartyService`. Каждый метод бросает `NotImplementedError(feature)` (класс из `packages/shared/src/errors.ts`) с сообщением «Функция … ещё не реализована (задел под будущий мультиплеер)». Фабрика `createServiceStubs()` возвращает все пять.
4. **Сервер отсутствует**: `apps/server/` содержит только `README.md`. Никаких сетевых вызовов, сокетов, аккаунтов и UI-кнопок под эти функции нет — заглушки не подключены к экранам и не создают ложного впечатления работающих функций.
5. **Флаг** `APP_CONFIG.features.multiplayer = false` — на этапе A всегда выключен.

## Последствия

- Контракты зафиксированы и покрыты тестами: все методы бросают `NotImplementedError`, сообщение содержит имя сервиса и метода.
- Реализация сервера и замена заглушек — отдельный будущий этап; форматы запросов/ответов заданы типами.
- Пользовательский интерфейс не содержит заглушечных кнопок PvP/гильдий/аукциона.
