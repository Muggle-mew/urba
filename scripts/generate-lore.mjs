#!/usr/bin/env node
// Собирает packages/shared/src/lore.ts из docs/lore.md.
//
//   node scripts/generate-lore.mjs          — записать packages/shared/src/lore.ts
//   node scripts/generate-lore.mjs --check  — сверить, ничего не записывая (код 1 при расхождении)
//
// Формат docs/lore.md:
//   - вкладка: строка `<!-- tab:<id> | <Название> -->` ... строка `<!-- /tab -->`;
//   - скрытый блок: строки `<!-- hidden:start -->` ... `<!-- hidden:end -->` — вырезается;
//   - всё до первой вкладки (шапка документа) в игру не попадает.
//
// Генератор намеренно падает с понятной ошибкой, если структура файла нарушена:
// пропавшая вкладка, текст вне вкладки после её начала или незакрытый hidden-блок
// не должны молча превращаться в неполный текст для игрока.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SOURCE_PATH = fileURLToPath(new URL('../docs/lore.md', import.meta.url));
const TARGET_PATH = fileURLToPath(new URL('../packages/shared/src/lore.ts', import.meta.url));

// Порядок вкладок на экране «Лор» и в LORE_TAB_IDS.
const TAB_ORDER = ['history', 'cities', 'factions', 'mutants', 'cyber', 'plot', 'slang'];

const TAB_OPEN = /^<!--\s*tab:([a-z][a-z-]*)\s*\|\s*(.+?)\s*-->$/;
const TAB_CLOSE = /^<!--\s*\/tab\s*-->$/;
const TAB_MARKER_START = /^<!--\s*\/?tab\b/;
const HIDDEN_START = /^<!--\s*hidden:start\s*-->$/;
const HIDDEN_END = /^<!--\s*hidden:end\s*-->$/;

const USAGE = 'Использование: node scripts/generate-lore.mjs [--check]';

/**
 * Убирает скрытые блоки и нормализует переводы строк.
 * Возвращает видимые строки с исходными номерами — для понятных ошибок.
 */
function stripHidden(markdown) {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const visible = [];
  let hiddenSince = null;

  for (const [index, raw] of lines.entries()) {
    const line = raw.trimEnd();
    const number = index + 1;
    const where = `docs/lore.md:${number}`;

    if (HIDDEN_START.test(line)) {
      if (hiddenSince !== null) {
        throw new Error(`${where}: hidden:start вложен в блок, открытый в строке ${hiddenSince}`);
      }
      hiddenSince = number;
      continue;
    }
    if (HIDDEN_END.test(line)) {
      if (hiddenSince === null) throw new Error(`${where}: hidden:end без hidden:start`);
      hiddenSince = null;
      continue;
    }
    if (hiddenSince === null) visible.push({ line, number });
  }

  if (hiddenSince !== null) {
    throw new Error(`docs/lore.md:${hiddenSince}: блок hidden:start не закрыт hidden:end`);
  }
  return visible;
}

/** Убирает пустые строки в начале и конце содержимого вкладки. */
function trimBlankLines(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].trim()) start++;
  while (end > start && !lines[end - 1].trim()) end--;
  return lines.slice(start, end);
}

