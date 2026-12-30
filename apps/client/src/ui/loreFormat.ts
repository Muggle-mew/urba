// Разбор упрощённого markdown из экрана «Лор» (#12, PR7) без внешних зависимостей.
//
// Поддерживается ровно то, что есть в `LORE` (packages/shared/src/lore.ts):
// заголовки `##` / `###`, абзацы, списки `- `, таблицы `| ... |` со строкой-разделителем
// `|---|`, жирный `**текст**` и код `` `текст` `` (плюс блок ``` ... ``` на будущее).
//
// Парсер только строит дерево и НИКОГДА не собирает HTML-строку: текст выводят
// React-текстовые узлы, поэтому `<`, `>` и `&` из контента остаются текстом
// и не могут исполниться (dangerouslySetInnerHTML не используется).

export type LoreInline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: LoreInline[] }
  | { type: 'code'; text: string };

export type LoreBlock =
  | { type: 'heading'; level: 2 | 3; children: LoreInline[] }
  | { type: 'paragraph'; children: LoreInline[] }
  | { type: 'list'; items: LoreInline[][] }
  | { type: 'table'; header: LoreInline[][]; rows: LoreInline[][][] }
  | { type: 'code'; text: string };

const HEADING_RE = /^(#{1,6})\s+(.+)$/;
const LIST_ITEM_RE = /^[-*]\s+(.+)$/;
const FENCE = '```';
const TABLE_SEPARATOR_CELL_RE = /^:?-+:?$/;

/**
 * Разбирает строку с инлайн-разметкой: `**жирный**` и `` `код` ``.
 * Незакрытые маркеры остаются обычным текстом. Вложенный жирный не поддерживается,
 * а вот код внутри жирного и жирный рядом с кодом — да.
 */
export function parseInline(text: string): LoreInline[] {
  const nodes: LoreInline[] = [];
  let plain = '';
  let i = 0;

  const flushPlain = () => {
    if (plain.length > 0) {
      nodes.push({ type: 'text', text: plain });
      plain = '';
    }
  };

  while (i < text.length) {
    if (text.startsWith('**', i)) {
      const close = text.indexOf('**', i + 2);
      // Пустой `****` и незакрытый `**` не считаем жирным.
      if (close > i + 2) {
        flushPlain();
        nodes.push({ type: 'strong', children: parseInline(text.slice(i + 2, close)) });
        i = close + 2;
        continue;
      }
    }
    if (text[i] === '`') {
      const close = text.indexOf('`', i + 1);
      if (close > i + 1) {
        flushPlain();
        nodes.push({ type: 'code', text: text.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }
    plain += text[i];
    i += 1;
  }

  flushPlain();
  return nodes;
}

/** Строка таблицы начинается с `|`. */
function isTableLine(line: string): boolean {
  return line.startsWith('|');
}

/** Делит строку таблицы на ячейки: крайние `|` отбрасываются, ячейки обрезаются. */
function splitTableRow(line: string): string[] {
  let inner = line.trim();
  if (inner.startsWith('|')) inner = inner.slice(1);
  if (inner.endsWith('|')) inner = inner.slice(0, -1);
  return inner.split('|').map((cell) => cell.trim());
}

/** Строка-разделитель вида `|---|---|` или `| :--- | ---: |`. */
function isTableSeparator(line: string): boolean {
  if (!line.includes('|')) return false;
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => TABLE_SEPARATOR_CELL_RE.test(cell));
}

/**
 * Собирает таблицу из подряд идущих строк. Первая строка — заголовок, вторая —
 * разделитель (если он есть). Строки с неодинаковым числом ячеек выравниваются
 * по самой широкой, чтобы у колонок всегда была одна ширина.
 */
function buildTable(tableLines: string[]): LoreBlock {
  const headerCells = splitTableRow(tableLines[0] ?? '');
  const hasSeparator = tableLines.length > 1 && isTableSeparator(tableLines[1] ?? '');
  const bodyLines = tableLines.slice(hasSeparator ? 2 : 1);
  const bodyCells = bodyLines.map(splitTableRow);
  const columns = Math.max(headerCells.length, ...bodyCells.map((cells) => cells.length), 1);

  const toInlineCells = (cells: string[]): LoreInline[][] => {
    const normalized = cells.slice(0, columns);
    while (normalized.length < columns) normalized.push('');
    return normalized.map((cell) => parseInline(cell));
  };

  return {
    type: 'table',
    header: toInlineCells(headerCells),
    rows: bodyCells.map(toInlineCells),
  };
}

/** С этой строки начинается новый блок, поэтому текущий абзац/список нужно закрыть. */
function isBlockStart(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed === '') return true;
  if (trimmed.startsWith(FENCE)) return true;
  if (HEADING_RE.test(trimmed)) return true;
  if (isTableLine(trimmed)) return true;
  if (LIST_ITEM_RE.test(trimmed)) return true;
  return false;
}

/**
 * Разбирает контент вкладки в последовательность блоков.
 * Пустые строки и `\r\n` нормализуются; неизвестные строки становятся абзацем.
 */
export function parseLore(source: string): LoreBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: LoreBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = (lines[i] ?? '').trim();

    if (line === '') {
      i += 1;
      continue;
    }

    // Блок кода ``` ... ``` (в текущем LORE не встречается, но поддерживается).
    if (line.startsWith(FENCE)) {
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith(FENCE)) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1; // закрывающий забор
      blocks.push({ type: 'code', text: codeLines.join('\n') });
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const depth = heading[1]?.length ?? 2;
      blocks.push({
        type: 'heading',
        // `#` и `##` — заголовок раздела (level 2), `###` и глубже — подзаголовок (level 3).
        level: depth >= 3 ? 3 : 2,
        children: parseInline((heading[2] ?? '').trim()),
      });
      i += 1;
      continue;
    }

    if (isTableLine(line)) {
      const tableLines: string[] = [];
      while (i < lines.length && isTableLine((lines[i] ?? '').trim())) {
        tableLines.push((lines[i] ?? '').trim());
        i += 1;
      }
      blocks.push(buildTable(tableLines));
      continue;
    }

    if (LIST_ITEM_RE.test(line)) {
      const items: LoreInline[][] = [];
      while (i < lines.length) {
        const item = LIST_ITEM_RE.exec((lines[i] ?? '').trim());
        if (!item) break;
        items.push(parseInline((item[1] ?? '').trim()));
        i += 1;
      }
      blocks.push({ type: 'list', items });
      continue;
    }

    // Абзац: подряд идущие «обычные» строки; переносы в markdown склеиваются пробелом.
    const paragraphLines: string[] = [];
    while (i < lines.length && !isBlockStart(lines[i] ?? '')) {
      paragraphLines.push((lines[i] ?? '').trim());
      i += 1;
    }
    if (paragraphLines.length > 0) {
      blocks.push({ type: 'paragraph', children: parseInline(paragraphLines.join(' ')) });
    } else {
      // Защита от зацикливания, если строка не распознана ни как блок, ни как абзац.
      i += 1;
    }
  }

  return blocks;
}
