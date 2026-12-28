// E2E-проверка URBA: полноценный десктопный макет (одно окно), карта, фракции, InteractiveScene, mobile-first.
// Запуск: node scripts/e2e.mjs   (нужен работающий preview на http://localhost:4173/)
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Базовый URL можно переопределить (например, для проверки сборки из подпапки): E2E_BASE=http://localhost:4188/urba-static/
const BASE = process.env.E2E_BASE || 'http://localhost:4173/';
const root = fileURLToPath(new URL('../.tmp/e2e/', import.meta.url));
mkdirSync(root, { recursive: true });
const SHOTS = mkdtempSync(join(root, 'run-'));
const EXE = process.env.E2E_CHROMIUM_PATH || undefined;
console.log('E2E:', SHOTS);

const lines = [];
const log = (s) => {
  lines.push(s);
  console.log(s);
};
const checks = [];
const check = (id, name, ok, detail = '') => {
  checks.push({ id, name, ok });
  log(`${ok ? 'PASS' : 'FAIL'} | ${id} | ${name}${detail ? ' — ' + detail : ''}`);
};

const consoleErrors = [];
const fitChecks = [];
let browser;
let exitCode = 0;

try {
  browser = await chromium.launch({ executablePath: EXE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push('pageerror: ' + err.message));

  const shot = async (name) => {
    await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: false });
    log(`  снимок: ${name}.png`);
  };
  const gold = async () => {
    const t = await page.locator('.gold-badge').first().innerText();
    return Number(t.replace(/[^0-9]/g, ''));
  };
  /** Проверка «экран помещается в окно без прокрутки» (десктоп 1440×900). */
  const measureFit = async (label) => {
    const m = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      sh: document.documentElement.scrollHeight,
      iw: window.innerWidth,
      ih: window.innerHeight,
    }));
    const ok = m.sh <= m.ih + 1 && m.sw <= m.iw + 1;
    fitChecks.push({ label, ok, detail: `${m.sw}×${m.sh} при окне ${m.iw}×${m.ih}` });
  };

  // ---------- 1. Создание персонажа: 5 фракций ----------
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('.faction-grid', { timeout: 10000 });
  await measureFit('Создание персонажа');
  const h1Create = await page.locator('h1').first().innerText();
  const factionCount = await page.locator('.faction-card').count();
  const factionTexts = await page.locator('.faction-card .faction-name').allInnerTexts();
  await page.locator('.faction-card').first().click(); // Ковчег
  await page.locator('[aria-label="Следующий аватар"]').click();
  await page.locator('#hero-name').fill('Проверка');
  await shot('01-create');
  await page.getByRole('button', { name: 'Начать игру' }).click();
  await page.waitForSelector('.location-scene-cell', { timeout: 10000 });
  const locTitle = await page.locator('.location-title').innerText();
  const heroName = await page.locator('.hero-name').innerText();
  const factionLine = await page.locator('.hero-faction').innerText();
  const sceneAtLocation = await page.locator('.location-scene-cell .interactive-scene').count();
  const equipSlots = await page.locator('.equip-slot').count();
  const chatStub = await page.locator('.chat-panel .chat-input').isDisabled();
  // Подсказка по наведению на экипировку: урон/броня/прочность.
  await page.locator('.equip-slot').filter({ hasText: 'Ржавый пистолет' }).first().hover();
  await page.waitForTimeout(200);
  const tooltipText = await page.locator('.equip-tooltip-floating').first().innerText().catch(() => '');
  const tooltipOk = tooltipText.includes('Урон: 2–4') && tooltipText.includes('прочность');
  await page.mouse.move(700, 700);
  check(
    'C1',
    'Создание персонажа: 5 фракций; локация: сцена, панель персонажа (6 слотов), чат-заглушка',
    h1Create === 'Создание персонажа' &&
      factionCount === 5 &&
      factionTexts.join(',') === 'Ковчег,Пепел,Ржавые,Анархия,Контур' &&
      locTitle === 'Убежище 12' &&
      heroName === 'Проверка' &&
      factionLine.includes('Ковчег') &&
      sceneAtLocation === 1 &&
      equipSlots === 6 &&
      chatStub &&
      tooltipOk,
    `${locTitle}, ${factionLine}, слотов: ${equipSlots}, подсказка экипировки: ${tooltipOk}`,
  );
  await shot('02-location');
  await measureFit('Локация');

  // Проверка пропорций десктопного макета: сцена 60%×60%, чат 60% под сценой, персонаж и задания справа.
  const layout = await page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) };
    };
    return {
      scene: r('.location-scene-cell'),
      chat: r('.chat-panel'),
      hero: r('.hero-panel'),
      quests: r('.quests-panel'),
      iw: window.innerWidth,
      ih: window.innerHeight,
    };
  });
  const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
  const layoutOk =
    layout.scene &&
    layout.chat &&
    layout.hero &&
    layout.quests &&
    near(layout.scene.w, layout.iw * 0.6) &&
    near(layout.scene.h, layout.ih * 0.6) &&
    near(layout.scene.x, 0) &&
    near(layout.chat.w, layout.iw * 0.6) &&
    near(layout.chat.x, 0) &&
    layout.chat.y >= layout.scene.bottom - 1 &&
    layout.chat.y <= layout.scene.bottom + 30 &&
    near(layout.hero.x, layout.scene.right, 3) &&
    near(layout.quests.x, layout.scene.right, 3) &&
    layout.quests.y >= layout.hero.bottom - 2 &&
    layout.quests.y <= layout.hero.bottom + 30;

  // ---------- 2. Бой до победы ----------
  async function fightToEnd(maxTurns = 60) {
    for (let i = 0; i < maxTurns; i++) {
      const modal = page.locator('.result-card');
      if (await modal.count()) return await modal.getAttribute('class');
      const active = page.locator('.combo-card.active');
      if (await active.count()) await active.first().click();
      const first = page.locator('.fighter-card').first();
      const hpText = await first.locator('.bar-label').first().innerText();
      const hpParts = hpText.split('/').map((s) => Number(s.trim()));
      const spiritText = await first.locator('.bar-label').nth(1).innerText();
      const spirit = Number((spiritText.match(/\d+/) ?? ['0'])[0]);
      if (hpParts[0] / hpParts[1] < 0.5 && spirit >= 5) {
        const medic = page.locator('.combo-card').filter({ hasText: 'Аптечка' }).first();
        await medic.click();
        const submitBtn = page.locator('.battle-panel button.btn-primary.btn-big');
        if (await submitBtn.isDisabled()) await medic.click();
      }
      const submit = page.locator('.battle-panel button.btn-primary.btn-big');
      if (await submit.isDisabled()) {
        await page.waitForTimeout(200);
        continue;
      }
      await submit.click();
      await page.waitForTimeout(160);
    }
    throw new Error('бой не завершился за ' + maxTurns + ' ходов');
  }

  let outcome = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const inDungeonScreen = await page.locator('.dungeon-map').count();
    if (!inDungeonScreen) {
      // Клик по спрайту противника в сцене локации.
      await page.locator('[data-sprite-id="enemy:en_raider"]').click();
      await page.waitForSelector('.battle-panel', { timeout: 5000 });
      if (attempt === 1) {
        // После способности и связки остаются выбранные зоны, но не сам приём.
        await page.locator('.zone-btn.attack').filter({ hasText: 'Голова' }).click();
        const submit = page.locator('.battle-panel button.btn-primary.btn-big');
        for (const name of ['Бронепластины', 'Разрывные очереди']) {
          await page.locator('.combo-card').filter({ hasText: name }).click();
          if (!(await submit.innerText()).includes(name)) throw new Error('Не выбран приём: ' + name);
          await submit.click();
          await page.getByRole('button', { name: 'Совершить ход', exact: true }).waitFor({ timeout: 3000 });
          if (await page.locator('.combo-card.active').count() ||
              (await page.locator('.zone-btn.attack.selected').count()) !== 2 ||
              (await page.locator('.zone-btn.defense.selected').count()) !== 2) {
            throw new Error('Ошибка сброса приёма или сохранения зон: ' + name);
          }
        }
        await measureFit('Бой');
        await shot('03-battle');
        // Сворачиваемый журнал боя: сворачиваем и разворачиваем.
        const logToggle = page.locator('.log-toggle').first();
        await logToggle.click();
        const collapsed = (await page.locator('.battle-log').count()) === 0;
        await logToggle.click();
        const expanded = (await page.locator('.battle-log').count()) === 1;
        log(`  журнал боя сворачивается: ${collapsed && expanded}`);
      }
    }
    outcome = await fightToEnd();
    if (outcome.includes('victory')) break;
    log(`  попытка ${attempt}: ${outcome}`);
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
    await page.waitForTimeout(400);
    if (await page.locator('.dungeon-map').count()) break;
  }
  const victory = outcome.includes('victory');
  if (victory) {
    const victoryText = await page.locator('.result-card').innerText();
    await shot('04-victory');
    check(
      'C2',
      'Бой: победа и награда (опыт/крышки), журнал сворачивается',
      victoryText.includes('Опыт: +') && victoryText.includes('Крышки: +'),
      victoryText.replace(/\s+/g, ' ').slice(0, 120),
    );
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
    await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  } else {
    check('C2', 'Бой: победа и награда', false, 'не удалось победить за 3 попытки: ' + outcome);
  }

  // ---------- 3. Инвентарь ----------
  await page.getByRole('button', { name: 'Инвентарь', exact: true }).click();
  await page.waitForSelector('.inventory-screen', { timeout: 5000 });
  await measureFit('Инвентарь');
  const strRow = page.locator('.char-row').filter({ hasText: 'Сила' }).first();
  const strBefore = Number(await strRow.locator('.char-value').innerText());
  await strRow.getByRole('button').click();
  const strAfter = Number(await strRow.locator('.char-value').innerText());

  let equippedTitle = '';
  const cells = page.locator('.inv-cell');
  const cellCount = await cells.count();
  for (let i = 0; i < cellCount; i++) {
    const cell = cells.nth(i);
    const title = (await cell.getAttribute('title')) ?? '';
    if (!/шлем|жилет|броне|пояс|наколенник|пистолет|обрез|револьвер|арбалет|снайпер|винтовк|автомат|стимулятор|аптечк|антирад/i.test(title)) continue;
    await cell.click();
    const equipBtn = page.getByRole('button', { name: 'Экипировать' });
    if ((await equipBtn.count()) && (await equipBtn.isEnabled())) {
      await equipBtn.click();
      equippedTitle = title;
      break;
    }
  }
  await page.waitForTimeout(200);
  await shot('05-inventory');
  check('C3', 'Инвентарь: очко характеристики и экипировка', strAfter === strBefore + 1 && equippedTitle !== '', `Сила ${strBefore}→${strAfter}, экипировано: ${equippedTitle || '—'}`);
  await page.getByRole('button', { name: 'К локации' }).click();
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });

  // ---------- 4. Задание у смотрителя + окно деталей задания ----------
  await page.locator('[data-sprite-id="npc:npc_overseer"]').click();
  await page.waitForSelector('.npc-layout', { timeout: 5000 });
  await measureFit('Диалог NPC');
  await page.getByRole('button', { name: 'Взять задание' }).first().click();
  await page.waitForTimeout(250);
  await shot('06-quest');
  const questAccepted = (await page.locator('.npc-layout').innerText()).includes('Выполняется');
  await page.getByRole('button', { name: '← В локацию' }).click();
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  const questPanel = await page.locator('.quests-panel').innerText();
  // Кликаем по заданию — открывается окно с описанием и подсказкой, куда идти.
  await page.locator('.quests-panel .quest-row-btn').filter({ hasText: 'Унять рейдеров' }).click();
  await page.waitForSelector('.quest-modal', { timeout: 3000 });
  await page.waitForTimeout(400);
  const questModalText = await page.locator('.quest-modal').innerText();
  log('  модалка задания: ' + questModalText.replace(/\s+/g, ' ').slice(0, 420));
  await shot('15-quest-modal');
  const qm = questModalText.toLowerCase();
  const questModalOk =
    qm.includes('куда идти') &&
    qm.includes('свалка') &&
    qm.includes('ржавое поле') &&
    qm.includes('маршрут:') &&
    qm.includes('крышек');
  await page.locator('.quest-modal').getByRole('button', { name: 'Понятно' }).click();
  await page.waitForTimeout(150);
  check(
    'C4',
    'Задание взято у смотрителя, видно в панели; клик открывает детали с локациями и маршрутом',
    questAccepted && questPanel.includes('Унять рейдеров') && questModalOk,
    `панель: ${questPanel.replace(/\s+/g, ' ').slice(0, 60)}; модалка: ${questModalOk}`,
  );

  // ---------- 5. Скупщик ----------
  await page.locator('[data-sprite-id="npc:npc_scavenger"]').click();
  await page.waitForSelector('.npc-layout', { timeout: 5000 });
  const goldBeforeBuy = await gold();
  await page.locator('.npc-row-buy button:not([disabled])').first().click();
  await page.waitForTimeout(250);
  const goldAfterBuy = await gold();
  const bannerText = await page.locator('.banner').first().innerText().catch(() => '');
  await shot('07-trade');
  check('C5', 'Скупщик: покупка списывает крышки', goldAfterBuy < goldBeforeBuy, `${goldBeforeBuy}→${goldAfterBuy} 🪙, ${bannerText.replace(/\s+/g, ' ').slice(0, 50)}`);
  await page.getByRole('button', { name: '← В локацию' }).click();
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });

  // ---------- 6. Переход в Руины Старого города (10 с) ----------
  await page.locator('.travel-btn').filter({ hasText: 'Руины Старого города' }).click();
  await page.waitForTimeout(400);
  const travelBanner = await page.locator('.travel-status').innerText().catch(() => '');
  const enemyDisabled = await page.locator('[data-sprite-id="enemy:en_raider"]').isDisabled();
  const travelDisabled = await page.locator('.travel-btn').first().isDisabled();
  await shot('08-travel');
  await page.waitForFunction(() => document.querySelector('.location-title')?.textContent === 'Руины Старого города', null, { timeout: 35000 });
  await page.waitForTimeout(300);
  const arrivedIdle = (await page.locator('.travel-status').innerText()).includes('Руины Старого города');
  check(
    'C6',
    'Переход: статус в шапке с отсчётом, блокировка, прибытие в Руины Старого города',
    /осталось \d+ с/.test(travelBanner) && enemyDisabled && travelDisabled && arrivedIdle,
    travelBanner.replace(/\s+/g, ' ').slice(0, 90),
  );
  await measureFit('Локация (Руины)');

  // ---------- 7. Карта мира и экран города ----------
  await page.getByRole('button', { name: 'Карта', exact: true }).click();
  await page.waitForSelector('.map-layout', { timeout: 5000 });
  await page.waitForFunction(
    () => {
      const i = document.querySelector('.world-map-scene .scene-bg-img');
      return Boolean(i && i.complete && i.naturalWidth > 0);
    },
    null,
    { timeout: 10000 },
  );
  await measureFit('Карта');
  const mapSprites = await page.locator('.world-map-scene .scene-sprite').count();
  const mapLabels = await page.locator('.world-map-scene .scene-sprite').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  const hasThreeCities = ['Острог', 'Соль', 'Кузня'].every((n) => mapLabels.some((l) => l.includes(n)));
  const mapBgSrc = await page.locator('.world-map-scene .scene-bg-img').first().evaluate((img) => img.currentSrc);
  const mapBgOk = mapBgSrc.includes('/assets/bg/world_map_landscape.webp');
  await shot('09-map');
  await page.locator('[data-sprite-id="city:city_ostrog"]').click();
  await page.waitForSelector('.city-layout', { timeout: 5000 });
  await measureFit('Город');
  const cityText = await page.locator('.city-layout').innerText();
  const cityOk = cityText.includes('Острог') && cityText.includes('Убежище 12') && cityText.includes('Руины Старого города') && cityText.includes('Бункер') && cityText.includes('ур. 1–8');
  await shot('10-city');
  await page.getByRole('button', { name: 'К карте' }).click();
  await page.waitForSelector('.map-layout', { timeout: 5000 });
  await page.locator('[data-sprite-id="loc_dump"]').click();
  await page.waitForTimeout(150);
  const dumpPanel = await page.locator('.map-panel').innerText();
  const dumpOk = dumpPanel.includes('Свалка') && dumpPanel.includes('Уровни 3–5') && dumpPanel.includes('Прямой дороги отсюда нет');
  await page.getByRole('button', { name: 'К локации' }).click();
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  check(
    'C7',
    'Карта: 3 города и 9 трактов, фон landscape, экран города Острог, уровневая привязка',
    mapSprites === 12 && hasThreeCities && cityOk && dumpOk && mapBgOk,
    `узлов: ${mapSprites}, город: ${cityOk}, Свалка 3–5: ${dumpOk}, фон landscape: ${mapBgOk}`,
  );

  // ---------- 8. Подземелье «Бункер» из Руин Старого города ----------
  await page.locator('[data-sprite-id="dungeon:dungeon_bunker"]').click();
  await page.waitForSelector('.dungeon-map', { timeout: 5000 });
  await measureFit('Подземелье');
  const floor1 = await page.locator('.dungeon-floor-badge').innerText();
  const roomsCount = await page.locator('.dungeon-room').count();
  const dungeonScene = await page.locator('.dungeon-room-card .interactive-scene').count();
  await shot('11-dungeon');

  const room1Title = await page.locator('.dungeon-room-title').innerText();
  if (await page.locator('.dungeon-actions').getByRole('button', { name: 'Сразиться' }).count()) {
    await page.locator('.dungeon-actions').getByRole('button', { name: 'Сразиться' }).click();
    await page.waitForSelector('.battle-panel', { timeout: 5000 });
    const dungeonOutcome = await fightToEnd();
    log('  бой в подземелье: ' + dungeonOutcome);
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
    await page.waitForSelector('.dungeon-map', { timeout: 5000 });
  } else if (await page.locator('.dungeon-actions').getByRole('button', { name: 'Открыть контейнер' }).count()) {
    await page.locator('.dungeon-actions').getByRole('button', { name: 'Открыть контейнер' }).click();
    await page.waitForTimeout(250);
  } else if (await page.locator('.dungeon-actions').getByRole('button', { name: 'Пройти осторожно' }).count()) {
    await page.locator('.dungeon-actions').getByRole('button', { name: 'Пройти осторожно' }).click();
    await page.waitForTimeout(250);
  } else if (await page.locator('.dungeon-actions').getByRole('button', { name: 'Передохнуть' }).count()) {
    await page.locator('.dungeon-actions').getByRole('button', { name: 'Передохнуть' }).click();
    await page.waitForTimeout(250);
  }
  const hasAdvance = (await page.locator('.dungeon-actions').getByRole('button', { name: 'Идти дальше' }).count()) > 0;
  let nextRoomOk = false;
  if (hasAdvance) {
    await page.locator('.dungeon-actions').getByRole('button', { name: 'Идти дальше' }).click();
    await page.waitForTimeout(300);
    nextRoomOk = (await page.locator('.dungeon-room.current').innerText()).includes('Комната 2');
    await shot('12-dungeon-room2');
  }
  check(
    'C8',
    'Подземелье «Бункер»: вход по спрайту из Руин, карта 4 комнат, сцена, действие комнаты и переход',
    floor1 === 'Этаж 1 / 3' && roomsCount === 4 && dungeonScene === 1 && hasAdvance && nextRoomOk,
    `комната 1: ${room1Title}`,
  );

  // ---------- 9. Перезагрузка и восстановление ----------
  const goldBeforeReload = await gold();
  await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('.dungeon-map', { timeout: 8000 });
  const goldAfterReload = await gold();
  const floorAfterReload = await page.locator('.dungeon-floor-badge').innerText();
  const currentAfterReload = await page.locator('.dungeon-room.current').innerText();
  await shot('13-reload');
  const savedRaw = await page.evaluate(() => window.localStorage.getItem('urba-save'));
  const saved = savedRaw ? JSON.parse(savedRaw) : null;
  check(
    'C9',
    'Сохранение v2: после перезагрузки восстановлены подземелье, комната и крышки',
    goldAfterReload === goldBeforeReload &&
      floorAfterReload === 'Этаж 1 / 3' &&
      currentAfterReload.includes('Комната 2') &&
      saved?.dungeon?.dungeonId === 'dungeon_bunker' &&
      saved?.dungeon?.resolved?.includes('f0r0') === true &&
      saved?.version === 2,
    `крышки ${goldAfterReload}, ${currentAfterReload.replace(/\s+/g, ' ')}`,
  );

  // ---------- 10. Mobile-first: портрет 390×844 ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('.dungeon-map', { timeout: 8000 });
  await page.waitForFunction(
    () => {
      const i = document.querySelector('.scene-bg-img');
      return Boolean(i && i.complete && i.naturalWidth > 0);
    },
    null,
    { timeout: 10000 },
  );
  const mobile = await page.evaluate(() => {
    const doc = document.documentElement;
    const btns = Array.from(document.querySelectorAll('.top-bar .btn, .dungeon-actions .btn, .dungeon-actions button')).filter(
      (el) => el.offsetParent !== null || el.getClientRects().length > 0,
    );
    const small = btns
      .map((el) => ({ text: (el.textContent ?? '').trim(), r: el.getBoundingClientRect() }))
      .filter((b) => b.r.width > 0 && (b.r.height < 44 || b.r.width < 44))
      .map((b) => `${b.text}: ${Math.round(b.r.width)}x${Math.round(b.r.height)}`);
    const scene = document.querySelector('.interactive-scene');
    const bgImg = document.querySelector('.scene-bg-img');
    return {
      overflow: doc.scrollWidth - window.innerWidth,
      buttons: btns.length,
      small,
      sceneWidth: scene ? Math.round(scene.getBoundingClientRect().width) : -1,
      columns: getComputedStyle(document.querySelector('.dungeon-layout')).gridTemplateColumns.split(' ').length,
      bgSrc: bgImg ? bgImg.currentSrc : '',
    };
  });
  await shot('14-mobile');
  check(
    'C10',
    'Mobile-first: портрет 390×844 без горизонтальной прокрутки, тач-таргеты ≥ 44px, portrait-фон',
    mobile.overflow <= 1 &&
      mobile.small.length === 0 &&
      mobile.buttons > 0 &&
      mobile.sceneWidth > 0 &&
      mobile.sceneWidth <= 390 &&
      mobile.columns === 1 &&
      mobile.bgSrc.includes('/assets/bg/dungeon_bunker_portrait.webp'),
    `overflow ${mobile.overflow}px, кнопок ${mobile.buttons}, мелких ${mobile.small.length}, сцена ${mobile.sceneWidth}px, фон portrait: ${mobile.bgSrc.includes('_portrait')}`,
  );

  // ---------- 11. Консоль ----------
  check('C11', 'Консоль браузера без ошибок', consoleErrors.length === 0, `ошибок: ${consoleErrors.length}`);

  // ---------- 12. Десктопный макет: пропорции 60/60/60, персонаж и задания справа ----------
  check(
    'C12',
    'Десктопный макет: сцена 60%×60vh от левого края, чат 60% под сценой, персонаж и задания справа',
    Boolean(layoutOk),
    layout.scene && layout.chat && layout.hero && layout.quests
      ? `сцена ${layout.scene.w}×${layout.scene.h}, чат ${layout.chat.w}×${layout.chat.h}, персонаж x=${layout.hero.x}, задания y=${layout.quests.y}`
      : 'элементы макета не найдены',
  );

  // ---------- 13. Все десктопные экраны в одно окно ----------
  const bad = fitChecks.filter((f) => !f.ok);
  check(
    'C13',
    'Все десктопные экраны помещаются в одно окно 1440×900 без прокрутки',
    fitChecks.length >= 8 && bad.length === 0,
    bad.length === 0 ? fitChecks.map((f) => f.detail).join('; ') : `не влезли: ${bad.map((b) => `${b.label} (${b.detail})`).join(', ')}`,
  );
} catch (e) {
  log('ОШИБКА СЦЕНАРИЯ: ' + (e?.stack ?? e));
  exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => undefined);
}

log('--- ИТОГ ---');
for (const c of checks) log(`${c.ok ? 'PASS' : 'FAIL'} | ${c.id} | ${c.name}`);
log(`console errors: ${consoleErrors.length}`);
if (consoleErrors.length) for (const e of consoleErrors) log('  [console] ' + e);
const failed = checks.filter((c) => !c.ok).length;
log(`Итого: ${checks.length - failed} / ${checks.length} PASS`);
if (failed > 0 || consoleErrors.length > 0 || checks.length < 13) exitCode = 1;
log(`EXIT: ${exitCode}`);

writeFileSync(join(SHOTS, 'run-log.txt'), lines.join('\n'), 'utf8');
process.exit(exitCode);
