import { describe, expect, it } from 'vitest';
import { LORE, LORE_TAB_IDS } from '@urba/shared';
import { parseInline, parseLore } from './loreFormat';
import type { LoreBlock, LoreInline } from './loreFormat';

/** Склеивает текст инлайн-узлов — удобно проверять содержимое без привязки к структуре. */
function inlineText(nodes: LoreInline[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') return node.text;
      if (node.type === 'code') return `\`${node.text}\``;
      return inlineText(node.children);
    })
    .join('');
}

function blockText(blocks: LoreBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'heading':
        case 'paragraph':
          return inlineText(block.children);
        case 'list':
          return block.items.map(inlineText).join('\n');
        case 'table':
          return [...block.header, ...block.rows.flat()].map(inlineText).join('|');
        case 'code':
          return block.text;
        default:
          return '';
      }
    })
    .join('\n');
}

describe('loreFormat: инлайн-разметка', () => {
  it('обычный текст возвращает одним текстовым узлом', () => {
    expect(parseInline('Просто текст без разметки')).toEqual([
      { type: 'text', text: 'Просто текст без разметки' },
    ]);
    expect(parseInline('')).toEqual([]);
  });

  it('разбирает **жирный** и сохраняет соседний текст', () => {
    expect(parseInline('до **жирный** после')).toEqual([
      { type: 'text', text: 'до ' },
      { type: 'strong', children: [{ type: 'text', text: 'жирный' }] },
      { type: 'text', text: ' после' },
    ]);
  });

  it('в одной строке может быть несколько жирных фрагментов', () => {
    const nodes = parseInline('**«Гелиос»** взорвался, отсюда **Стеклянная пустошь**.');
    expect(nodes.filter((node) => node.type === 'strong')).toHaveLength(2);
    expect(inlineText(nodes)).toBe('«Гелиос» взорвался, отсюда Стеклянная пустошь.');
  });

  it('разбирает `код` и не применяет разметку внутри него', () => {
    expect(parseInline('нужен `заряд` и **отторжение**')).toEqual([
      { type: 'text', text: 'нужен ' },
      { type: 'code', text: 'заряд' },
      { type: 'text', text: ' и ' },
      { type: 'strong', children: [{ type: 'text', text: 'отторжение' }] },
    ]);
    expect(parseInline('`**не жирный**`')).toEqual([
      { type: 'code', text: '**не жирный**' },
    ]);
  });

  it('поддерживает код внутри жирного', () => {
    const nodes = parseInline('**требует `заряд`**');
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toEqual({
      type: 'strong',
      children: [
        { type: 'text', text: 'требует ' },
        { type: 'code', text: 'заряд' },
      ],
    });
  });

  it('незакрытые маркеры и пустой **** остаются текстом', () => {
    expect(parseInline('**незакрытый жирный')).toEqual([
      { type: 'text', text: '**незакрытый жирный' },
    ]);
    expect(parseInline('незакрытый `код')).toEqual([
      { type: 'text', text: 'незакрытый `код' },
    ]);
    expect(parseInline('****')).toEqual([{ type: 'text', text: '****' }]);
  });

  it('экранирование: HTML-подобный текст остаётся текстовыми узлами, а не разметкой', () => {
    const dangerous = '<img src=x onerror=alert(1)> & <script>alert("x")</script>';
    const nodes = parseInline(dangerous);
    expect(nodes).toEqual([{ type: 'text', text: dangerous }]);

    // Парсер вообще не умеет создавать HTML-узлы: только text / strong / code.
    const types = new Set(nodes.map((node) => node.type));
    expect([...types]).toEqual(['text']);

    // Символы не превращаются в сущности и не теряются — React выведет их как текст.
    expect(inlineText(parseInline('a < b && c > d'))).toBe('a < b && c > d');
  });
});