/** Разбирает вкладки: шапка до первой вкладки игнорируется, порядок вкладок проверяется. */
function parseTabs(visibleLines) {
  const tabs = [];
  let current = null;
  let started = false;

  for (const { line, number } of visibleLines) {
    const where = `docs/lore.md:${number}`;

    const open = line.match(TAB_OPEN);
    if (open) {
      if (current) throw new Error(`${where}: вкладка «${current.id}» не закрыта перед новой вкладкой`);
      const [, id, title] = open;
      if (!TAB_ORDER.includes(id)) {
        throw new Error(`${where}: неизвестная вкладка «${id}». Ожидаются: ${TAB_ORDER.join(', ')}`);
      }
      if (tabs.some(tab => tab.id === id)) throw new Error(`${where}: вкладка «${id}» встречается дважды`);
      current = { id, title: title.trim(), lines: [], lineNumber: number };
      continue;
    }

    if (TAB_CLOSE.test(line)) {
      if (!current) throw new Error(`${where}: /tab без открытой вкладки`);
      const content = trimBlankLines(current.lines).join('\n');
      if (!content) throw new Error(`docs/lore.md:${current.lineNumber}: вкладка «${current.id}» пуста`);
      tabs.push({ id: current.id, title: current.title, content });
      current = null;
      started = true;
      continue;
    }

    if (TAB_MARKER_START.test(line)) {
      throw new Error(`${where}: неверный маркер вкладки: ${line}`);
    }

    if (current) {
      if (line.includes('hidden:start') || line.includes('hidden:end')) {
        throw new Error(`${where}: маркер hidden должен занимать отдельную строку`);
      }
      current.lines.push(line);
      continue;
    }

    // Шапка до первой вкладки — не игровой текст. После начала вкладок любой
    // текст вне вкладки (например, забытый абзац после /tab) — ошибка.
    if (started && line.trim()) {
      throw new Error(`${where}: текст вне вкладки не попадёт в игру. Заключите его во вкладку или в скрытый блок`);
    }
  }

  if (current) throw new Error(`docs/lore.md:${current.lineNumber}: вкладка «${current.id}» не закрыта`);

  const ids = tabs.map(tab => tab.id);
  if (ids.join(',') !== TAB_ORDER.join(',')) {
    throw new Error(
      `docs/lore.md: нужны вкладки строго в порядке ${TAB_ORDER.join(', ')}; найдены: ${ids.join(', ') || 'ни одной'}`,
    );
  }
  return tabs;
}

/** Строковый литерал в одинарных кавычках, как в остальном коде проекта. */
function quote(value) {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `'${escaped}'`;
}

/** Собирает текст packages/shared/src/lore.ts. */
function renderLore(tabs) {
  const lines = [
    '// Файл сгенерирован из docs/lore.md скриптом scripts/generate-lore.mjs.',
    '// Не редактируйте вручную: измените docs/lore.md и выполните `pnpm lore:generate`.',
    '// Проверка синхронизации: `node scripts/generate-lore.mjs --check`.',
    '',
    `export type LoreTabId = ${tabs.map(tab => quote(tab.id)).join(' | ')};`,
    '',
    'export const LORE_TAB_IDS: readonly LoreTabId[] = [',
    ...tabs.map(tab => `  ${quote(tab.id)},`),
    '];',
    '',
    'export const LORE: Record<LoreTabId, { title: string; content: string }> = {',
  ];

  for (const tab of tabs) {
    lines.push(
      `  ${tab.id}: {`,
      `    title: ${quote(tab.title)},`,
      '    content: [',
      ...tab.content.split('\n').map(contentLine => `      ${quote(contentLine)},`),
      "    ].join('\\n'),",
      '  },',
    );
  }

  lines.push('};', '');
  return lines.join('\n');
}

function readTarget() {
  try {
    return readFileSync(TARGET_PATH, 'utf8');
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter(arg => arg !== '--check');
  if (unknown.length > 0) {
    console.error(`generate-lore: неизвестный аргумент: ${unknown.join(' ')}`);
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }

  const checkOnly = args.includes('--check');
  const tabs = parseTabs(stripHidden(readFileSync(SOURCE_PATH, 'utf8')));
  const expected = renderLore(tabs);

  if (checkOnly) {
    // Git на Windows может выдать файл с CRLF (core.autocrlf=true), поэтому
    // переводы строк сравниваем нормализованными, а всё остальное — посимвольно.
    const actual = readTarget();
    if (actual !== null && actual.replace(/\r\n?/g, '\n') === expected) {
      console.log(`lore.ts синхронен с docs/lore.md: ${tabs.length} вкладок.`);
      return;
    }
    console.error('generate-lore: packages/shared/src/lore.ts расходится с docs/lore.md.');
    console.error('Выполните `pnpm lore:generate` и повторите проверку.');
    process.exitCode = 1;
    return;
  }

  writeFileSync(TARGET_PATH, expected, 'utf8');
  console.log(`Сгенерирован packages/shared/src/lore.ts: ${tabs.length} вкладок, ${expected.length} символов.`);
}

try {
  main();
} catch (error) {
  console.error(`generate-lore: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
