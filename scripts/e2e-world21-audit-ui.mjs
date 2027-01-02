// E2E #21 аудит UI (P2/P3): прокрутка диалога NPC на телефонах, сводка О2, одна подсказка
// закрытой границы (Соль/Кузня, статусы О6/С6), склонения и тексты, порог Контура, предупреждение
// перед подземельем ниже рекомендуемого уровня. Синтетические профили, только временные данные.
// Запуск: E2E_BASE=http://localhost:4175/ node scripts/e2e-world21-audit-ui.mjs (preview сборки v4).
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.E2E_BASE || 'http://localhost:4175/';
const EXE = process.env.E2E_CHROMIUM_PATH || undefined;
const root = fileURLToPath(new URL('../.tmp/e2e-world21-audit-ui/', import.meta.url));
mkdirSync(root, { recursive: true });
const SHOTS = mkdtempSync(join(root, 'run-'));
console.log('E2E #21 audit UI:', SHOTS);

const checks = [];
const errors = [];
const check = (id, name, ok, detail = '') => {
  checks.push({ id, name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id} | ${name}${detail ? ' — ' + detail : ''}`);
};
const normalize = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const count = (text, needle) => normalize(text).split(needle).length - 1;
const inViewport = (box, vh) => Boolean(box && box.top >= 0 && box.bottom <= vh);

async function newHero(browser, name, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: 'ru-RU' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#hero-name', { timeout: 10000 });
  await page.fill('#hero-name', name);
  await page.getByRole('button', { name: 'Начать игру' }).click();
  await page.waitForSelector('.world-location-shell', { timeout: 10000 });
  return { ctx, page };
}

/** Мутирует временное сохранение и перезагружает страницу. */
async function reloadWith(page, mutate) {
  await page.evaluate(mutate);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.world-location-shell', { timeout: 10000 });
  await page.waitForTimeout(180);
}

async function readSave(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
}

async function npcScrollBoxes(page) {
  return page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
      };
    };
    return {
      scrollY: Math.round(window.scrollY),
      vh: window.innerHeight,
      tabs: box('.npc-tabs'),
      heading: box('.npc-panel .section-title'),
      questTitle: box('.quest-row[data-quest-id="qst_raiders"] .quest-title'),
      questDesc: box('.quest-row[data-quest-id="qst_raiders"] .quest-desc'),
    };
  });
}

const browser = await chromium.launch({ executablePath: EXE, headless: true });
try {
  // ---------- A. Мобильная прокрутка Мирона/О1 (360×800 и 390×844) ----------
  for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
    const tag = `${viewport.width}x${viewport.height}`;
    const { ctx, page } = await newHero(browser, `Скролл-${viewport.width}`, viewport);
    await page.locator('[data-npc-id="npc_overseer"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(120);
    const preScroll = await page.evaluate(() => Math.round(window.scrollY));
    await page.locator('[data-npc-id="npc_overseer"] [data-npc-role="quest"]').click();
    await page.waitForSelector('.npc-shell', { timeout: 10000 });
    await page.waitForTimeout(320);
    const state = await npcScrollBoxes(page);
    check(
      `A-${tag}-1`,
      'прокрутка локации не наследуется: видны вкладки и начало раздела «Задания»',
      preScroll > 500 && state.scrollY < preScroll && inViewport(state.tabs, state.vh) && inViewport(state.heading, state.vh),
      `scroll ${preScroll} → ${state.scrollY}, tabs ${state.tabs?.top}–${state.tabs?.bottom}, heading ${state.heading?.top}–${state.heading?.bottom}`,
    );
    check(
      `A-${tag}-2`,
      'видны заголовок О1 «Унять рейдеров» и цель «Победите трёх рейдеров»',
      inViewport(state.questTitle, state.vh) &&
        inViewport(state.questDesc, state.vh) &&
        state.questTitle?.text.includes('Унять рейдеров') &&
        state.questDesc?.text.includes('Победите трёх рейдеров'),
      `title ${state.questTitle?.top}–${state.questTitle?.bottom}, цель ${state.questDesc?.top}–${state.questDesc?.bottom}, vh ${state.vh}`,
    );
    check(
      `A-${tag}-3`,
      'заголовок раздела у Мирона — «Задания · Смотритель Мирон»',
      state.heading?.text.includes('Задания · Смотритель Мирон'),
      state.heading?.text,
    );
    await page.screenshot({ path: join(SHOTS, `A-${tag}-quests.png`) });

    // Переключение вкладки после прокрутки вниз: снова показываем начало раздела.
    await page.evaluate(() => window.scrollTo(0, 700));
    await page.evaluate(() => document.querySelector('[data-npc-tab="talk"]').click());
    await page.waitForTimeout(280);
    const talk = await page.evaluate(() => {
      const title = document.querySelector('.npc-panel .section-title');
      const r = title?.getBoundingClientRect();
      return { y: Math.round(window.scrollY), title: title?.textContent, top: r ? Math.round(r.top) : null, bottom: r ? Math.round(r.bottom) : null, vh: window.innerHeight };
    });
    check(
      `A-${tag}-4`,
      'переключение на «Разговор» показывает начало раздела, а не старую прокрутку',
      talk.title === 'Разговор' && talk.top !== null && talk.top >= 0 && talk.bottom <= talk.vh,
      `y ${talk.y}, заголовок ${talk.top}–${talk.bottom}`,
    );
    await page.evaluate(() => {
      window.scrollTo(0, 700);
      document.querySelector('[data-npc-tab="quests"]').click();
    });
    await page.waitForTimeout(320);
    const back = await npcScrollBoxes(page);
    check(
      `A-${tag}-5`,
      'возврат на «Задания» снова показывает заголовок и цель О1',
      inViewport(back.heading, back.vh) && inViewport(back.questTitle, back.vh) && inViewport(back.questDesc, back.vh),
      `scroll ${back.scrollY}, heading ${back.heading?.top}, title ${back.questTitle?.top}, цель ${back.questDesc?.top}`,
    );
    await ctx.close();
  }

  // ---------- A2. Десктоп: скроллится .npc-layout, а не окно ----------
  {
    const { ctx, page } = await newHero(browser, 'Скролл-ПК');
    await page.locator('[data-npc-id="npc_overseer"] [data-npc-role="quest"]').click();
    await page.waitForSelector('.npc-shell', { timeout: 10000 });
    await page.waitForTimeout(320);
    const opened = await page.evaluate(() => {
      const layout = document.querySelector('.npc-layout');
      const tabs = document.querySelector('.npc-tabs')?.getBoundingClientRect();
      const heading = document.querySelector('.npc-panel .section-title')?.getBoundingClientRect();
      return {
        y: Math.round(window.scrollY),
        layoutTop: Math.round(layout?.scrollTop ?? 0),
        overflowY: getComputedStyle(layout).overflowY,
        tabsTop: tabs ? Math.round(tabs.top) : null,
        headingTop: heading ? Math.round(heading.top) : null,
        vh: window.innerHeight,
      };
    });
    check(
      'A2-1',
      'десктоп: после открытия вкладки и заголовок в области просмотра',
      opened.overflowY === 'auto' && opened.y === 0 && opened.tabsTop !== null && opened.tabsTop >= 0 && opened.headingTop !== null && opened.headingTop > 0 && opened.headingTop < opened.vh,
      `layoutTop ${opened.layoutTop}, tabs ${opened.tabsTop}, heading ${opened.headingTop}, window ${opened.y}`,
    );
    await page.evaluate(() => { const l = document.querySelector('.npc-layout'); l.scrollTop = l.scrollHeight; });
    const deep = await page.evaluate(() => Math.round(document.querySelector('.npc-layout').scrollTop));
    await page.evaluate(() => document.querySelector('[data-npc-tab="talk"]').click());
    await page.waitForTimeout(280);
    const afterTalk = await page.evaluate(() => Math.round(document.querySelector('.npc-layout').scrollTop));
    check('A2-2', 'десктоп: переключение вкладки сбрасывает глубокую прокрутку .npc-layout', deep > 300 && afterTalk === 0, `layoutTop ${deep} → ${afterTalk}`);
    await page.evaluate(() => document.querySelector('[data-npc-tab="quests"]').click());
    await page.waitForTimeout(300);
    const again = await page.evaluate(() => {
      const layout = document.querySelector('.npc-layout');
      const tabs = document.querySelector('.npc-tabs')?.getBoundingClientRect();
      const heading = document.querySelector('.npc-panel .section-title')?.getBoundingClientRect();
      return { layoutTop: Math.round(layout.scrollTop), tabsTop: tabs ? Math.round(tabs.top) : null, headingTop: heading ? Math.round(heading.top) : null, vh: window.innerHeight };
    });
    check(
      'A2-3',
      'десктоп: возврат на «Задания» показывает вкладки и начало раздела',
      again.tabsTop !== null && again.tabsTop >= 0 && again.tabsTop < 200 && again.headingTop !== null && again.headingTop > 0 && again.headingTop < again.vh,
      `layoutTop ${again.layoutTop}, tabs ${again.tabsTop}, heading ${again.headingTop}`,
    );
    await page.screenshot({ path: join(SHOTS, 'A2-desktop-quests.png') });
    await ctx.close();
  }

  // ---------- B. Сводка О2 после осмотра носилок и модалка ----------
  {
    const { ctx, page } = await newHero(browser, 'Сводка');
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 1;
      s.character.exp = 0;
      s.locationId = 'loc_shelter12';
      s.quests = [{ id: 'qst_stretcher', status: 'completed', progress: 1, marks: ['obj_stretcher'] }];
      s.world.visited = ['loc_shelter12'];
      s.world.permits = [];
      s.gold = 100;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    const row = page.locator('.quest-row-btn[data-quest-id="qst_stretcher"]');
    const rowText = normalize(await row.innerText());
    const panelText = normalize(await page.locator('.quests-panel').innerText());
    check(
      'B1',
      'готовая О2 показывает получателя и место сдачи: «Сдать: Смотритель Мирон, Убежище 12»',
      rowText.includes('Готово к сдаче') && rowText.includes('Сдать: Смотритель Мирон, Убежище 12') && !rowText.includes('Где: Свалка') && !rowText.includes('Готово к сдаче · Смотритель Мирон'),
      rowText,
    );
    check('B2', 'в сводке готовой О2 нет «Где: Свалка»', !panelText.includes('Где: Свалка') && (await row.getAttribute('data-quest-ready')) === 'true' && (await page.locator('[data-quest-turnin="qst_stretcher"]').count()) === 1);
    await page.screenshot({ path: join(SHOTS, 'B1-quests-ready.png') });
    await row.click();
    await page.waitForSelector('.quest-modal[data-quest-modal="qst_stretcher"]', { timeout: 5000 });
    await page.waitForTimeout(450);
    const modalText = normalize(await page.locator('.quest-modal').innerText());
    check(
      'B3',
      'модалка О2: «Вернитесь к Смотрителю Мирону», награда «24 крышки»',
      modalText.includes('Вернитесь к Смотрителю Мирону и сдайте задание.') &&
        !modalText.includes('Смотритель Мирон и сдайте') &&
        modalText.includes('Награда: 90 опыта, 24 крышки') &&
        !modalText.includes('24 крышек'),
      modalText.slice(0, 320),
    );
    check(
      'B4',
      'модалка готовой О2 по-прежнему показывает выдающего и место',
      modalText.includes('Выдаёт: Смотритель Мирон, Убежище 12') && modalText.toUpperCase().includes('ЗАДАНИЕ О2 · ГОТОВО К СДАЧЕ'),
    );
    await page.screenshot({ path: join(SHOTS, 'B2-quest-modal.png') });
    await page.getByRole('button', { name: 'Понятно' }).click();
    await page.waitForTimeout(150);

    // Счётчик «1 активное / 2 активных / 5 активных» и активная строка с целью.
    const activeQuest = (id) => ({ id, status: 'active', progress: 0, marks: [] });
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.quests = [{ id: 'qst_raiders', status: 'active', progress: 0, marks: [] }];
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    const activeRow = normalize(await page.locator('.quest-row-btn[data-quest-id="qst_raiders"]').innerText());
    const one = normalize(await page.locator('[data-active-quests]').innerText());
    check(
      'B5',
      '1 активное задание: «1 активное», у активной строки остаётся цель «Где: …»',
      one === '1 активное' && activeRow.includes('В работе · Смотритель Мирон') && activeRow.includes('Где:') && !activeRow.includes('Сдать:'),
      `${one} | ${activeRow}`,
    );
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.quests = [
        { id: 'qst_raiders', status: 'active', progress: 0, marks: [] },
        { id: 'qst_stretcher', status: 'active', progress: 0, marks: [] },
      ];
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    const two = normalize(await page.locator('[data-active-quests]').innerText());
    check('B6', '2 активных задания: «2 активных»', two === '2 активных', two);
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.quests = ['qst_raiders', 'qst_stretcher', 'qst_serum', 'qst_visit_medic', 'qst_water_seal'].map((id) => ({
        id, status: 'active', progress: 0, marks: [],
      }));
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    const five = normalize(await page.locator('[data-active-quests]').innerText());
    check('B7', '5 активных заданий: «5 активных»', five === '5 активных', five);
    await ctx.close();
  }

  // ---------- C. Предупреждение перед подземельем ниже рекомендуемого уровня ----------
  {
    const { ctx, page } = await newHero(browser, 'Подземелье-1');
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 1;
      s.character.exp = 0;
      s.locationId = 'loc_dump';
      s.world.visited = ['loc_shelter12', 'loc_dump'];
      s.world.encounters = {};
      s.dungeon = null;
      s.gold = 100;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    const dungeonCard = normalize(await page.locator('.dungeon-card[data-dungeon-id="dungeon_ashfield"]').innerText());
    const locText = normalize(await page.locator('.world-location-shell').innerText());
    check('C1', 'карточка Пепелища: «Уровни 4–6» без «Уровни ур.»', dungeonCard.includes('Уровни 4–6') && !dungeonCard.includes('Уровни ур.') && !locText.includes('Уровни ур.') && !locText.includes('..'), dungeonCard.slice(0, 80));
    await page.locator('[data-dungeon-enter="dungeon_ashfield"]').click();
    await page.waitForSelector('[data-dungeon-warning="dungeon_ashfield"]', { timeout: 5000 });
    const warn = normalize(await page.locator('[data-dungeon-warning="dungeon_ashfield"]').innerText());
    const focusAction = await page.evaluate(() => document.activeElement?.getAttribute('data-dungeon-action'));
    check(
      'C2',
      'на 1-м уровне показано подтверждение: диапазон 4–6, сложность, потеря прогресса, добыча остаётся',
      warn.includes('Рекомендуемые уровни: 4–6') &&
        warn.includes('сложнее') &&
        warn.includes('прогресс похода потеряется') &&
        warn.includes('добыча останется') &&
        warn.includes('Отмена') &&
        warn.includes('Войти всё равно') &&
        (await page.locator('.dungeon-shell').count()) === 0 &&
        (await readSave(page)).dungeon === null,
      warn.slice(0, 260),
    );
    check('C3', 'фокус в предупреждении — на «Отмене»', focusAction === 'cancel', String(focusAction));
    await page.waitForTimeout(450);
    await page.screenshot({ path: join(SHOTS, 'C1-dungeon-warning.png') });
    await page.locator('[data-dungeon-action="cancel"]').click();
    await page.waitForTimeout(200);
    check('C4', '«Отмена» закрывает предупреждение и не запускает поход', (await page.locator('[data-dungeon-warning]').count()) === 0 && (await page.locator('.world-location-shell').count()) === 1 && (await readSave(page)).dungeon === null);
    await page.locator('[data-dungeon-enter="dungeon_ashfield"]').click();
    await page.waitForSelector('[data-dungeon-action="enter"]', { timeout: 5000 });
    await page.locator('[data-dungeon-action="enter"]').click();
    await page.waitForSelector('.dungeon-shell', { timeout: 10000 });
    await page.waitForTimeout(250);
    const entered = await readSave(page);
    check(
      'C5',
      '«Войти всё равно» пускает в Пепелище на 1-м уровне: 4 комнаты, поход создан',
      (await page.locator('.dungeon-rooms .dungeon-room').count()) === 4 && Boolean(entered.dungeon),
      `dungeon=${entered.dungeon ? entered.dungeon.dungeonId : 'null'}`,
    );
    await page.screenshot({ path: join(SHOTS, 'C2-dungeon-entered.png') });
    await ctx.close();
  }
  {
    const { ctx, page } = await newHero(browser, 'Подземелье-4');
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 4;
      s.character.exp = 0;
      s.locationId = 'loc_dump';
      s.world.visited = ['loc_shelter12', 'loc_dump'];
      s.world.encounters = {};
      s.dungeon = null;
      s.gold = 100;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    await page.locator('[data-dungeon-enter="dungeon_ashfield"]').click();
    let direct = true;
    try {
      await page.waitForSelector('.dungeon-shell', { timeout: 5000 });
    } catch {
      direct = false;
    }
    check('C6', 'в диапазоне (уровень 4): вход как раньше, без предупреждения', direct && (await page.locator('[data-dungeon-warning]').count()) === 0 && (await page.locator('.dungeon-shell').count()) === 1);
    await ctx.close();
  }

  // ---------- D. Закрытая граница: Соль и О6, статусы до/в работе/после ----------
  {
    const { ctx, page } = await newHero(browser, 'Граница-Соль');
    const saltBase = () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 10;
      s.character.exp = 0;
      s.locationId = 'loc_dead_forest';
      s.world.visited = ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest'];
      s.world.permits = [];
      s.quests = [];
      s.gold = 0;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    };
    await reloadWith(page, saltBase);
    const hintText = normalize(await page.locator('[data-boundary-hint="location"]').innerText());
    const road = page.locator('.travel-btn[data-travel-to="loc_salt_tract"]');
    const roadTitle = await road.getAttribute('title');
    check(
      'D1',
      'Соль на 10-м без О6: одна подсказка с заданием, Мироном, Убежищем 12 и постом в Мёртвом лесу',
      (await page.locator('[data-boundary-hint="location"]').count()) === 1 &&
        hintText.includes('Нужен допуск Соли') &&
        hintText.includes('О6 «Водяная печать»') &&
        hintText.includes('у Смотрителя Мирона') &&
        hintText.includes('Убежище 12') &&
        hintText.includes('«Предъявить водяную печать»') &&
        hintText.includes('Мёртвый лес') &&
        count(hintText, 'допуск Соли') === 1 &&
        !hintText.includes('Для перехода нужно') &&
        !hintText.includes('..') &&
        !normalize(await page.locator('.world-location-shell').innerText()).includes('Закрытые дороги'),
      hintText,
    );
    check(
      'D2',
      'кнопка Соляного тракта disabled, понятный title с О6 и Мироном',
      (await road.isDisabled()) && Boolean(roadTitle) && roadTitle.includes('О6') && roadTitle.includes('Смотрителя Мирона') && roadTitle.includes('Убежище 12'),
      String(roadTitle),
    );
    await page.screenshot({ path: join(SHOTS, 'D1-salt-hint-location.png') });

    // Карта: та же одна подсказка, без «Нужно: допуск» и без повторов.
    await page.getByRole('button', { name: 'Карта' }).click();
    await page.waitForSelector('.world-map-canvas', { timeout: 5000 });
    await page.locator('.map-road-btn', { hasText: 'Соляной тракт' }).click();
    await page.waitForTimeout(300);
    const mapHint = normalize(await page.locator('[data-boundary-hint="map"]').innerText());
    const mapPanel = normalize(await page.locator('.map-panel').innerText());
    const mapTravel = page.locator('.map-panel .travel-btn');
    const mapTitle = await mapTravel.getAttribute('title');
    check(
      'D3',
      'карта: одна подсказка с О6 вместо трёх повторов «нужен допуск»',
      (await page.locator('[data-boundary-hint="map"]').count()) === 1 &&
        mapHint.includes('О6 «Водяная печать»') &&
        mapHint.includes('Смотрителя Мирона') &&
        mapHint.includes('Убежище 12') &&
        count(mapHint, 'допуск Соли') === 1 &&
        !mapPanel.includes('Нужно: допуск') &&
        !mapPanel.includes('Для перехода нужно') &&
        mapHint === hintText.replace(/^Соляной тракт:\s*/, '') &&
        (await mapTravel.isDisabled()) &&
        Boolean(mapTitle) &&
        mapTitle.includes('О6'),
      mapHint,
    );
    await page.screenshot({ path: join(SHOTS, 'D2-salt-hint-map.png') });
    await page.getByRole('button', { name: 'К локации' }).click();
    await page.waitForSelector('.world-location-shell', { timeout: 5000 });

    // О6 в работе: подсказка про пост; затем пост выдаёт допуск и подсказка исчезает.
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 10;
      s.character.exp = 0;
      s.locationId = 'loc_dead_forest';
      s.world.visited = ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest'];
      s.world.permits = [];
      s.quests = [{ id: 'qst_water_seal', status: 'active', progress: 0, marks: [] }];
      s.gold = 0;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    const activeHint = normalize(await page.locator('[data-boundary-hint="location"]').innerText());
    check(
      'D4',
      'О6 в работе: подсказка про пост в Мёртвом лесу, без «возьмите задание»',
      activeHint.includes('Задание О6 «Водяная печать» в работе') &&
        activeHint.includes('выполните пост «Предъявить водяную печать»') &&
        activeHint.includes('Мёртвый лес') &&
        !activeHint.includes('возьмите задание') &&
        !activeHint.includes('..') &&
        (await page.locator('[data-boundary-hint="location"]').count()) === 1,
      activeHint,
    );
    await page.screenshot({ path: join(SHOTS, 'D3-salt-active.png') });
    await page.locator('[data-post-id="qst_water_seal"] button').click();
    await page.waitForTimeout(800);
    const afterSalt = await readSave(page);
    check(
      'D5',
      'О6 выполнен на посту: допуск Соли, награда, подсказка и замок исчезли',
      JSON.stringify(afterSalt.world.permits) === JSON.stringify(['salt']) &&
        afterSalt.quests.find((q) => q.id === 'qst_water_seal')?.status === 'rewarded' &&
        (await page.locator('[data-boundary-hint]').count()) === 0 &&
        (await road.isEnabled()),
      `permits=${JSON.stringify(afterSalt.world.permits)}`,
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    await page.waitForTimeout(200);
    check(
      'D6',
      'после О6 и перезагрузки: подсказки нет, дорога открыта',
      (await page.locator('[data-boundary-hint]').count()) === 0 && (await page.locator('.travel-btn[data-travel-to="loc_salt_tract"]').isEnabled()),
    );
    await ctx.close();
  }

  // ---------- E. Закрытая граница: Кузня и С6, статусы до/в работе/после, только уровень ----------
  {
    const { ctx, page } = await newHero(browser, 'Граница-Кузня');
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 20;
      s.character.exp = 0;
      s.locationId = 'loc_glass_waste';
      s.world.visited = ['loc_shelter12', 'loc_dead_forest', 'loc_salt_tract', 'loc_salt', 'loc_chem_floodplain', 'loc_glass_waste'];
      s.world.permits = ['salt'];
      s.quests = [];
      s.gold = 0;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    const kHint = normalize(await page.locator('[data-boundary-hint="location"]').innerText());
    const kRoad = page.locator('.travel-btn[data-travel-to="loc_slag_hills"]');
    const kTitle = await kRoad.getAttribute('title');
    check(
      'E1',
      'Кузня на 20-м с Солью, но без С6: одна подсказка с Радой, Солью и постом в Стеклянной пустоши',
      (await page.locator('[data-boundary-hint="location"]').count()) === 1 &&
        kHint.includes('Нужен допуск Кузни') &&
        kHint.includes('С6 «Груз для литейной»') &&
        kHint.includes('у Караванщицы Рады') &&
        kHint.includes('в локации «Соль»') &&
        kHint.includes('«Сверить груз»') &&
        kHint.includes('Стеклянная пустошь') &&
        !kHint.includes('допуск Соли') &&
        !kHint.includes('..') &&
        count(kHint, 'допуск Кузни') === 1,
      kHint,
    );
    check(
      'E2',
      'кнопка Шлаковых холмов disabled, title с С6 и Радой',
      (await kRoad.isDisabled()) && Boolean(kTitle) && kTitle.includes('С6') && kTitle.includes('Караванщицы Рады'),
      String(kTitle),
    );
    await page.screenshot({ path: join(SHOTS, 'E1-kuznya-hint.png') });

    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.quests = [{ id: 'qst_cargo', status: 'active', progress: 0, marks: [] }];
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    const kActive = normalize(await page.locator('[data-boundary-hint="location"]').innerText());
    check(
      'E3',
      'С6 в работе: подсказка про пост «Сверить груз», без «возьмите задание»',
      kActive.includes('Задание С6 «Груз для литейной» в работе') &&
        kActive.includes('выполните пост «Сверить груз»') &&
        kActive.includes('Стеклянная пустошь') &&
        !kActive.includes('возьмите задание') &&
        !kActive.includes('..'),
      kActive,
    );
    await page.locator('[data-post-id="qst_cargo"] button').click();
    await page.waitForTimeout(800);
    const afterK = await readSave(page);
    check(
      'E4',
      'С6 выполнен на посту: оба допуска, награда, подсказка и замок исчезли',
      JSON.stringify(afterK.world.permits) === JSON.stringify(['salt', 'kuznya']) &&
        afterK.quests.find((q) => q.id === 'qst_cargo')?.status === 'rewarded' &&
        (await page.locator('[data-boundary-hint]').count()) === 0 &&
        (await kRoad.isEnabled()),
      `permits=${JSON.stringify(afterK.world.permits)}`,
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    await page.waitForTimeout(200);
    check(
      'E5',
      'после С6 и перезагрузки: подсказки нет, дорога в Шлаковые холмы открыта',
      (await page.locator('[data-boundary-hint]').count()) === 0 && (await page.locator('.travel-btn[data-travel-to="loc_slag_hills"]').isEnabled()),
    );

    // Не хватает только уровня: оба допуска есть, герой 11-й.
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 11;
      s.character.exp = 0;
      s.locationId = 'loc_glass_waste';
      s.world.visited = ['loc_shelter12', 'loc_dead_forest', 'loc_salt_tract', 'loc_salt', 'loc_chem_floodplain', 'loc_glass_waste'];
      s.world.permits = ['salt', 'kuznya'];
      s.quests = [];
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    const lvlHint = normalize(await page.locator('[data-boundary-hint="location"]').innerText());
    check(
      'E6',
      'не хватает только уровня: подсказка только про 20-й уровень, без допусков и заданий',
      lvlHint.includes('Для перехода нужен 20-й уровень, а у героя сейчас 11-й.') &&
        !lvlHint.includes('допуск') &&
        !lvlHint.includes('С6') &&
        !lvlHint.includes('О6') &&
        (await page.locator('.travel-btn[data-travel-to="loc_slag_hills"]').isDisabled()),
      lvlHint,
    );
    await ctx.close();
  }

  // ---------- F. Тексты и склонения в Кузне, у Мастера Реле и на экране заданий ----------
  {
    const { ctx, page } = await newHero(browser, 'Кузня-Реле');
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 20;
      s.character.exp = 0;
      s.character.faction = null;
      s.character.hasSworn = false;
      s.locationId = 'loc_kuznya';
      s.world.visited = ['loc_shelter12', 'loc_dead_forest', 'loc_salt_tract', 'loc_salt', 'loc_chem_floodplain', 'loc_glass_waste', 'loc_slag_hills', 'loc_kuznya'];
      s.world.permits = ['salt', 'kuznya'];
      s.quests = [];
      s.gold = 500;
      s.dungeon = null;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    const kuznyaText = normalize(await page.locator('.world-location-shell').innerText());
    const kuznyaDungeon = normalize(await page.locator('.dungeon-card').first().innerText());
    check(
      'F1',
  'экран Кузни: «Уровни 24–26» (task-28), нет «Уровни ур.» и двойных точек',
  kuznyaDungeon.includes('Уровни 24–26') && !kuznyaText.includes('Уровни ур.') && !kuznyaText.includes('..'),
      kuznyaDungeon.slice(0, 90),
    );
    await page.screenshot({ path: join(SHOTS, 'F1-kuznya-location.png') });
    await page.locator('[data-npc-id="npc_rep_kontur"] [data-npc-role="representative"]').click();
    await page.waitForSelector('.npc-shell', { timeout: 10000 });
    await page.waitForTimeout(300);
    const oath = normalize(await page.locator('.oath-panel').innerText());
    check(
      'F2',
      'Мастер Реле в v4: порог 20, без общего порога 11',
      oath.includes('Присяга доступна с 20-го уровня') && !oath.includes('11-го') && oath.includes('Мастера Реле') && oath.includes('Кузне'),
      oath.slice(0, 280),
    );
    check(
      'F3',
      'Мастер Реле: пояснение суммарного +4 к максимуму заряда (+2 Контур и +2 от +1 интеллекта)',
      oath.includes('Максимум заряда растёт суммарно на +4: +2 от бонуса Контура и ещё +2 от +1 интеллекта.') &&
        (await page.locator('[data-oath-charge-note="kontur"]').count()) === 1 &&
        !oath.includes('..'),
      oath.slice(0, 420),
    );
    await page.screenshot({ path: join(SHOTS, 'F2-rele-oath.png') });
    await ctx.close();
  }
  {
    const { ctx, page } = await newHero(browser, 'Устав-11');
    await reloadWith(page, () => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 20;
      s.character.exp = 0;
      s.character.faction = null;
      s.character.hasSworn = false;
      s.locationId = 'loc_shelter12';
      s.world.visited = ['loc_shelter12'];
      s.world.permits = [];
      s.quests = [];
      s.gold = 500;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    await page.locator('[data-npc-id="npc_rep_ustav"] [data-npc-role="representative"]').click();
    await page.waitForSelector('.npc-shell', { timeout: 10000 });
    await page.waitForTimeout(300);
    const ustav = normalize(await page.locator('.oath-panel').innerText());
    check(
      'F4',
      'остальные фракции в v4 сохраняют порог 11 и не показывают пояснение Контура',
      ustav.includes('Присяга доступна с 11-го уровня') && !ustav.includes('с 20-го уровня') && !ustav.includes('+4'),
      ustav.slice(0, 220),
    );
    check('F5', 'вкладка Устава не содержит пояснения о заряде Контура', (await page.locator('[data-oath-charge-note]').count()) === 0);
    await page.screenshot({ path: join(SHOTS, 'F3-ustav-oath.png') });
    await ctx.close();
  }
} catch (e) {
  console.error('E2E AUDIT UI ERROR:', e);
  process.exitCode = 1;
} finally {
  await browser.close();
  console.log('\nCONSOLE ERRORS:', errors.length ? errors : 'нет');
  const failed = checks.filter((c) => !c.ok);
  console.log(`CHECKS: ${checks.length - failed.length}/${checks.length}`);
  if (errors.length > 0) process.exitCode = 1;
  if (failed.length) {
    console.log('FAILED:', failed.map((f) => `${f.id} ${f.name}`));
    process.exitCode = 1;
  }
}
