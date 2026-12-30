import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { FACTION_IDS, FACTION_RELATIONS, LORE, LORE_TAB_IDS } from '@urba/shared';
import type { LoreTabId } from '@urba/shared';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const DOCS_LORE = fileURLToPath(new URL('../../../docs/lore.md', import.meta.url));
const GENERATOR = fileURLToPath(new URL('../../../scripts/generate-lore.mjs', import.meta.url));

const TAB_ORDER = ['history', 'cities', 'factions', 'mutants', 'cyber', 'plot', 'slang'] as const;

const TITLES: Record<LoreTabId, string> = {
  history: 'История',
  cities: 'Города',
  factions: 'Фракции',
  mutants: 'Мутанты',
  cyber: 'Кибернетика',
  plot: 'Сюжет',
  slang: 'Жаргон',
};

const FACTION_BONUSES = [
  { name: 'Устав', bonus: '+1 сила, +10 HP' },
  { name: 'Пепел', bonus: '+1 ловкость, +15 п. п. критического шанса' },
  { name: 'Анархия', bonus: '+1 сила, +1 ловкость' },
  { name: 'Контур', bonus: '+1 интеллект, +2 заряда' },
  { name: 'Осколки', bonus: '+1 интеллект, ×1.1 урона' },
] as const;

const MATRIX_ROWS = [
  '| **Устав** | — | война | война | холодная | война |',
  '| **Пепел** | война | — | перемирие | холодная | война |',
  '| **Анархия** | война | перемирие | — | нейтралитет | перемирие |',
  '| **Контур** | холодная | холодная | нейтралитет | — | война |',
  '| **Осколки** | война | война | перемирие | война | — |',
] as const;

it('семь вкладок идут в заданном порядке', () => {
  expect(LORE_TAB_IDS).toEqual([...TAB_ORDER]);
  expect(Object.keys(LORE)).toEqual([...TAB_ORDER]);
});

it('у каждой вкладки есть заголовок и непустой markdown-контент', () => {
  for (const id of LORE_TAB_IDS) {
    const tab = LORE[id];
    expect(tab.title).toBe(TITLES[id]);
    expect(tab.title.trim().length).toBeGreaterThan(0);
    expect(tab.content.trim().length).toBeGreaterThan(0);
    expect(tab.content, `вкладка «${id}» должна начинаться с заголовка ##`).toMatch(/^## \S/m);
    expect(tab.content.startsWith('## ')).toBe(true);
    expect(tab.content.trim()).toBe(tab.content);
  }
});

it('lore.ts синхронен с docs/lore.md: генератор с --check не находит расхождений', () => {
  // Вывод не перехватываем: в ограниченных средах дочернему процессу может быть
  // недоступен pipe. Для проверки достаточно кода возврата, а сообщение генератор
  // печатает в общий поток теста.
  const result = spawnSync(process.execPath, [GENERATOR, '--check'], { cwd: ROOT, stdio: 'inherit' });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
});

it('скрытая развязка есть в docs/lore.md, но отсутствует в LORE', () => {
  const doc = readFileSync(DOCS_LORE, 'utf8').replace(/\r\n?/g, '\n');
  const hidden = doc.match(/^<!-- hidden:start -->\n([\s\S]*?)^<!-- hidden:end -->$/m);
  expect(hidden, 'в docs/lore.md должен быть блок hidden:start … hidden:end').not.toBeNull();
  const hiddenText = hidden?.[1] ?? '';

  for (const phrase of ['Глубинный разлом', 'кому отдать технологию', 'технология очистки']) {
    expect(hiddenText, `«${phrase}» должна оставаться в скрытом блоке`).toContain(phrase);
  }

  const generated = JSON.stringify(LORE);
  for (const phrase of [
    'Глубинный разлом',
    'кому отдать технологию',
    'технология очистки',
    'лаборатория «Гелиоса»',
    'Финал',
    'hidden:start',
    'hidden:end',
  ]) {
    expect(generated, `«${phrase}» не должна попадать в текст игрока`).not.toContain(phrase);
  }
  for (const line of hiddenText.split('\n')) {
    if (line.trim()) expect(generated, 'строка скрытого блока не должна попадать в LORE').not.toContain(line.trim());
  }
});

it('во вкладке «Фракции» — матрица отношений всех пяти фракций', () => {
  const content = LORE.factions.content;
  expect(content).toContain('| | Устав | Пепел | Анархия | Контур | Осколки |');
  for (const row of MATRIX_ROWS) expect(content, 'строка матрицы отношений').toContain(row);
  for (const relation of ['война', 'перемирие', 'холодная', 'нейтралитет']) {
    expect(content).toContain(relation);
  }
});

it('во вкладке «Фракции» — все пять фракций с бонусами', () => {
  const rows = LORE.factions.content.split('\n');
  for (const { name, bonus } of FACTION_BONUSES) {
    const row = rows.find(line => line.startsWith(`| **${name}** |`) && line.endsWith(`| ${bonus} |`));
    expect(row, `строка с бонусом фракции «${name}»`).toBeDefined();
  }
  expect(LORE.factions.content).toContain('после 10 уровня');
  expect(LORE.factions.content).toContain('«нейтрал»');
});

it('во вкладке «Сюжет» — завязка и присяга после 10 уровня, без финала', () => {
  const content = LORE.plot.content;
  for (const phrase of [
    'лазарете Острога',
    '**Медик Веда**',
    '**Смотритель Мирон**',
    'разведать Свалку',
    'найти фильтры',
    'Котлован',
    'после 10 уровня',
    'квест-присягу',
  ]) {
    expect(content).toContain(phrase);
  }
  expect(content).not.toContain('Глубинный разлом');
  expect(content).not.toContain('Финал');
});

it('матрица отношений в данных симметрична и совпадает с таблицей лора', () => {
  const names: Record<string, string> = {
    ustav: 'Устав', pepel: 'Пепел', anarhiya: 'Анархия', kontur: 'Контур', oskolki: 'Осколки',
  };
  for (const a of FACTION_IDS) {
    for (const b of FACTION_IDS) {
      expect(FACTION_RELATIONS[a][b], `${a}→${b}`).toBe(
        a === b ? '—' : FACTION_RELATIONS[b][a],
      );
    }
  }
  const matrixRows = LORE.factions.content
    .split('\n')
    .filter((line) => line.startsWith('| **') && line.split('|').length === 8);
  expect(matrixRows).toHaveLength(FACTION_IDS.length);
  for (const a of FACTION_IDS) {
    const row = matrixRows.find((line) => line.startsWith(`| **${names[a]}** |`));
    expect(row, `строка матрицы для ${a}`).toBeDefined();
    const cells = (row ?? '').split('|').slice(2, 7).map((cell) => cell.trim());
    expect(cells).toEqual(FACTION_IDS.map((b) => FACTION_RELATIONS[a][b]));
  }
});
