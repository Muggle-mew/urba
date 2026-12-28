# ADR 0001 — Монорепо, общий движок и общие типы

- Статус: принято
- Дата: 2026-12-28
- Этап: A (архитектурный фундамент)

## Контекст

Прототип URBA был одним приложением: React-экраны, чистые правила и данные лежали в одном `src/`. Для будущего мультиплеера серверу понадобятся те же правила боя, прогрессии и валидации, что и клиенту; дублировать их нельзя. Также требовалось перевести контент на новый сеттинг (постапокалипсис, XXII век) без изменения механик.

## Решение

1. **Монорепо на pnpm workspaces** (`pnpm-workspace.yaml`: `apps/*`, `packages/*`). Инструмент — pnpm (зафиксировано здесь; npm workspaces не используются).
2. Структура:
   ```
   apps/client/    — React 19 + TypeScript + Vite (единственное запускаемое приложение)
   apps/server/    — пустая заглушка + README (сервер не реализуется)
   packages/shared — типы, схемы сохранения, константы, контент и баланс
   packages/engine — чистые функции игровых правил
   assets-src/     — промпты, сырьё и обработанные ассеты (в бандл не входят)
   docs/adr/       — архитектурные решения, docs/glossary.md — переименования
   ```
3. **`@urba/shared`** (`packages/shared/src`) содержит:
   - доменные типы (`types.ts`) и задел под мультиплеер (`multiplayer.ts`, `repository.ts`, `errors.ts`);
   - константы (`SAVE_KEY`, `SAVE_VERSION = 2`, `ZONE_NAMES`, `AVATARS`, …);
   - `balance.ts` — все численные коэффициенты и 5 фракций;
   - `data/*` — контент (26 предметов, 6 противников, 10 способностей, 3 связки, 3 NPC, 3 задания, 13 локаций, 3 города, 4 подземелья, генератор имён).
   Контент и баланс — это тоже «константы» предметной области; их размещение в `shared` позволяет движку и будущему серверу использовать одни и те же данные без циклических зависимостей.
4. **`@urba/engine`** (`packages/engine/src`) — чистые функции без React и DOM:
   - `rng` — mulberry32 с seed;
   - `damagePipeline` — выделенный конвейер урона (чистая функция, возвращает результат удара);
   - `recalcDerived`, `applyXp`, `applyExperience` (алиас), `spendStatPoint`, `totalStats`, `createInitialState` — прогрессия;
   - `validateSave`, `validateState` (алиас), `migrate` — валидация и миграция сохранений v1→v2;
   - `resolveTravel`, `startTravel`, `travelRemaining` — перемещение с офлайн-досчётом по timestamp;
   - `battleEngine` (группа: `createBattle`, `resolveTurn`, `aiChooseAction`, `validatePlayerAction`, …), `resolveTurn`;
   - `inventory`, `trade` (покупка/продажа/улучшение), `quests`, `recovery` (регенерация и медик), `dungeon` (4 подземелья), `defeat`, `world` (хелперы городов, локаций, уровневых диапазонов).
   Поведение и числа перенесены без изменений; изменены только тексты/идентификаторы контента и сигнатуры, связанные с новыми сущностями (например, `generateDungeon(dungeonId, seed)`).
5. **Пакеты поставляются исходным TypeScript** (`exports: { ".": "./src/index.ts" }`), сборка не требуется: Vite/Vitest/`tsc -b` обрабатывают исходники workspace-пакетов напрямую. В браузер попадает только то, что импортирует клиент.
6. **Корневые команды**: `pnpm dev` (Vite-клиент), `pnpm build` (`tsc -b && vite build apps/client`), `pnpm preview` (порт 4173), `pnpm test` (Vitest: `packages/*/tests` + `apps/client/src/**/*.test.ts`), `pnpm lint`, `pnpm e2e`. Тесты движка — в `packages/engine/tests/`.
7. **Особенность среды**: pnpm 11 в этой Windows-среде создаёт junction-ссылки `Global\...\node_modules`, которые не разворачиваются Node ESM-резолвером (ломались vitest и playwright). В `pnpm-workspace.yaml` включено `nodeLinker: hoisted` — плоская раскладка `node_modules` без таких ссылок.

## Последствия

- Правила и контент переиспользуемы на сервере без копирования; клиент не содержит бизнес-логики.
- Изменение числа/формулы требует правки `packages/shared` или `packages/engine` и прогона тестов.
- `apps/server` появится позже; контракты `GameRepository` и сервисов уже определены (ADR 0002, 0003).
- `nodeLinker: hoisted` чуть менее строг, чем изолированный pnpm-линкер, зато стабильно работает в данной среде; на обычных машинах допустим любой линкер.
