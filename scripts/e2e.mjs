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
  /** Текущее сохранение из localStorage (после commit() оно пишется синхронно). */
  const readSave = async () => {
    const raw = await page.evaluate(() => window.localStorage.getItem('urba-save'));
    return raw ? JSON.parse(raw) : null;
  };
  /** Ждём загрузки фонового изображения сцены (на живом сайте картинка приходит с задержкой). */
  const waitSceneBg = async () => {
    await page.waitForFunction(
      () => {
        const i = document.querySelector('.scene-bg-img');
        return Boolean(i && i.complete && i.naturalWidth > 0);
      },
      null,
      { timeout: 10000 },
    );
  };
  /** Вход в бой из локации: спрайт противника → окно подготовки (состояние героя и стимуляторы) → «В бой». */
  const prepareBattleFromLocation = async (enemyId) => {
    await page.locator(`[data-sprite-id="enemy:${enemyId}"]`).click();
    await page.waitForSelector('.prebattle-modal', { timeout: 5000 });
    const prepText = await page.locator('.prebattle-modal').innerText();
    await page.getByRole('button', { name: 'В бой', exact: true }).click();
    await page.waitForSelector('.battle-panel', { timeout: 5000 });
    return prepText;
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
  // Чат-заглушка по умолчанию свёрнут в одну строку; разворачивается кнопкой и не даёт отправлять сообщения.
  const chatCollapsed = await page.locator('.chat-panel.chat-collapsed').count();
  const chatCollapsedBox = await page.locator('.chat-panel').boundingBox();
  await page.locator('.chat-toggle').click();
  const chatStub = await page.locator('.chat-panel .chat-input').isDisabled();
  await page.locator('.chat-toggle').click();
  const chatCollapsedAgain = await page.locator('.chat-panel.chat-collapsed').count();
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
      chatCollapsed === 1 &&
      chatCollapsedAgain === 1 &&
      Boolean(chatCollapsedBox) &&
      chatCollapsedBox.height <= 80 &&
      chatStub &&
      tooltipOk,
    `${locTitle}, ${factionLine}, слотов: ${equipSlots}, чат свёрнут: ${chatCollapsedBox ? Math.round(chatCollapsedBox.height) : '?'}px, подсказка экипировки: ${tooltipOk}`,
  );
  await shot('02-location');
  await measureFit('Локация');

  // Проверка пропорций десктопного макета: сцена 60%×60%, персонаж справа на 60vh,
  // задания на всю ширину под сценой и персонажем (текущая цель — выше), чат — свёрнутая строка внизу.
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
    layout.iw > 0 &&
    layout.ih > 0 &&
    near(layout.scene.w, layout.iw * 0.6) &&
    near(layout.scene.h, layout.ih * 0.6) &&
    near(layout.scene.x, 0) &&
    near(layout.hero.x, layout.scene.right, 3) &&
    near(layout.hero.w, layout.iw * 0.4, 3) &&
    near(layout.hero.h, layout.ih * 0.6, 3) &&
    near(layout.quests.x, 0, 3) &&
    near(layout.quests.w, layout.iw, 4) &&
    layout.quests.h >= 120 &&
    layout.quests.y >= layout.scene.bottom - 2 &&
    layout.quests.y <= layout.scene.bottom + 30 &&
    near(layout.quests.y, layout.hero.bottom, 4) &&
    near(layout.chat.x, 0, 3) &&
    near(layout.chat.w, layout.iw, 4) &&
    layout.chat.y >= layout.quests.bottom - 2 &&
    near(layout.chat.bottom, layout.ih, 3) &&
    layout.chat.h <= 80;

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
  let prepText = '';
  let tutorialSeen = false;
  let persistence = null;
  let firstRaiderFight;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const inDungeonScreen = await page.locator('.dungeon-map').count();
    if (!inDungeonScreen) {
      // Клик по спрайту противника в сцене локации → окно подготовки → «В бой».
      const prep = await prepareBattleFromLocation('en_raider');
      if (attempt === 1) {
        prepText = prep;
        firstRaiderFight = await readSave();
      }
      if (attempt === 1) {
        // Обучение первому бою: подсказка про блок/пробитие с числами видна до первого хода.
        const tut = await page.locator('.battle-tutorial').innerText().catch(() => '');
        const tutLower = tut.toLowerCase();
        tutorialSeen =
          tutLower.includes('блок') &&
          tutLower.includes('пробит') &&
          tutLower.includes('брон') &&
          tut.includes('Пример на этом противнике');
        // После способности и связки остаются выбранные зоны, но не сам приём.
        await page.locator('.zone-btn.attack').filter({ hasText: 'Голова' }).click();
        const submit = page.locator('.battle-panel button.btn-primary.btn-big');
        for (const name of ['Бронепластины', 'Разрывные очереди']) {
          await page.locator('.combo-card').filter({ hasText: name }).click();
          if (!(await submit.innerText()).includes(name)) throw new Error('Не выбран приём: ' + name);
          await submit.click();
          await page.getByRole('button', { name: /^Совершить ход/ }).waitFor({ timeout: 3000 });
          if (await page.locator('.combo-card.active').count() ||
              (await page.locator('.zone-btn.attack.selected').count()) !== 2 ||
              (await page.locator('.zone-btn.defense.selected').count()) !== 2) {
            throw new Error('Ошибка сброса приёма или сохранения зон: ' + name);
          }
        }
        let before = await readSave();
        // Если первый выстрел связки не попал (уклонение), делаем ещё ходы, пока кровотечение не появится.
        let tries = 0;
        while (
          before?.battle?.status === 'ongoing' &&
          !before.battle.enemy.effects.some((e) => e.id === 'bleed') &&
          tries < 3
        ) {
          await page.locator('.combo-card').filter({ hasText: 'Разрывные очереди' }).first().click();
          await page.locator('.battle-panel button.btn-primary.btn-big').click();
          await page.waitForTimeout(350);
          before = await readSave();
          tries += 1;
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

        // ---- URBA-01: перезагрузка посреди боя не должна повторять ход или начислять лишний тик ----
        const hadBleed = before?.battle?.enemy?.effects?.some((e) => e.id === 'bleed') === true;
        await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForSelector('.battle-panel', { timeout: 10000 });
        const after = await readSave();
        // textContent, а не innerText: .logo-sub в CSS отображается в верхнем регистре.
        const turnLabel = (await page.locator('.logo-sub').textContent()) ?? '';
        const playerBar = await page.locator('.fighter-card').first().locator('.bar-label').first().innerText();
        const enemyBar = await page.locator('.fighter-card.enemy .bar-label').first().innerText();
        await page.waitForTimeout(1200);
        const afterWait = await readSave();
        persistence = {
          hadBleed,
          turnOk: turnLabel.includes(`ход ${before?.battle?.turn}`) && after?.battle?.turn === before?.battle?.turn,
          hpOk:
            after?.battle?.player?.hp === before?.battle?.player?.hp &&
            after?.battle?.enemy?.hp === before?.battle?.enemy?.hp &&
            playerBar.startsWith(`${before?.battle?.player?.hp} /`) &&
            enemyBar.startsWith(`${before?.battle?.enemy?.hp} /`),
          spiritOk: after?.battle?.player?.spirit === before?.battle?.player?.spirit,
          effectsOk:
            JSON.stringify(after?.battle?.enemy?.effects ?? []) === JSON.stringify(before?.battle?.enemy?.effects ?? []),
          logOk: after?.battle?.log?.length === before?.battle?.log?.length,
          noRecovery:
            afterWait?.battle?.player?.hp === after?.battle?.player?.hp &&
            afterWait?.battle?.player?.spirit === after?.battle?.player?.spirit &&
            afterWait?.battle?.enemy?.hp === after?.battle?.enemy?.hp,
          tutorialAgain: (await page.locator('.battle-tutorial').count()) === 1,
          statusOk: after?.battle?.status === 'ongoing',
        };
      }
    }
    if (!outcome) outcome = await fightToEnd();
    if (outcome.includes('victory')) break;
    log(`  попытка ${attempt}: ${outcome}`);
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
    await page.waitForTimeout(400);
    if (await page.locator('.dungeon-map').count()) break;
  }
  const victory = outcome.includes('victory');
  if (victory) {
    const victoryText = await page.locator('.result-card').innerText();
    const victoryFlat = victoryText.replace(/\s+/g, ' ');
    await shot('04-victory');
    const winSave = await readSave();
    // Состояние героя и быстрый стимулятор в окне победы (URBA-08/18).
    const victoryStateShown =
      /здоровье \d+\/\d+ · заряд \d+\/\d+/.test(victoryFlat) && victoryText.includes('Здоровье вне боя');
    const victoryOk =
      victoryText.includes('Опыт: +') &&
      victoryText.includes('Крышки: +') &&
      victoryStateShown &&
      prepText.includes('HP') &&
      prepText.includes('заряд') &&
      winSave?.battle === null;
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
    await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
    const goldAfterWin = await gold();
    // URBA-01: после победы (награда уже применена) перезагрузка не должна повторить награду или вернуть бой.
    await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.location-scene-cell', { timeout: 10000 });
    const goldAfterWinReload = await gold();
    const afterWinSave = await readSave();
    const noBattleAfterReload = (await page.locator('.battle-panel').count()) === 0;
    const rewardOnceOk =
      goldAfterWinReload === goldAfterWin &&
      afterWinSave?.gold === winSave?.gold &&
      afterWinSave?.inventory?.length === winSave?.inventory?.length &&
      afterWinSave?.battle === null &&
      noBattleAfterReload;
    log(`  награда после перезагрузки: крышки ${winSave?.gold} → ${afterWinSave?.gold}, предметов ${winSave?.inventory?.length} → ${afterWinSave?.inventory?.length}, бой после reload: ${noBattleAfterReload}`);
    check(
      'C2',
      'Бой: подготовка показывает HP/заряд и стимуляторы; победа и награда (опыт/крышки); перезагрузка после победы не выдаёт награду повторно',
      victoryOk && rewardOnceOk,
      `${victoryFlat.slice(0, 100)}; reload: награда один раз — ${rewardOnceOk}`,
    );
  } else {
    check('C2', 'Бой: победа и награда', false, 'не удалось победить за 3 попытки: ' + outcome);
  }
  check(
    'C14',
    'Сохранение боя: reload после хода возвращает тот же ход, HP, заряд, эффекты и журнал; лишнего тика и восстановления нет; обучение блок/пробитие показано',
    Boolean(persistence) && Object.values(persistence).every(Boolean) && tutorialSeen,
    persistence ? JSON.stringify(persistence) : 'нет данных (бой не начат)',
  );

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
  const invText = (await page.locator('.inventory-screen').innerText()).replace(/\s+/g, ' ');
  // URBA-06/15/17: свободные очки, базовые статы + бонус экипировки, бонус фракции, «ед. заряда».
  const invFeaturesOk =
    invText.includes('от экипировки') &&
    /Свободных очков: \d+/.test(invText) &&
    invText.includes('Бонус фракции') &&
    invText.includes('ед. заряда');
  check(
    'C3',
    'Инвентарь: очко характеристики и экипировка; видны свободные очки, «+N от экипировки», бонус фракции и «ед. заряда»',
    strAfter === strBefore + 1 && equippedTitle !== '' && invFeaturesOk,
    `Сила ${strBefore}→${strAfter}, экипировано: ${equippedTitle || '—'}, статы/очки/фракция: ${invFeaturesOk}`,
  );
  await page.getByRole('button', { name: 'К локации' }).click();
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });

  // ---------- 4. Задание у смотрителя + окно деталей задания ----------
  await page.locator('[data-sprite-id="npc:npc_overseer"]').click();
  await page.waitForSelector('.npc-layout', { timeout: 5000 });
  await measureFit('Диалог NPC');
  // Берём все три задания: «Сыворотка» понадобится ниже для проверки единого статуса «Готово к сдаче».
  for (let i = 0; i < 5; i++) {
    const takeBtn = page.getByRole('button', { name: 'Взять задание' });
    if ((await takeBtn.count()) === 0) break;
    await takeBtn.first().click();
    await page.waitForTimeout(200);
  }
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
    qm.includes('крышек') &&
    qm.includes('подходящие') &&
    qm.includes('смотритель мирон');
  await page.locator('.quest-modal').getByRole('button', { name: 'Понятно' }).click();
  await page.waitForTimeout(150);
  check(
    'C4',
    'Задания взяты у смотрителя (3), видны в панели с получателем; клик открывает детали с отсортированными целями и маршрутом',
    questAccepted && questPanel.includes('Унять рейдеров') && questPanel.includes('Смотритель Мирон') && questModalOk,
    `панель: ${questPanel.replace(/\s+/g, ' ').slice(0, 90)}; модалка: ${questModalOk}`,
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

  // ---------- 5b. URBA-05 / URBA-14: ампула → «Готово к сдаче» → выбор награды у Мирона ----------
  // В реальной игре ампула выпадает с Дрона-стража при взятом задании «Сыворотка». Здесь задание уже взято,
  // а ампулу кладём в сохранение; интерфейс должен сам показать «Готово к сдаче» и имя получателя.
  const serumItem = {
    id: 'q_serum',
    name: 'Ампула сыворотки',
    kind: 'quest',
    price: 0,
    sellPrice: 0,
    durability: 1,
    maxDurability: 1,
    quality: 1,
    description: 'Редкая ампула, найденная в сумерках пустоши. Может пригодиться медику.',
    uid: 'e2e_serum',
  };
  await page.evaluate((item) => {
    const raw = window.localStorage.getItem('urba-save');
    if (!raw) return;
    const s = JSON.parse(raw);
    s.inventory = [...s.inventory, item];
    window.localStorage.setItem('urba-save', JSON.stringify(s));
  }, serumItem);
  await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('.location-scene-cell', { timeout: 8000 });
  await waitSceneBg();
  const serumReadyRow = (await page.locator('.quests-panel .quest-row-btn').filter({ hasText: 'Сыворотка' }).innerText())
    .replace(/\s+/g, ' ')
    .trim();
  const overseerActive = await page
    .locator('[data-sprite-id="npc:npc_overseer"]')
    .evaluate((el) => el.classList.contains('active'));
  await page.locator('[data-sprite-id="npc:npc_overseer"]').click();
  await page.waitForSelector('.npc-layout', { timeout: 5000 });
  await page.waitForTimeout(300);
  const choiceButtons = await page
    .locator('.quest-reward-options .btn')
    .evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()));
  const choiceText = (await page.locator('.quest-reward-choice').innerText().catch(() => '')).replace(/\s+/g, ' ');
  await shot('19-reward-choice');
  const goldBeforeTurnIn = await gold();
  await page.locator('.quest-reward-options .btn').filter({ hasText: 'Самодельный бронещит' }).click();
  await page.waitForTimeout(400);
  const afterTurnIn = await readSave();
  const turnInFlash = (await page.locator('.banner').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
  const choiceAfterTurnIn = await page.locator('.quest-reward-choice').count();
  await page.getByRole('button', { name: '← В локацию' }).click();
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  const panelAfterTurnIn = (await page.locator('.quests-panel').innerText()).replace(/\s+/g, ' ');
  const turnInOk =
    serumReadyRow.includes('Готово к сдаче') &&
    serumReadyRow.includes('Смотритель Мирон') &&
    overseerActive &&
    choiceButtons.length === 4 &&
    choiceButtons.some((b) => b.includes('Самодельный бронещит')) &&
    choiceButtons.some((b) => b.includes('Пылевой шлем')) &&
    choiceText.includes('уже есть') &&
    afterTurnIn?.quests?.find((q) => q.id === 'qst_serum')?.status === 'rewarded' &&
    afterTurnIn.inventory.some((i) => i.id === 's_scrap_shield') &&
    afterTurnIn.inventory.filter((i) => i.id === 'h_dust_helmet').length === 0 &&
    afterTurnIn.inventory.filter((i) => i.id === 'q_serum').length === 0 &&
    afterTurnIn.equipment?.head?.id === 'h_dust_helmet' &&
    afterTurnIn.gold === goldBeforeTurnIn + 35 &&
    choiceAfterTurnIn === 0 &&
    !panelAfterTurnIn.includes('Сыворотка') &&
    turnInFlash.includes('Самодельный бронещит');
  check(
    'C17',
    'Задание-добыча: статус «Готово к сдаче» с получателем; у Мирона выбор награды, если шлем уже есть; выдан бронещит (шлем не продублирован), ампула забрана, +35 крышек, повторной сдачи нет',
    turnInOk,
    `строка: «${serumReadyRow}»; Мирон подсвечен: ${overseerActive}; варианты: ${choiceButtons.length}; награда: ${afterTurnIn?.inventory?.find((i) => i.id === 's_scrap_shield')?.name ?? '—'}; шлем надет: ${afterTurnIn?.equipment?.head?.id}; крышки ${goldBeforeTurnIn}→${afterTurnIn?.gold}; флеш: «${turnInFlash.slice(0, 50)}»`,
  );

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

  // ---------- 15. Мобильная локация: чат одной строкой, задания с получателем, сортировка целей ----------
  await page.getByRole('button', { name: 'Покинуть подземелье' }).click();
  await page.getByRole('button', { name: 'Да, выйти' }).click();
  await page.waitForSelector('.location-scene-cell', { timeout: 8000 });
  await waitSceneBg();
  await page.waitForTimeout(300);
  const mobileChatBox = await page.locator('.chat-panel').boundingBox();
  const mobileChatSingleRow = await page.locator('.chat-head').evaluate((head) => {
    const boxes = [...head.children].map((child) => child.getBoundingClientRect());
    return boxes.every((box) => box.height > 0 && box.top < boxes[0].bottom && box.bottom > boxes[0].top)
      && head.scrollWidth <= head.clientWidth;
  });
  const mobileChatCollapsed = (await page.locator('.chat-panel.chat-collapsed').count()) === 1;
  await page.locator('.chat-toggle').click();
  const mobileChatInputDisabled = await page.locator('.chat-panel .chat-input').isDisabled();
  await page.locator('.chat-toggle').click();
  const raidersRow = (await page.locator('.quests-panel .quest-row-btn').filter({ hasText: 'Унять рейдеров' }).innerText())
    .replace(/\s+/g, ' ')
    .trim();
  const questsText = (await page.locator('.quests-panel').innerText()).replace(/\s+/g, ' ');
  await page.locator('.quests-panel .quest-row-btn').filter({ hasText: 'Унять рейдеров' }).click();
  await page.waitForSelector('.quest-modal', { timeout: 3000 });
  const targets = await page
    .locator('.quest-modal .quest-target')
    .evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()));
  const raidersModal = (await page.locator('.quest-modal').innerText()).replace(/\s+/g, ' ');
  log('  цели «Унять рейдеров»: ' + targets.map((t) => t.slice(0, 52)).join(' | '));
  await shot('16-mobile-quests');
  await page.locator('.quest-modal').getByRole('button', { name: 'Понятно' }).click();
  await page.waitForTimeout(150);
  check(
    'C15',
    'Мобильная локация: чат свёрнут в одну строку; задания с получателем; цели отсортированы — подходящая по уровню и ближайшая первая; сданное задание скрыто из списка',
    raidersRow.includes('Смотритель Мирон') &&
      questsText.includes('Унять рейдеров') &&
      questsText.includes('Весточка медику') &&
      !questsText.includes('Сыворотка') &&
      targets.length >= 2 &&
      targets[0].includes('Убежище 12') &&
      /~10 с/.test(targets[0]) &&
      targets[0].includes('подходит по уровню') &&
      targets[1].includes('Свалка') &&
      /Сначала показаны подходящие/.test(raidersModal) &&
      /Сдать задание: Смотритель Мирон/.test(raidersModal) &&
      mobileChatCollapsed &&
      mobileChatSingleRow &&
      mobileChatInputDisabled &&
      Boolean(mobileChatBox) &&
      mobileChatBox.height <= 80,
    `строка: «${raidersRow}»; первая цель: ${targets[0]?.slice(0, 70)}; вторая: ${targets[1]?.slice(0, 30)}; один ряд: ${mobileChatSingleRow}, чат: ${mobileChatBox ? Math.round(mobileChatBox.height) : '?'}px`,
  );

  // ---------- 16. Мобильный бой: сводка, вкладки, закреплённое действие, журнал, последняя карточка ----------
  await page.locator('[data-sprite-id="enemy:en_psionic"]').click();
  await page.waitForSelector('.prebattle-modal', { timeout: 5000 });
  // Даём анимации появления модалки завершиться, чтобы скриншот и замеры были по итоговому состоянию.
  await page.waitForTimeout(350);
  const mobilePrep = (await page.locator('.prebattle-modal').innerText()).replace(/\s+/g, ' ');
  // Перед боем при необходимости лечимся быстрым стимулятором прямо из окна подготовки.
  for (let i = 0; i < 4; i++) {
    const low = await page.evaluate(() => {
      const raw = window.localStorage.getItem('urba-save');
      const s = raw ? JSON.parse(raw) : null;
      const card = document.querySelector('.prebattle-modal');
      if (!s || !card) return false;
      return s.character.hp < 60;
    });
    const healBtn = page.locator('.prebattle-modal .prebattle-item-btn').first();
    if (!low || (await healBtn.count()) === 0) break;
    await healBtn.click();
    await page.waitForTimeout(200);
  }
  await shot('17-mobile-prebattle');
  const mobilePrepShown = mobilePrep.includes('HP') && mobilePrep.includes('заряд');
  await page.getByRole('button', { name: 'В бой', exact: true }).click();
  await page.waitForSelector('.battle-panel', { timeout: 5000 });

  const battleReport = {
    summaryKey: async () =>
      page.evaluate(() => {
        const s = document.querySelector('.battle-mobile-summary');
        return s ? s.innerText.replace(/\s+/g, ' ').trim() : '';
      }),
    snapshot: async () =>
      page.evaluate(() => {
        const rect = (sel) => {
          const e = document.querySelector(sel);
          if (!e) return null;
          const r = e.getBoundingClientRect();
          return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), x: Math.round(r.left) };
        };
        const vis = (sel) => {
          const e = document.querySelector(sel);
          if (!e) return false;
          const r = e.getBoundingClientRect();
          return e.getClientRects().length > 0 && r.height > 2 && r.width > 2;
        };
        const submit = document.querySelector('.battle-submit-bar button');
        const tabs = Array.from(document.querySelectorAll('.battle-mobile-tabs button'));
        return {
          ih: window.innerHeight,
          iw: window.innerWidth,
          scrollY: Math.round(window.scrollY),
          pageScroll: document.documentElement.scrollHeight - window.innerHeight,
          summary: rect('.battle-mobile-summary'),
          summaryText: (document.querySelector('.battle-mobile-summary')?.innerText ?? '').replace(/\s+/g, ' ').trim(),
          submit: rect('.battle-submit-bar button'),
          submitText: (submit?.textContent ?? '').trim(),
          submitDisabled: submit?.disabled ?? true,
          tabsCount: tabs.length,
          tabsMinH: tabs.length ? Math.min(...tabs.map((b) => b.getBoundingClientRect().height)) : 0,
          tabsVisible: tabs.every((b) => b.getClientRects().length > 0 && b.getBoundingClientRect().bottom <= window.innerHeight + 1),
          activeTab: (document.querySelector('.battle-mobile-tabs button[aria-pressed="true"]')?.textContent ?? '').trim(),
          logEntries: document.querySelectorAll('.battle-log .log-entry').length,
          logVisible: vis('.battle-log'),
          logPanelVisible: vis('.battle-log-panel'),
          panelVisible: vis('.battle-panel'),
          panelScrollVisible: vis('.battle-panel-scroll'),
          zoneVisible: vis('.zone-picker'),
          abilitiesVisible: vis('.battle-abilities'),
          enemyStats: (document.querySelector('.battle-mobile-summary .m-sum-enemy .m-sum-stats')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
          playerStats: (document.querySelector('.battle-mobile-summary .m-sum-side:not(.m-sum-enemy) .m-sum-stats')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
          enemyEffects: Array.from(document.querySelectorAll('.battle-mobile-summary .m-sum-enemy .effect-chip')).map((e) => (e.textContent ?? '').trim()),
          playerEffects: Array.from(document.querySelectorAll('.battle-mobile-summary .m-sum-side:not(.m-sum-enemy) .effect-chip')).map((e) => (e.textContent ?? '').trim()),
        };
      }),
  };

  const sizes = [
    [390, 844],
    [360, 800],
    [433, 938],
  ];
  const mobileBattleRows = [];
  const mobileBattleProblems = [];
  let mobileBleedSeen = false;
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(250);
    // Вкладка «Приёмы» — активна по умолчанию; после смены размера возвращаемся на неё.
    await page.locator('.battle-mobile-tabs').getByRole('button', { name: 'Приёмы', exact: true }).click();
    // Ход: если кровотечения на противнике ещё нет и хватает заряда — связка «Разрывные очереди», иначе обычная атака.
    const st0 = await readSave();
    let didMove = false;
    if (st0?.battle?.status === 'ongoing') {
      // Связку с кровотечением используем на каждом ходе теста: так эффект с адресатом и сроком виден на каждом размере.
      const wantBleed = st0.battle.player.spirit >= 5;
      if (wantBleed) {
        const card = page.locator('.battle-panel .combo-card').filter({ hasText: 'Разрывные очереди' }).first();
        await card.scrollIntoViewIfNeeded();
        await card.click();
      }
      const submitBtn = page.locator('.battle-submit-bar button');
      if (await submitBtn.isEnabled()) {
        const turnBefore = st0.battle.turn;
        await submitBtn.click();
        await page.waitForFunction(
          (t) => {
            const raw = window.localStorage.getItem('urba-save');
            const s = raw ? JSON.parse(raw) : null;
            return Boolean(s?.battle && (s.battle.turn !== t || s.battle.status !== 'ongoing'));
          },
          turnBefore,
          { timeout: 4000 },
        );
        await page.waitForTimeout(200);
        didMove = true;
      }
    }
    // После хода снова вкладка «Приёмы» (боевые выборы сброшены — следующий ход обычная атака).
    await page.locator('.battle-mobile-tabs').getByRole('button', { name: 'Приёмы', exact: true }).click();
    await page.waitForTimeout(150);
    const s = await battleReport.snapshot();
    const st = await readSave();
    if (st?.battle?.enemy?.effects?.some((e) => e.id === 'bleed')) mobileBleedSeen = true;
    const row = {
      size: `${w}×${h}`,
      s,
      didMove,
      enemyEffectsData: st?.battle?.enemy?.effects?.length ?? 0,
    };
    mobileBattleRows.push(row);
    const problems = [];
    if (!s.summary) problems.push('нет сводки');
    if (!s.summary || s.summary.top < 0 || s.summary.bottom > h + 1) problems.push('сводка вне экрана');
    if (!s.submit || s.submit.bottom > h + 1 || s.submit.top < 0) problems.push('кнопка хода вне экрана');
    if (!s.submit || s.submit.h < 44) problems.push('кнопка хода < 44px');
    if (s.tabsCount !== 3 || s.tabsMinH < 44 || !s.tabsVisible) problems.push('вкладки');
    if (s.scrollY !== 0 || s.pageScroll > 1) problems.push('страница прокручивается');
    if (!/HP/.test(s.playerStats) || !/HP/.test(s.enemyStats) || !/Заряд/.test(s.playerStats)) problems.push('нет HP/заряда в сводке');
    if (!/Прошлый ход: нанесено \d+ · получено \d+/.test(s.summaryText)) problems.push('нет итога прошлого хода');
    if (!/Следующее действие: обычная атака · 0 ед\. заряда/.test(s.summaryText)) problems.push('нет строки следующего действия');
    if (s.logVisible) problems.push('журнал виден на вкладке «Приёмы»');
    if (!s.abilitiesVisible || s.zoneVisible) problems.push('вкладка «Приёмы» показывает лишнее');
    // Последняя карточка приёмов доступна: прокручиваем область до последней.
    const cards = page.locator('.battle-panel .combo-card');
    const cardsCount = await cards.count();
    const lastCard = cards.nth(cardsCount - 1);
    await lastCard.scrollIntoViewIfNeeded();
    const lastBox = await lastCard.boundingBox();
    if (!lastBox || lastBox.y < 0 || lastBox.y + lastBox.height > h + 1) problems.push('последняя карточка недоступна');
    const afterScroll = await battleReport.snapshot();
    if (!afterScroll.submit || afterScroll.submit.bottom > h + 1) problems.push('кнопка ушла после прокрутки');
    // Вкладка «Журнал»: полный журнал, сворачивание/разворачивание, кнопка хода остаётся закреплённой.
    await page.locator('.battle-mobile-tabs').getByRole('button', { name: 'Журнал', exact: true }).click();
    await page.waitForTimeout(200);
    const j1 = await battleReport.snapshot();
    if (!j1.logVisible || j1.logEntries < 2) problems.push('журнал не раскрыт');
    if (!j1.submit || j1.submit.bottom > h + 1 || j1.submit.h < 44) problems.push('кнопка не закреплена в журнале');
    if (j1.panelScrollVisible || j1.abilitiesVisible) problems.push('панель приёмов видна в журнале');
    await page.locator('.log-toggle').first().click();
    await page.waitForTimeout(150);
    const j2 = await battleReport.snapshot();
    if (j2.logVisible || j2.logEntries !== 0) problems.push('журнал не сворачивается');
    if (!(await page.locator('.log-toggle').first().isVisible())) problems.push('кнопка журнала пропала');
    if (!j2.submit || j2.submit.bottom > h + 1) problems.push('кнопка не закреплена в свёрнутом журнале');
    await page.locator('.log-toggle').first().click();
    await page.waitForTimeout(150);
    const j3 = await battleReport.snapshot();
    if (!j3.logVisible) problems.push('журнал не разворачивается обратно');
    // Вкладка «Зоны»: выбор зон и закреплённая кнопка.
    await page.locator('.battle-mobile-tabs').getByRole('button', { name: 'Зоны', exact: true }).click();
    await page.waitForTimeout(150);
    const z = await battleReport.snapshot();
    if (!z.zoneVisible || z.abilitiesVisible) problems.push('вкладка «Зоны» показывает лишнее');
    if (!z.submit || z.submit.bottom > h + 1) problems.push('кнопка не закреплена в зонах');
    await shot(`18-mobile-battle-${w}x${h}`);
    row.problems = problems;
    row.lastCardY = lastBox ? Math.round(lastBox.y) : -1;
    row.logEntriesOpen = j1.logEntries;
    row.effectsVisible = s.enemyEffects.length + s.playerEffects.length;
    if (problems.length) mobileBattleProblems.push(`${w}×${h}: ${problems.join(', ')}`);
  }
  // Сводка «Приёмов» после перезагрузки на мобильном: бой и кровотечение сохраняются, вкладка снова «Приёмы».
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('.battle-panel', { timeout: 10000 });
  const afterMobileReload = await readSave();
  const mobileSummaryAfterReload = await battleReport.summaryKey();
  const mobilePersistOk = afterMobileReload?.battle?.status === 'ongoing' && /Прошлый ход: нанесено/.test(mobileSummaryAfterReload);
  const mobilePush = await page.locator('.battle-submit-bar button').boundingBox();
  const mobilePushOk = Boolean(mobilePush) && mobilePush.y + mobilePush.height <= 844 + 1 && mobilePush.height >= 44;
  log('  мобильный бой: ' + mobileBattleRows.map((r) => `${r.size}${r.problems.length ? ' [ошибки: ' + r.problems.join(', ') + ']' : ' ок'}`).join('; '));
  check(
    'C16',
    'Мобильный бой 360×800 / 390×844 / 433×938: сводка (HP, заряд, эффекты с адресами и сроками, итог хода, следующее действие), вкладки «Зоны/Приёмы/Журнал», закреплённая кнопка, журнал сворачивается, последняя карточка доступна',
    mobilePrepShown &&
      mobileBattleProblems.length === 0 &&
      mobileBattleRows.every((r) => r.didMove) &&
      mobileBleedSeen &&
      mobilePersistOk &&
      mobilePushOk,
    `${mobileBattleRows.map((r) => `${r.size}: ${r.didMove ? 'ход' : 'без хода'}, эффектов ${r.effectsVisible}, журнал ${r.logEntriesOpen}`).join('; ')}; кровотечение видно: ${mobileBleedSeen}; reload: ${mobilePersistOk}; кнопка: ${mobilePushOk}${mobileBattleProblems.length ? '; ' + mobileBattleProblems.join(' | ') : ''}`,
  );

  // C18. Повторяем первый бой только в изолированном контексте этого запуска.
  // 1 HP и кровотечение гарантируют поражение даже при уклонении. Свежий рейдер переживёт один выстрел.
  const finishRaiderFight = async (save, status) => {
    await page.evaluate((state) => window.localStorage.setItem('urba-save', JSON.stringify(state)), save);
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.battle-submit-bar button').click();
    const card = page.locator('.result-' + status);
    await card.waitFor({ timeout: 5000 });
    return card.innerText();
  };
  const losing = structuredClone(firstRaiderFight);
  losing.character.exp = 95;
  losing.battle.player.hp = 1;
  losing.battle.player.effects = [{ id: 'bleed', kind: 'dot', name: 'Кровотечение', value: 3, turnsLeft: 1 }];
  const lossText = await finishRaiderFight(losing, 'defeat');
  const lossSave = await readSave();
  // Дать окну результата завершить анимацию появления, чтобы снимки отражали итоговый вид.
  await page.waitForTimeout(350);
  await shot('19-defeat-mobile');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(150);
  await shot('20-defeat-desktop');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  const reloadedLoss = await readSave();
  const paidOnce = [lossSave, reloadedLoss].every((state) =>
    state.battle === null && state.character.level === 2 && state.character.exp === 0 &&
    state.character.freePoints === losing.character.freePoints + 2 && state.gold === 36 &&
    JSON.stringify(state.inventory) === JSON.stringify(losing.inventory)
  );
  const draw = structuredClone(firstRaiderFight);
  draw.battle.turn = 60;
  await finishRaiderFight(draw, 'draw');
  const drawn = await readSave();
  check(
    'C18',
    'Поражение от рейдера: +5 опыта, уровень без лечения, штраф один раз после reload, ничья без наград',
    lossText.includes('Опыт: +5') && lossText.includes('Новый уровень: 2') && lossText.includes('Потеряно крышек: 4') &&
      lossSave.character.hp === Math.round(losing.battle.player.maxHp * 0.25) && paidOnce &&
      drawn.character.exp === draw.character.exp && drawn.gold === draw.gold && drawn.battle === null,
    `HP: ${lossSave.character.hp}, уровень: ${lossSave.character.level}, опыт: ${lossSave.character.exp}, после перезагрузки: ${reloadedLoss.character.exp}, ничья: ${drawn.character.exp}`,
  );

  // ---------- 11. Консоль ----------
  check('C11', 'Консоль браузера без ошибок', consoleErrors.length === 0, `ошибок: ${consoleErrors.length}`);

  // ---------- 12. Десктопный макет: сцена 60%×60vh, персонаж справа, задания под сценой, чат одной строкой ----------
  check(
    'C12',
    'Десктопный макет: сцена 60%×60vh, персонаж 40%×60vh справа, задания на всю ширину под ними (текущая цель выше), чат свёрнут в одну строку в самом низу',
    Boolean(layoutOk),
    layout.scene && layout.chat && layout.hero && layout.quests
      ? `сцена ${layout.scene.w}×${layout.scene.h}, персонаж ${layout.hero.w}×${layout.hero.h} x=${layout.hero.x}, задания ${layout.quests.w}×${layout.quests.h} y=${layout.quests.y}, чат ${layout.chat.w}×${layout.chat.h} y=${layout.chat.y}`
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
if (failed > 0 || consoleErrors.length > 0 || checks.length < 18) exitCode = 1;
log(`EXIT: ${exitCode}`);

writeFileSync(join(SHOTS, 'run-log.txt'), lines.join('\n'), 'utf8');
process.exit(exitCode);
