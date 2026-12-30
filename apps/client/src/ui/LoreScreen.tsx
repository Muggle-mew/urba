import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { LORE, LORE_TAB_IDS } from '@urba/shared';
import type { LoreTabId } from '@urba/shared';
import { parseLore } from './loreFormat';
import type { LoreBlock, LoreInline } from './loreFormat';
import './lore.css';

/**
 * Экран «Лор» (#12, PR7): семь вкладок из LORE.
 *
 * Раскладка (граница — 900px, как в styles.css):
 * - десктоп: вертикальный список вкладок слева, контент справа; экран занимает окно
 *   целиком (100vh), прокручивается только панель контента;
 * - телефон: горизонтальный ряд вкладок с прокруткой, контент под ним;
 *   прокручивается вся страница, таблицы скроллятся внутри своей обёртки.
 *
 * Клавиатура: ←/→ (и ↑/↓ на десктопе) переключают вкладки, Home/End — первая/последняя,
 * Escape или кнопка «Назад» — onClose. Фокус после открытия — на активной вкладке.
 *
 * Пропса initialTab задаёт только стартовую вкладку; дальнейшее переключение — внутри.
 */
export interface LoreScreenProps {
  initialTab?: LoreTabId;
  onClose: () => void;
}

/** Должно совпадать с медиазапросом в lore.css. */
const DESKTOP_MEDIA = '(min-width: 900px)';
const TOTAL_TABS = LORE_TAB_IDS.length;

function resolveTab(tab: LoreTabId | undefined): LoreTabId {
  if (tab && LORE_TAB_IDS.includes(tab)) return tab;
  return LORE_TAB_IDS[0] ?? 'history';
}

/** Отслеживает десктопную раскладку, чтобы aria-orientation и ↑/↓ совпадали с CSS. */
function useDesktopLayout(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(DESKTOP_MEDIA).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(DESKTOP_MEDIA);
    const handleChange = () => setIsDesktop(media.matches);
    handleChange();
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  return isDesktop;
}

/** Выводит инлайн-узлы дерева. Текст идёт текстовыми узлами React — без HTML-строк. */
function renderInline(nodes: LoreInline[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case 'text':
        return node.text;
      case 'strong':
        return (
          <strong key={key} className="lore-strong">
            {renderInline(node.children, key)}
          </strong>
        );
      case 'code':
        return (
          <code key={key} className="lore-code">
            {node.text}
          </code>
        );
      default:
        return null;
    }
  });
}

/** Текст инлайн-узлов без разметки — для доступных подписей (например, aria-label таблицы). */
function inlineToText(nodes: LoreInline[]): string {
  return nodes
    .map((node) => (node.type === 'strong' ? inlineToText(node.children) : node.text))
    .join('');
}

type LoreTableBlock = Extract<LoreBlock, { type: 'table' }>;

/**
 * Таблица в горизонтально прокручиваемой обёртке. Первая колонка — заголовок строки
 * (`th scope="row"`), поэтому матрица отношений читается и по строке, и по колонке.
 * Обёртка фокусируема: с клавиатуры её можно прокрутить стрелками.
 */