describe('loreFormat: блоки', () => {
  it('разбирает заголовки ## и ### и их уровни', () => {
    const blocks = parseLore('## 21 век\n\n### Подробности\n\nТекст');
    expect(blocks).toEqual([
      { type: 'heading', level: 2, children: [{ type: 'text', text: '21 век' }] },
      { type: 'heading', level: 3, children: [{ type: 'text', text: 'Подробности' }] },
      { type: 'paragraph', children: [{ type: 'text', text: 'Текст' }] },
    ]);
  });

  it('поддерживает жирный в заголовке и не ломается на ## без текста', () => {
    const blocks = parseLore('## Город **Острог**\n\n##');
    expect(blocks[0]).toEqual({
      type: 'heading',
      level: 2,
      children: [
        { type: 'text', text: 'Город ' },
        { type: 'strong', children: [{ type: 'text', text: 'Острог' }] },
      ],
    });
    // «##» без текста — не заголовок, а обычный абзац.
    expect(blocks[1]).toEqual({ type: 'paragraph', children: [{ type: 'text', text: '##' }] });
  });

  it('склеивает строки абзаца через пробел и разделяет абзацы пустой строкой', () => {
    const blocks = parseLore('Первая строка\nвторая строка\n\nНовый абзац');
    expect(blocks).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: 'Первая строка вторая строка' }] },
      { type: 'paragraph', children: [{ type: 'text', text: 'Новый абзац' }] },
    ]);
  });

  it('разбирает список из подряд идущих строк с дефисом и жирным', () => {
    const blocks = parseLore(
      ['- **Пустошь** — всё за пределами городов.', '- **Крышки** — валюта.', '', 'После списка.'].join('\n'),
    );
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toEqual({
      type: 'list',
      items: [
        [
          { type: 'strong', children: [{ type: 'text', text: 'Пустошь' }] },
          { type: 'text', text: ' — всё за пределами городов.' },
        ],
        [
          { type: 'strong', children: [{ type: 'text', text: 'Крышки' }] },
          { type: 'text', text: ' — валюта.' },
        ],
      ],
    });
    expect(blocks[1]).toEqual({ type: 'paragraph', children: [{ type: 'text', text: 'После списка.' }] });
  });

  it('разбирает таблицу: заголовок, разделитель не попадает в строки, жирный в ячейках', () => {
    const source = [
      '| Фракция | Смысл | Бонус |',
      '|---|---|---|',
      '| **Устав** | Правопорядок | +1 сила, +10 HP |',
      '| **Пепел** | Оргпреступность | +1 ловкость, +15% крита |',
    ].join('\n');
    const blocks = parseLore(source);
    expect(blocks).toHaveLength(1);
    const table = blocks[0];
    expect(table?.type).toBe('table');
    if (table?.type !== 'table') return;

    expect(table.header.map(inlineText)).toEqual(['Фракция', 'Смысл', 'Бонус']);
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0]?.map(inlineText)).toEqual(['Устав', 'Правопорядок', '+1 сила, +10 HP']);
    expect(table.rows[0]?.[0]).toEqual([
      { type: 'strong', children: [{ type: 'text', text: 'Устав' }] },
    ]);
    expect(blockText([table])).not.toContain('---');
  });

  it('таблица с пустой первой ячейкой заголовка (матрица) сохраняет все колонки', () => {
    const source = [
      '| | Устав | Пепел | Анархия |',
      '|---|---|---|---|',
      '| **Устав** | — | война | война |',
      '| **Пепел** | война | — | перемирие |',
    ].join('\n');
    const blocks = parseLore(source);
    const table = blocks[0];
    expect(table?.type).toBe('table');
    if (table?.type !== 'table') return;

    expect(table.header.map(inlineText)).toEqual(['', 'Устав', 'Пепел', 'Анархия']);
    expect(table.rows.map((row) => row.map(inlineText))).toEqual([
      ['Устав', '—', 'война', 'война'],
      ['Пепел', 'война', '—', 'перемирие'],
    ]);
  });

  it('выравнивает строки таблицы по самой широкой и принимает разделитель с двоеточиями', () => {
    const source = ['| A | B | C |', '| :--- | :---: | ---: |', '| 1 |', '| x | y | z | лишнее |'].join('\n');
    const table = parseLore(source)[0];
    expect(table?.type).toBe('table');
    if (table?.type !== 'table') return;

    expect(table.header).toHaveLength(4);
    expect(table.rows.map((row) => row.length)).toEqual([4, 4]);
    expect(table.rows[0]?.map(inlineText)).toEqual(['1', '', '', '']);
    // Лишняя ячейка не теряется: таблица расширяется до четырёх колонок.
    expect(table.rows[1]?.map(inlineText)).toEqual(['x', 'y', 'z', 'лишнее']);
  });

  it('таблица без строки-разделителя: первая строка становится заголовком', () => {
    const table = parseLore('| A | B |\n| 1 | 2 |')[0];
    expect(table?.type).toBe('table');
    if (table?.type !== 'table') return;
    expect(table.header.map(inlineText)).toEqual(['A', 'B']);
    expect(table.rows.map((row) => row.map(inlineText))).toEqual([['1', '2']]);
  });

  it('сохраняет порядок блоков в смешанном документе и нормализует CRLF', () => {
    const source = [
      '## Заголовок',
      '',
      'Абзац с **жирным**.',
      '',
      '- пункт один',
      '- пункт два',
      '',
      '| Колонка | Значение |',
      '|---|---|',
      '| ключ | `код` |',
      '',
      '```',
      'const x = 1;',
      '```',
    ].join('\r\n');
    const blocks = parseLore(source);
    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'table',
      'code',
    ]);
    expect(blocks[4]).toEqual({ type: 'code', text: 'const x = 1;' });
  });

  it('поддерживает маркер списка * и не считает строку без пробела списком', () => {
    const blocks = parseLore('* один\n* два\n\n-не список-');
    expect(blocks[0]?.type).toBe('list');
    if (blocks[0]?.type === 'list') expect(blocks[0].items.map(inlineText)).toEqual(['один', 'два']);
    expect(blocks[1]).toEqual({ type: 'paragraph', children: [{ type: 'text', text: '-не список-' }] });
  });

  it('защищена от HTML в любом блоке: теги остаются текстом', () => {
    const blocks = parseLore(
      ['## <script>alert(1)</script>', '', '- <img src=x onerror=alert(1)>', '', '| <b> | `&` |', '|---|---|', '| <i> | & |'].join(
        '\n',
      ),
    );
    expect(blockText(blocks)).toContain('<script>alert(1)</script>');
    expect(blockText(blocks)).toContain('<img src=x onerror=alert(1)>');
    expect(blockText(blocks)).toContain('<b>');
    expect(blockText(blocks)).toContain('&');
    // В дереве нет ничего, кроме известных типов узлов.
    const json = JSON.stringify(blocks);
    expect(json).not.toContain('dangerouslySetInnerHTML');
    expect(json).toContain('"type":"text"');
  });
});