function LoreTable({ block }: { block: LoreTableBlock }) {
  // Подпись региона уникальна для каждой таблицы: по названиям колонок («Фракция, Смысл, …»
  // и «Устав, Пепел, …» у матрицы) — так две таблицы не дублируют имя ориентира.
  const columnsLabel = block.header
    .map((cell) => inlineToText(cell))
    .filter((text) => text.length > 0)
    .join(', ');
  return (
    <div
      className="lore-table-wrap"
      role="region"
      aria-label={columnsLabel ? `Таблица: ${columnsLabel}` : 'Таблица'}
      tabIndex={0}
    >
      <table className="lore-table">
        <thead>
          <tr>
            {block.header.map((cell, column) => (
              <th key={`col-${column}`} scope="col">
                {renderInline(cell, `head-${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr key={`row-${rowIndex}`}>
              {row.map((cell, column) => {
                const key = `cell-${rowIndex}-${column}`;
                return column === 0 ? (
                  <th key={key} scope="row">
                    {renderInline(cell, key)}
                  </th>
                ) : (
                  <td key={key}>{renderInline(cell, key)}</td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Рендерит разобранные блоки контента вкладки. `##` → h3, `###` → h4 под заголовком раздела h2. */
function LoreBlocks({ blocks }: { blocks: LoreBlock[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        const key = `block-${index}`;
        switch (block.type) {
          case 'heading': {
            const Tag = block.level === 2 ? 'h3' : 'h4';
            return (
              <Tag key={key} className={block.level === 2 ? 'lore-heading' : 'lore-subheading'}>
                {renderInline(block.children, key)}
              </Tag>
            );
          }
          case 'paragraph':
            return (
              <p key={key} className="lore-p">
                {renderInline(block.children, key)}
              </p>
            );
          case 'list':
            return (
              <ul key={key} className="lore-list" role="list">
                {block.items.map((item, itemIndex) => {
                  const itemKey = `${key}-item-${itemIndex}`;
                  return <li key={itemKey}>{renderInline(item, itemKey)}</li>;
                })}
              </ul>
            );
          case 'table':
            return <LoreTable key={key} block={block} />;
          case 'code':
            return (
              <pre key={key} className="lore-pre">
                <code>{block.text}</code>
              </pre>
            );
          default:
            return null;
        }
      })}
    </>
  );
}

export function LoreScreen({ initialTab, onClose }: LoreScreenProps) {
  const [activeTab, setActiveTab] = useState<LoreTabId>(() => resolveTab(initialTab));
  const isDesktop = useDesktopLayout();
  const tabRefs = useRef<Partial<Record<LoreTabId, HTMLButtonElement | null>>>({});
  const didInitialFocus = useRef(false);
  const activeIndex = LORE_TAB_IDS.indexOf(activeTab);

  // Контент статичен: разбираем все семь вкладок один раз. Скрытые панели остаются
  // в DOM с атрибутом hidden, чтобы aria-controls у каждой вкладки вёл на существующий элемент.
  const blocksByTab = useMemo(() => {
    const parsed = {} as Record<LoreTabId, LoreBlock[]>;
    for (const tab of LORE_TAB_IDS) parsed[tab] = parseLore(LORE[tab].content);
    return parsed;
  }, []);

  // Экран открывается как отдельное представление: на телефоне не начинаем с середины страницы.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // Фокус на активной вкладке после открытия: стрелки и Escape работают сразу.
  // preventScroll — чтобы фокус не дёргал прокрутку при монтировании.
  useEffect(() => {
    if (didInitialFocus.current) return;
    didInitialFocus.current = true;
    tabRefs.current[activeTab]?.focus({ preventScroll: true });
  }, [activeTab]);

  // Escape закрывает экран, даже если фокус ушёл с вкладок (например, на панель или таблицу).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const selectTab = (tab: LoreTabId, moveFocus: boolean) => {
    setActiveTab(tab);
    if (moveFocus) tabRefs.current[tab]?.focus();
  };

  const handleTabListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = (delta: number): LoreTabId | undefined => {
      const nextIndex = (activeIndex + delta + TOTAL_TABS) % TOTAL_TABS;
      return LORE_TAB_IDS[nextIndex];
    };

    let nextTab: LoreTabId | undefined;
    switch (event.key) {
      case 'ArrowRight':
        nextTab = step(1);
        break;
      case 'ArrowLeft':
        nextTab = step(-1);
        break;
      // Вертикальные стрелки — только в десктопной раскладке; на телефоне они листают страницу.
      case 'ArrowDown':
        if (!isDesktop) return;
        nextTab = step(1);
        break;
      case 'ArrowUp':
        if (!isDesktop) return;
        nextTab = step(-1);
        break;
      case 'Home':
        nextTab = LORE_TAB_IDS[0];
        break;
      case 'End':
        nextTab = LORE_TAB_IDS[TOTAL_TABS - 1];
        break;
      default:
        return;
    }

    event.preventDefault();
    if (nextTab) selectTab(nextTab, true);
  };

  return (
    <div className="lore-screen">
      <header className="top-bar lore-topbar">
        <div className="logo">
          <span className="logo-mark" aria-hidden="true">
            ✦
          </span>{' '}
          URBA <span className="logo-sub">Пустоши</span>
        </div>
        <div className="lore-topbar-right">
          <span className="lore-keyhint" aria-hidden="true">
            Стрелки — разделы · Esc — назад
          </span>
          <button
            type="button"
            className="btn btn-ghost lore-back"
            onClick={onClose}
            aria-label="Назад"
            title="Назад (Esc)"
          >
            <span aria-hidden="true">←</span> Назад
          </button>
        </div>
      </header>

      <main className="lore-main">
        <div className="lore-head">
          <div className="lore-kicker">Кодекс пустоши</div>
          <h1 className="lore-title">Лор</h1>
          <p className="lore-lead">Семь разделов о мире после Стеклянной ночи.</p>
        </div>

        <div className="lore-layout">
          <div
            className="lore-tabs"
            role="tablist"
            aria-label="Разделы лора"
            aria-orientation={isDesktop ? 'vertical' : 'horizontal'}
            onKeyDown={handleTabListKeyDown}
          >
            {LORE_TAB_IDS.map((tab, index) => {
              const selected = tab === activeTab;
              return (
                <button
                  key={tab}
                  ref={(element) => {
                    tabRefs.current[tab] = element;
                  }}
                  type="button"
                  role="tab"
                  id={`lore-tab-${tab}`}
                  className={`lore-tab${selected ? ' is-active' : ''}`}
                  aria-selected={selected}
                  aria-controls={`lore-panel-${tab}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => selectTab(tab, false)}
                >
                  <span className="lore-tab-label">{LORE[tab].title}</span>
                  <span className="lore-tab-index" aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                </button>
              );
            })}
          </div>

          {LORE_TAB_IDS.map((tab, index) => {
            const selected = tab === activeTab;
            return (
              <section
                key={tab}
                className="lore-panel"
                id={`lore-panel-${tab}`}
                role="tabpanel"
                aria-labelledby={`lore-tab-${tab}`}
                tabIndex={0}
                hidden={!selected}
              >
                <header className="lore-panel-head">
                  <div className="lore-panel-kicker">
                    Раздел {index + 1} из {TOTAL_TABS}
                  </div>
                  <h2 className="lore-panel-title">{LORE[tab].title}</h2>
                </header>
                <div className="lore-doc">
                  <LoreBlocks blocks={blocksByTab[tab]} />
                </div>
              </section>
            );
          })}
        </div>
      </main>
    </div>
  );
}