describe('loreFormat: реальный контент LORE', () => {
  it('парсит все семь вкладок и не оставляет сырой markdown-разметки', () => {
    for (const id of LORE_TAB_IDS) {
      const blocks = parseLore(LORE[id].content);
      expect(blocks.length, `вкладка «${id}» должна дать блоки`).toBeGreaterThan(0);
      expect(blocks[0]?.type, `вкладка «${id}» начинается с заголовка`).toBe('heading');

      const json = JSON.stringify(blocks);
      expect(json, `во вкладке «${id}» не должно остаться **`).not.toContain('**');
      expect(json, `во вкладке «${id}» не должно остаться обратных кавычек`).not.toContain('`');
      expect(json, `во вкладке «${id}» не должно остаться разделителей таблиц`).not.toContain('---');
      expect(json, `во вкладке «${id}» не должно остаться символов |`).not.toContain('|');
    }
  });

  it('история: три заголовка, абзацы и жирные названия', () => {
    const blocks = parseLore(LORE.history.content);
    expect(blocks.filter((block) => block.type === 'heading').map((block) => inlineText(block.children))).toEqual([
      '21 век',
      '«Стеклянная ночь»',
      'Сейчас — 22 век',
    ]);
    expect(blocks.filter((block) => block.type === 'paragraph')).toHaveLength(3);
    const text = blockText(blocks);
    expect(text).toContain('«Гелиос»');
    expect(text).toContain('Стеклянная пустошь');
    expect(text).not.toContain('**');
  });

  it('фракции: две таблицы, включая матрицу отношений всех пяти фракций', () => {
    const blocks = parseLore(LORE.factions.content);
    const tables = blocks.filter((block) => block.type === 'table');
    expect(tables).toHaveLength(2);

    const [factions, matrix] = tables;
    if (factions?.type !== 'table' || matrix?.type !== 'table') return;

    expect(factions.header.map(inlineText)).toEqual(['Фракция', 'Смысл', 'База', 'Идеология', 'Бонус']);
    expect(factions.rows.map((row) => inlineText(row[0] ?? []))).toEqual([
      'Устав',
      'Пепел',
      'Анархия',
      'Контур',
      'Осколки',
    ]);
    // У каждой строки фракций ровно пять ячеек, включая бонус.
    expect(factions.rows.every((row) => row.length === 5)).toBe(true);
    expect(inlineText(factions.rows[0]?.[4] ?? [])).toBe('+1 сила, +10 HP');
    expect(inlineText(factions.rows[4]?.[4] ?? [])).toBe('+1 интеллект, ×1.1 урона');

    expect(matrix.header.map(inlineText)).toEqual(['', 'Устав', 'Пепел', 'Анархия', 'Контур', 'Осколки']);
    expect(matrix.rows).toHaveLength(5);
    expect(matrix.rows.every((row) => row.length === 6)).toBe(true);
    expect(matrix.rows[0]?.map(inlineText)).toEqual(['Устав', '—', 'война', 'война', 'холодная', 'война']);
    expect(matrix.rows[2]?.map(inlineText)).toEqual(['Анархия', 'война', 'перемирие', '—', 'нейтралитет', 'перемирие']);
    expect(matrix.rows[4]?.map(inlineText)).toEqual(['Осколки', 'война', 'война', 'перемирие', 'война', '—']);

    // Первые ячейки строк — жирные названия фракций.
    expect(matrix.rows[1]?.[0]).toEqual([{ type: 'strong', children: [{ type: 'text', text: 'Пепел' }] }]);
    // В подписи к матрице остался обычный текст.
    expect(blockText(blocks)).toContain('Матрица отношений');
  });

  it('мутанты и жаргон: списки с жирными терминами', () => {
    const mutants = parseLore(LORE.mutants.content);
    const mutantList = mutants.find((block) => block.type === 'list');
    expect(mutantList?.type).toBe('list');
    if (mutantList?.type === 'list') {
      expect(mutantList.items).toHaveLength(4);
      expect(inlineText(mutantList.items[0] ?? [])).toContain('Псионик');
    }

    const slang = parseLore(LORE.slang.content);
    const slangList = slang.find((block) => block.type === 'list');
    expect(slangList?.type).toBe('list');
    if (slangList?.type === 'list') {
      expect(slangList.items).toHaveLength(9);
      expect(inlineText(slangList.items[0] ?? [])).toBe('Пустошь — всё за пределами городов.');
      expect(inlineText(slangList.items[8] ?? [])).toBe('Гореть — умирать от радиации.');
    }
  });

  it('сюжет: завязка и присяга без скрытой развязки', () => {
    const blocks = parseLore(LORE.plot.content);
    const text = blockText(blocks);
    for (const phrase of ['лазарете Острога', 'Медик Веда', 'Смотритель Мирон', 'после 10 уровня', 'квест-присягу']) {
      expect(text).toContain(phrase);
    }
    for (const spoiler of ['Глубинный разлом', 'Финал', 'кому отдать технологию', 'технология очистки']) {
      expect(text, `спойлер «${spoiler}» не должен попадать на экран`).not.toContain(spoiler);
    }
    expect(blocks.filter((block) => block.type === 'heading').map((block) => inlineText(block.children))).toEqual([
      'Начало',
      'Присяга',
    ]);
  });
});
