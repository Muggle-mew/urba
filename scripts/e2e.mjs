// E2E-проверка URBA: полноценный десктопный макет (одно окно), карта, фракции, InteractiveScene, mobile-first.
// Запуск: node scripts/e2e.mjs   (нужен работающий preview на http://localhost:4173/)
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';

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
  log('Chromium: ' + browser.version());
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
    const raw = await page.evaluate(() => window.localStorage.getItem('urba-save-v3'));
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

  // ---------- 1. Создание персонажа: нейтральный старт (#12) ----------
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('.create-screen', { timeout: 10000 });
  await measureFit('Создание персонажа');
  const h1Create = await page.locator('h1').first().innerText();
  const createText = (await page.locator('.create-screen').innerText()).replace(/\s+/g, ' ');
  const noFactionChoice =
    (await page.locator('.faction-grid').count()) === 0 && (await page.locator('.faction-card').count()) === 0;
  await page.locator('[aria-label="Следующий аватар"]').click();
  await page.locator('#hero-name').fill('Проверка');
  await shot('01-create');
  await page.getByRole('button', { name: 'Начать игру' }).click();
  await page.waitForSelector('.location-scene-cell', { timeout: 10000 });
  const locTitle = await page.locator('.location-title').innerText();
  const heroName = await page.locator('.hero-name').innerText();
  const factionLine = await page.locator('.hero-faction').innerText();
  const initialSave = await readSave();
  const oldKeyEmpty = await page.evaluate(() => localStorage.getItem('urba-save') === null);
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
    'Создание персонажа: без выбора фракции; нейтральный старт в новом профиле v3; локация: сцена, панель персонажа (6 слотов), чат-заглушка',
    h1Create === 'Создание персонажа' &&
      noFactionChoice &&
      createText.includes('нейтралом') &&
      createText.includes('только базовая атака') &&
      locTitle === 'Убежище 12' &&
      heroName === 'Проверка' &&
      factionLine.includes('Нейтрал') &&
      initialSave?.version === 3 &&
      initialSave?.character?.faction === null &&
      initialSave?.character?.hasSworn === false &&
      oldKeyEmpty &&
      sceneAtLocation === 1 &&
      equipSlots === 6 &&
      chatCollapsed === 1 &&
      chatCollapsedAgain === 1 &&
      Boolean(chatCollapsedBox) &&
      chatCollapsedBox.height <= 80 &&
      chatStub &&
      tooltipOk,
    `${locTitle}, ${factionLine}, v${initialSave?.version}, слотов: ${equipSlots}, чат свёрнут: ${chatCollapsedBox ? Math.round(chatCollapsedBox.height) : '?'}px, подсказка экипировки: ${tooltipOk}`,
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
      // #12: до появления AbilityUnlock у героя только обычная атака.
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
  for (let attempt = 1; attempt <= 6; attempt++) {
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
        // #12: при пустой таблице AbilityUnlock у героя нет ни 7 навыков, ни 3 связок.
        const noAbilityUi =
          (await page.locator('.combo-card').count()) === 0 &&
          (await page.getByRole('button', { name: 'Приёмы', exact: true }).count()) === 0;
        // #12: блока «Приёмы» нет вовсе (до появления способностей он скрыт).
        const battleHint = (await page.locator('.battle-abilities').count()) === 0;
        // Обычная атака: выбранные зоны сохраняются после хода, активного приёма нет.
        await page.locator('.zone-btn.attack').filter({ hasText: 'Голова' }).click();
        const submit = page.locator('.battle-panel button.btn-primary.btn-big');
        if ((await page.locator('.zone-btn.attack.selected').count()) !== 2) {
          throw new Error('Зоны атаки не выбраны');
        }
        await submit.click();
        await page.getByRole('button', { name: /^Совершить ход/ }).waitFor({ timeout: 3000 });
        const zonePersistOk =
          (await page.locator('.zone-btn.attack.selected').count()) === 2 &&
          (await page.locator('.zone-btn.defense.selected').count()) === 2 &&
          (await page.locator('.combo-card.active').count()) === 0;
        if (!zonePersistOk) throw new Error('Зоны не сохранились после обычной атаки');
        let before = await readSave();
        // Ещё один ход, чтобы в бою было несколько записей журнала.
        if (before?.battle?.status === 'ongoing') {
          await page.locator('.battle-panel button.btn-primary.btn-big').click();
          await page.waitForTimeout(350);
          before = await readSave();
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
          noAbilities: noAbilityUi && battleHint && zonePersistOk,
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
    'Сохранение боя: reload после хода возвращает тот же ход, HP, заряд, эффекты и журнал; лишнего тика и восстановления нет; у героя нет приёмов, обучение блок/пробитие показано',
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
  // #12: у нейтрала нет бонуса фракции и навыков; свободные очки и экипировка видны как раньше.
  const invFeaturesOk =
    invText.includes('от экипировки') &&
    /Свободных очков: \d+/.test(invText) &&
    !invText.includes('Бонус фракции') &&
    !invText.includes('Изученные приёмы') &&
    !invText.includes('Связки');
  check(
    'C3',
    'Инвентарь: очко характеристики и экипировка; видны свободные очки, «+N от экипировки»; у нейтрала нет бонуса фракции, разделов приёмов и связок',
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
    const raw = window.localStorage.getItem('urba-save-v3');
    if (!raw) return;
    const s = JSON.parse(raw);
    s.inventory = [...s.inventory, item];
    window.localStorage.setItem('urba-save-v3', JSON.stringify(s));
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

  // Перед проверкой подземелья усиливаем героя, чтобы исход одиночного боя не зависел от случайности:
  // ранний баланс #12 не меняется, а проверка C8 посвящена входу, комнатам и переходу.
  const beforeDungeon = await readSave();
  beforeDungeon.character.level = 5;
  beforeDungeon.character.exp = 0;
  beforeDungeon.character.hp = 124;
  await page.evaluate((s) => window.localStorage.setItem('urba-save-v3', JSON.stringify(s)), beforeDungeon);
  await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('.location-scene-cell', { timeout: 8000 });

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
  const savedRaw = await page.evaluate(() => window.localStorage.getItem('urba-save-v3'));
  const saved = savedRaw ? JSON.parse(savedRaw) : null;
  check(
    'C9',
    'Сохранение v3: после перезагрузки восстановлены подземелье, комната и крышки',
    goldAfterReload === goldBeforeReload &&
      floorAfterReload === 'Этаж 1 / 3' &&
      currentAfterReload.includes('Комната 2') &&
      saved?.dungeon?.dungeonId === 'dungeon_bunker' &&
      saved?.dungeon?.resolved?.includes('f0r0') === true &&
      saved?.version === 3,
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

  // ---------- 16. Мобильный бой: сводка, вкладки, закреплённое действие, журнал ----------
  // #12: у героя только обычная атака, поэтому вкладки «Приёмы» нет; бой берём с рейдером у Убежища.
  const preMobileBattle = await readSave();
  preMobileBattle.locationId = 'loc_shelter12';
  preMobileBattle.travel = null;
  preMobileBattle.dungeon = null;
  preMobileBattle.battle = null;
  preMobileBattle.battleSource = 'location';
  preMobileBattle.character.level = 1;
  preMobileBattle.character.exp = 0;
  preMobileBattle.character.hp = 76;
  await page.evaluate((s) => window.localStorage.setItem('urba-save-v3', JSON.stringify(s)), preMobileBattle);
  await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('.location-scene-cell', { timeout: 8000 });
  await page.locator('[data-sprite-id="enemy:en_raider"]').click();
  await page.waitForSelector('.prebattle-modal', { timeout: 5000 });
  await page.waitForTimeout(350);
  const mobilePrep = (await page.locator('.prebattle-modal').innerText()).replace(/\s+/g, ' ');
  await shot('17-mobile-prebattle');
  const mobilePrepShown = mobilePrep.includes('HP') && mobilePrep.includes('заряд');
  await page.getByRole('button', { name: 'В бой', exact: true }).click();
  await page.waitForSelector('.battle-panel', { timeout: 5000 });

  const battleReport = {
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
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(250);
    // «Зоны» — единственная вкладка действий; вкладка «Приёмы» отсутствует.
    await page.locator('.battle-mobile-tabs').getByRole('button', { name: 'Зоны', exact: true }).click();
    const st0 = await readSave();
    let didMove = false;
    if (st0?.battle?.status === 'ongoing') {
      const submitBtn = page.locator('.battle-submit-bar button');
      if (await submitBtn.isEnabled()) {
        const turnBefore = st0.battle.turn;
        await submitBtn.click();
        await page.waitForFunction(
          (t) => {
            const raw = window.localStorage.getItem('urba-save-v3');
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
    await page.waitForTimeout(150);
    const s = await battleReport.snapshot();
    const row = { size: `${w}×${h}`, s, didMove };
    mobileBattleRows.push(row);
    const problems = [];
    if (!s.summary) problems.push('нет сводки');
    if (!s.summary || s.summary.top < 0 || s.summary.bottom > h + 1) problems.push('сводка вне экрана');
    if (!s.submit || s.submit.bottom > h + 1 || s.submit.top < 0) problems.push('кнопка хода вне экрана');
    if (!s.submit || s.submit.h < 44) problems.push('кнопка хода < 44px');
    if (s.tabsCount !== 2 || s.tabsMinH < 44 || !s.tabsVisible) problems.push('вкладки');
    if (s.activeTab !== 'Зоны') problems.push('активна не «Зоны»');
    if (s.scrollY !== 0 || s.pageScroll > 1) problems.push('страница прокручивается');
    if (!/HP/.test(s.playerStats) || !/HP/.test(s.enemyStats) || !/Заряд/.test(s.playerStats)) problems.push('нет HP/заряда в сводке');
    if (!/Прошлый ход: нанесено \d+ · получено \d+/.test(s.summaryText)) problems.push('нет итога прошлого хода');
    if (!/Следующее действие: обычная атака · 0 ед\. заряда/.test(s.summaryText)) problems.push('нет строки следующего действия');
    if (s.logVisible) problems.push('журнал виден во вкладке «Зоны»');
    if (s.abilitiesVisible || !s.zoneVisible) problems.push('вкладка «Зоны» показывает лишнее');
    if ((await page.locator('.battle-panel .combo-card').count()) !== 0) problems.push('есть карточки приёмов');
    if ((await page.getByRole('button', { name: 'Приёмы', exact: true }).count()) !== 0) problems.push('есть вкладка «Приёмы»');
    // Вкладка «Журнал»: полный журнал, сворачивание/разворачивание, кнопка хода остаётся закреплённой.
    await page.locator('.battle-mobile-tabs').getByRole('button', { name: 'Журнал', exact: true }).click();
    await page.waitForTimeout(200);
    const j1 = await battleReport.snapshot();
    if (!j1.logVisible || j1.logEntries < 2) problems.push('журнал не раскрыт');
    if (!j1.submit || j1.submit.bottom > h + 1 || j1.submit.h < 44) problems.push('кнопка не закреплена в журнале');
    if (j1.panelScrollVisible || j1.abilitiesVisible) problems.push('панель зон видна в журнале');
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
    row.logEntriesOpen = j1.logEntries;
    row.effectsVisible = s.enemyEffects.length + s.playerEffects.length;
    if (problems.length) mobileBattleProblems.push(`${w}×${h}: ${problems.join(', ')}`);
  }
  // Перезагрузка на мобильном: бой на том же ходу, снова вкладка «Зоны», сводка с прошлым ходом.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('.battle-panel', { timeout: 10000 });
  const afterMobileReload = await readSave();
  const mobileSummaryAfterReload = await page
    .locator('.battle-mobile-summary')
    .innerText()
    .then((t) => t.replace(/\s+/g, ' '));
  const mobileActiveTab = (await page.locator('.battle-mobile-tabs button[aria-pressed="true"]').innerText()).trim();
  const mobilePersistOk =
    afterMobileReload?.battle?.status === 'ongoing' &&
    /Прошлый ход: нанесено/.test(mobileSummaryAfterReload) &&
    mobileActiveTab === 'Зоны';
  const mobilePush = await page.locator('.battle-submit-bar button').boundingBox();
  const mobilePushOk = Boolean(mobilePush) && mobilePush.y + mobilePush.height <= 844 + 1 && mobilePush.height >= 44;
  log('  мобильный бой: ' + mobileBattleRows.map((r) => `${r.size}${r.problems.length ? ' [ошибки: ' + r.problems.join(', ') + ']' : ' ок'}`).join('; '));
  check(
    'C16',
    'Мобильный бой 360×800 / 390×844 / 433×938: сводка (HP, заряд, итог хода, следующее действие), вкладки «Зоны/Журнал» без «Приёмов», закреплённая кнопка, журнал сворачивается',
    mobilePrepShown &&
      mobileBattleProblems.length === 0 &&
      mobileBattleRows.every((r) => r.didMove) &&
      mobilePersistOk &&
      mobilePushOk,
    `${mobileBattleRows.map((r) => `${r.size}: ${r.didMove ? 'ход' : 'без хода'}, журнал ${r.logEntriesOpen}`).join('; ')}; reload: ${mobilePersistOk}; кнопка: ${mobilePushOk}${mobileBattleProblems.length ? '; ' + mobileBattleProblems.join(' | ') : ''}`,
  );

  // C18. Повторяем первый бой только в изолированном контексте этого запуска.
  // 1 HP и кровотечение гарантируют поражение даже при уклонении. Свежий рейдер переживёт один выстрел.
  const finishRaiderFight = async (save, status) => {
    await page.evaluate((state) => window.localStorage.setItem('urba-save-v3', JSON.stringify(state)), save);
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

  // ---------- 19. Экран «Лор» (#12, PR7) ----------
  await page.setViewportSize({ width: 1440, height: 900 });
  // После проверки ничьей закрываем окно результата, чтобы вернуться на локацию.
  if (await page.getByRole('button', { name: 'Вернуться в локацию' }).count()) {
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
  }
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  await page.locator('.hero-lore-btn').click();
  await page.waitForSelector('.lore-screen', { timeout: 5000 });
  await measureFit('Лор');
  const loreTabs = await page.locator('.lore-tab .lore-tab-label').allInnerTexts();
  const loreFirst = await page.locator('.lore-panel:not([hidden])').innerText();
  const loreTabHeights = await page
    .locator('.lore-tab')
    .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  await shot('21-lore-desktop');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(120);
  const loreAfterRight = await page.locator('.lore-tab.is-active .lore-tab-label').innerText();
  await page.locator('.lore-tab').filter({ hasText: 'Фракции' }).click();
  await page.waitForTimeout(150);
  const loreFactions = (await page.locator('.lore-panel:not([hidden])').innerText()).replace(/\s+/g, ' ');
  const loreMatrixRows = await page.locator('.lore-panel:not([hidden]) table.lore-table tbody tr').count();
  const loreNoSpoilers = !loreFactions.includes('Глубинный разлом') && !loreFactions.includes('кому отдать технологию');
  await shot('22-lore-factions-desktop');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  const loreBackToLocation = (await page.locator('.lore-screen').count()) === 0;
  // С карты: кнопка «Лор» в верхней панели и возврат на карту.
  await page.getByRole('button', { name: 'Карта', exact: true }).click();
  await page.waitForSelector('.map-shell', { timeout: 5000 });
  await page.locator('.top-bar-right').getByRole('button', { name: 'Лор', exact: true }).click();
  await page.waitForSelector('.lore-screen', { timeout: 5000 });
  const mapLoreOpened = (await page.locator('.lore-screen').count()) === 1;
  await page.locator('.lore-back').click();
  await page.waitForSelector('.map-shell', { timeout: 5000 });
  const loreBackToMap = (await page.locator('.map-shell').count()) === 1;
  // Мобильный лор: 7 вкладок, горизонтальный ряд, нет переполнения страницы, таблица прокручивается внутри.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.top-bar-right').getByRole('button', { name: 'Лор', exact: true }).click();
  await page.waitForSelector('.lore-screen', { timeout: 5000 });
  const mobLoreTabs = await page.locator('.lore-tab').count();
  const mobLoreRow = await page.locator('.lore-tabs').evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  const mobLoreOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.locator('.lore-tab').filter({ hasText: 'Фракции' }).click();
  await page.waitForTimeout(200);
  const mobTable = await page
    .locator('.lore-panel:not([hidden]) .lore-table-wrap')
    .first()
    .evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  const mobLoreOverflow2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await shot('23-lore-mobile-factions');
  await page.locator('.lore-back').click();
  await page.waitForSelector('.map-shell', { timeout: 5000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'К локации' }).click();
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  check(
    'C19',
    'Лор: 7 вкладок, клавиатура, матрица отношений без спойлеров, вход с карты и панели героя, возврат, мобильная таблица',
    loreTabs.join(',') === 'История,Города,Фракции,Мутанты,Кибернетика,Сюжет,Жаргон' &&
      loreFirst.includes('21 век') &&
      loreTabHeights.every((h) => h >= 44) &&
      loreAfterRight === 'Города' &&
      loreMatrixRows >= 10 &&
      loreNoSpoilers &&
      loreBackToLocation &&
      mapLoreOpened &&
      loreBackToMap &&
      mobLoreTabs === 7 &&
      mobLoreRow.sw > mobLoreRow.cw &&
      mobLoreOverflow <= 1 &&
      mobLoreOverflow2 <= 1 &&
      mobTable.sw > mobTable.cw,
    `вкладки: ${loreTabs.join(',')}; матрица: ${loreMatrixRows} строк; мобильно: вкладок ${mobLoreTabs}, переполнение ${mobLoreOverflow}px, таблица ${mobTable.sw}/${mobTable.cw}`,
  );

  // ---------- 20. Присяга (#12, PR5): пороги, цена, предпоказ, повторный вход, 499 ----------
  const setSaveAndReload = async (state) => {
    await page.evaluate((s) => window.localStorage.setItem('urba-save-v3', JSON.stringify(s)), state);
    await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.location-scene-cell', { timeout: 8000 });
  };
  const openNpc = async (npcId) => {
    await page.locator(`[data-sprite-id="npc:${npcId}"]`).click();
    await page.waitForSelector('.npc-layout', { timeout: 5000 });
  };
  const backToLocation = async () => {
    await page.getByRole('button', { name: '← В локацию' }).click();
    await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  };
  let oathBase = await readSave();
  await setSaveAndReload({
    ...oathBase,
    locationId: 'loc_shelter12',
    travel: null,
    battle: null,
    battleSource: 'location',
    dungeon: null,
    gold: 1000,
    character: { ...oathBase.character, level: 10, exp: 0, hp: 100, spirit: 30, faction: null, hasSworn: false },
  });
  await openNpc('npc_rep_ustav');
  const lvl10Text = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
  const lvl10Blocked =
    lvl10Text.includes('Присяга откроется на 11-м уровне') &&
    (await page.locator('.oath-panel .oath-actions button').count()) === 0;
  await backToLocation();

  oathBase = await readSave();
  await setSaveAndReload({
    ...oathBase,
    character: { ...oathBase.character, level: 11, exp: 0, hp: 196, spirit: 30, faction: null, hasSworn: false },
    gold: 1000,
  });
  await openNpc('npc_rep_ustav');
  let oathText = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
  const previewRows = await page.locator('.oath-change').allInnerTexts();
  const freeEntry = oathText.includes('Присяга фракции «Устав»') && oathText.includes('бесплатно — первый вход');
  const previewOk =
    previewRows.some((t) => t.includes('Сила')) &&
    previewRows.some((t) => t.includes('Макс. здоровье'));
  await shot('24-oath-preview');
  await page.getByRole('button', { name: /Присягнуть фракции «Устав»/ }).click();
  await page.waitForSelector('.oath-confirm', { timeout: 3000 });
  await page.waitForTimeout(200);
  const confirmBtn = page.getByRole('button', { name: 'Подтвердить присягу' });
  const confirmBox = await confirmBtn.boundingBox();
  const confirmVisible =
    Boolean(confirmBox) && confirmBox.y >= 0 && confirmBox.y + confirmBox.height <= 900 + 1;
  const confirmFocused = await confirmBtn.evaluate((el) => document.activeElement === el);
  await measureFit('Присяга: подтверждение');
  await shot('25-oath-confirm');
  await confirmBtn.click();
  await page.waitForTimeout(500);
  let oathSave = await readSave();
  const entryOk =
    oathSave?.character?.faction === 'ustav' &&
    oathSave?.character?.hasSworn === true &&
    oathSave?.gold === 1000 &&
    oathSave?.character?.stats?.strength === 5;
  oathText = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
  const exitOffer = oathText.includes('Выход из фракции «Устав»') && oathText.includes('500 крышек');
  await page.getByRole('button', { name: /Выйти из фракции «Устав»/ }).click();
  await page.getByRole('button', { name: 'Подтвердить выход' }).click();
  await page.waitForTimeout(500);
  oathSave = await readSave();
  const exitOk =
    oathSave?.character?.faction === null &&
    oathSave?.character?.hasSworn === true &&
    oathSave?.gold === 500 &&
    oathSave?.character?.stats?.strength === 5;
  oathText = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
  const reentryOffer = oathText.includes('Присяга фракции «Устав»') && oathText.includes('500 крышек');
  await page.getByRole('button', { name: /Присягнуть фракции «Устав»/ }).click();
  await page.getByRole('button', { name: 'Подтвердить присягу' }).click();
  await page.waitForTimeout(500);
  oathSave = await readSave();
  const reentryOk = oathSave?.character?.faction === 'ustav' && oathSave?.gold === 0;
  await backToLocation();
  const heroUstav = (await page.locator('.hero-panel').innerText()).replace(/\s+/g, ' ');
  await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('.location-scene-cell', { timeout: 8000 });
  const afterFactionReload = await readSave();
  const persistFaction = heroUstav.includes('Устав') && afterFactionReload?.character?.faction === 'ustav';
  // 499 крышек: выйти из Устава нельзя, кнопка недоступна, причина видна.
  oathBase = await readSave();
  await setSaveAndReload({ ...oathBase, gold: 499 });
  await openNpc('npc_rep_ustav');
  const poorText = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
  const poorBtn = page.locator('.oath-panel .oath-actions button').first();
  const poorOk =
    poorText.includes('Не хватает крышек') &&
    poorText.includes('нужно 500') &&
    poorText.includes('есть 499') &&
    (await poorBtn.isDisabled());
  await backToLocation();
  check(
    'C20',
    'Присяга Уставу: до 11 уровня нельзя; первый вход бесплатно, выход 500, повторный вход 500; предпоказ изменений; 499 — недоступно; после reload членство сохраняется',
    lvl10Blocked &&
      freeEntry &&
      previewOk &&
      entryOk &&
      exitOffer &&
      exitOk &&
      reentryOffer &&
      reentryOk &&
      persistFaction &&
      poorOk &&
      confirmVisible &&
      confirmFocused,
    `10 ур.: ${lvl10Blocked}; вход: ${entryOk}; выход: ${exitOk}; повторный вход: ${reentryOk}; 499: ${poorOk}; подтверждение видно: ${confirmVisible}, фокус: ${confirmFocused}`,
  );

  // ---------- 21. Смена фракции через двух представителей (#12, PR5) ----------
  let changeState = await readSave();
  changeState = {
    ...changeState,
    locationId: 'loc_salt_tract',
    gold: 1000,
    travel: null,
    battle: null,
    battleSource: 'location',
    dungeon: null,
    character: { ...changeState.character, level: 11, exp: 0, faction: 'ustav', hasSworn: true },
  };
  await setSaveAndReload(changeState);
  await openNpc('npc_rep_anarhiya');
  const otherText = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
  const leaveFirstOk =
    otherText.includes('Герой уже состоит во фракции «Устав»') &&
    otherText.includes('Капитан Грань в «Убежище 12»') &&
    (await page.locator('.oath-panel .oath-actions button').count()) === 0;
  await backToLocation();
  changeState = await readSave();
  await setSaveAndReload({ ...changeState, locationId: 'loc_shelter12', travel: null, battle: null, dungeon: null });
  await openNpc('npc_rep_ustav');
  await page.getByRole('button', { name: /Выйти из фракции «Устав»/ }).click();
  await page.getByRole('button', { name: 'Подтвердить выход' }).click();
  await page.waitForTimeout(500);
  let changed = await readSave();
  const exitBeforeSwitch =
    changed?.character?.faction === null && changed?.character?.hasSworn === true && changed?.gold === 500;
  await backToLocation();
  changed = await readSave();
  await setSaveAndReload({
    ...changed,
    locationId: 'loc_salt_tract',
    travel: null,
    battle: null,
    dungeon: null,
  });
  await openNpc('npc_rep_anarhiya');
  const anaText = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
  const anaPreview = await page.locator('.oath-change').allInnerTexts();
  const anaOffer =
    anaText.includes('Присяга фракции «Анархия»') &&
    anaText.includes('500 крышек') &&
    anaPreview.some((t) => t.includes('Сила')) &&
    anaPreview.some((t) => t.includes('Ловкость'));
  await page.getByRole('button', { name: /Присягнуть фракции «Анархия»/ }).click();
  await page.getByRole('button', { name: 'Подтвердить присягу' }).click();
  await page.waitForTimeout(500);
  changed = await readSave();
  const switchOk =
    changed?.character?.faction === 'anarhiya' &&
    changed?.gold === 0 &&
    changed?.character?.stats?.dexterity === 5;
  // После входа в Анархию осталось 0 крышек (было 500 после выхода, вход стоил 500).
  const anaGold = changed?.gold;
  await shot('26-oath-anarhiya');
  await backToLocation();
  check(
    'C21',
    'Смена фракции: у чужого представителя прямой переход запрещён; выход у своего за 500, затем вход у нового за 500; бонусы прежней фракции сняты',
    leaveFirstOk && exitBeforeSwitch && anaOffer && switchOk && anaGold === 0,
    `чужой представитель: ${leaveFirstOk}; выход: ${exitBeforeSwitch}; вход в Анархию: ${switchOk}, крышек: ${anaGold}`,
  );

  // ---------- 22. Старый профиль: предупреждение, отмена, отсутствие импорта, сохранность ключа ----------
  const oldV2Raw = readFileSync(new URL('../packages/engine/tests/stage-a-baseline-v2.json', import.meta.url), 'utf8');
  const ctxOld = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
  const oldPage = await ctxOld.newPage();
  oldPage.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  oldPage.on('pageerror', (err) => consoleErrors.push('pageerror: ' + err.message));
  await oldPage.addInitScript((raw) => {
    window.localStorage.setItem('urba-save', raw);
  }, oldV2Raw);
  await oldPage.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
  await oldPage.waitForSelector('.stage-a-gate', { timeout: 10000 });
  const gateText = (await oldPage.locator('.stage-a-gate').innerText()).replace(/\s+/g, ' ');
  const beforeGate = await oldPage.evaluate(() => ({
    newKey: window.localStorage.getItem('urba-save-v3'),
    oldKey: window.localStorage.getItem('urba-save'),
  }));
  await oldPage.screenshot({ path: join(SHOTS, '27-start-warning.png') });
  await oldPage.getByRole('button', { name: 'Не сейчас' }).click();
  await oldPage.waitForTimeout(200);
  const declinedText = (await oldPage.locator('.stage-a-gate').innerText()).replace(/\s+/g, ' ');
  const afterDecline = await oldPage.evaluate(() => ({
    newKey: window.localStorage.getItem('urba-save-v3'),
    oldKey: window.localStorage.getItem('urba-save'),
  }));
  await oldPage.getByRole('button', { name: 'Начать новую версию' }).click();
  await oldPage.waitForSelector('.create-screen', { timeout: 5000 });
  const newKeyOnCreate = await oldPage.evaluate(() => window.localStorage.getItem('urba-save-v3'));
  await oldPage.locator('#hero-name').fill('Новый');
  await oldPage.getByRole('button', { name: 'Начать игру' }).click();
  await oldPage.waitForSelector('.location-scene-cell', { timeout: 10000 });
  const afterCreate = await oldPage.evaluate(() => ({
    newKey: window.localStorage.getItem('urba-save-v3'),
    oldKey: window.localStorage.getItem('urba-save'),
  }));
  const newHeroName = await oldPage.locator('.hero-name').innerText();
  await ctxOld.close();
  // v2-сохранение, положенное в новый ключ, не импортируется: показывается экран восстановления
  // (неизвестная версия), создание героя недоступно, исходник не затирается.
  const ctxImport = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
  const importPage = await ctxImport.newPage();
  importPage.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  importPage.on('pageerror', (err) => consoleErrors.push('pageerror: ' + err.message));
  await importPage.addInitScript((raw) => {
    window.localStorage.setItem('urba-save-v3', raw);
  }, oldV2Raw);
  await importPage.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
  await importPage.waitForSelector('.save-recovery', { timeout: 10000 });
  const importRecovery = (await importPage.locator('.save-recovery').count()) === 1;
  const importRecoveryText = (await importPage.locator('.save-recovery').innerText()).replace(/\s+/g, ' ');
  const importNoCreate = (await importPage.locator('.create-screen').count()) === 0;
  const importNotLoaded = (await importPage.locator('.location-scene-cell').count()) === 0;
  const stillOldInNewKey = (await importPage.evaluate(() => window.localStorage.getItem('urba-save-v3'))) === oldV2Raw;
  const importRecoveryOk =
    importRecovery && importRecoveryText.includes('другой версией игры') && importNoCreate && importNotLoaded;
  await ctxImport.close();
  const newProfile = afterCreate.newKey ? JSON.parse(afterCreate.newKey) : null;
  check(
    'C22',
    'Старый профиль: предупреждение и отмена не создают новый ключ; подтверждение создаёт v3; старый ключ не изменён; v2 в новом ключе не импортируется, а ведёт на экран восстановления без затирания',
    gateText.includes('Старый герой не переносится') &&
      beforeGate.newKey === null &&
      beforeGate.oldKey === oldV2Raw &&
      declinedText.includes('Новая версия не запущена') &&
      afterDecline.newKey === null &&
      afterDecline.oldKey === oldV2Raw &&
      newKeyOnCreate === null &&
      afterCreate.oldKey === oldV2Raw &&
      newProfile?.version === 3 &&
      newProfile?.character?.faction === null &&
      newProfile?.character?.name === 'Новый' &&
      newHeroName === 'Новый' &&
      importRecoveryOk &&
      stillOldInNewKey,
    `отмена: новый ключ ${afterDecline.newKey === null ? 'не создан' : 'создан'}; v3: ${newProfile?.version}, герой «${newProfile?.character?.name}»; импорт v2: экран восстановления ${importRecovery}, создание ${importNoCreate ? 'закрыто' : 'открыто'}, ключ ${stillOldInNewKey ? 'не изменён' : 'изменён'}`,
  );
  // ---------- 23. Ошибка записи при присяге: вход, платный выход, повторный вход ----------
  // На каждом этапе отказ setItem не меняет ни UI, ни storage; затем смена звука и F5
  // не должны записать присягу или списать крышки. Плюс успешные выход и повторный вход.
  const coreOf = (state) =>
    state && {
      faction: state.character.faction,
      hasSworn: state.character.hasSworn,
      gold: state.gold,
      hp: state.character.hp,
      spirit: state.character.spirit,
    };
  const coreEq = (state, expected) => JSON.stringify(coreOf(state)) === JSON.stringify(expected);
  const breakSaveWrites = async () => {
    await page.evaluate(() => {
      const proto = Storage.prototype;
      if (!window.__urbaOriginalSetItem) window.__urbaOriginalSetItem = proto.setItem;
      proto.setItem = function (key, value) {
        if (key === 'urba-save-v3') throw new Error('QuotaExceededError');
        return window.__urbaOriginalSetItem.call(this, key, value);
      };
    });
  };
  const restoreSaveWrites = async () => {
    await page.evaluate(() => {
      if (window.__urbaOriginalSetItem) {
        Storage.prototype.setItem = window.__urbaOriginalSetItem;
        delete window.__urbaOriginalSetItem;
      }
    });
  };
  const toastTextNow = async () =>
    (await page.locator('.app-error-toast').innerText().catch(() => '')).replace(/\s+/g, ' ');
  const flashTextNow = async () =>
    (await page.locator('.npc-shell .banner').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
  const oathPanelNow = async () => (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
  const toggleSound = async () => {
    await page.locator('.top-bar-right button[aria-label*="звук"]').click();
    await page.waitForTimeout(300);
  };
  const reloadToLocation = async () => {
    await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.location-scene-cell', { timeout: 8000 });
  };
  const neutralCore = { faction: null, hasSworn: false, gold: 1000, hp: 196, spirit: 30 };
  const memberCore = { faction: 'ustav', hasSworn: true, gold: 1000, hp: 210, spirit: 30 };
  const neutralSwornCore = { faction: null, hasSworn: true, gold: 500, hp: 196, spirit: 30 };

  // 23a. Вход: отказ записи не должен оставлять UI с фракцией и не должен открывать платный выход.
  let writeBase = await readSave();
  await setSaveAndReload({
    ...writeBase,
    locationId: 'loc_shelter12',
    travel: null,
    battle: null,
    battleSource: 'location',
    dungeon: null,
    gold: 1000,
    character: { ...writeBase.character, level: 11, exp: 0, hp: 196, spirit: 30, faction: null, hasSworn: false },
  });
  const soundStart = (await readSave()).settings.sound;
  await openNpc('npc_rep_ustav');
  await page.getByRole('button', { name: /Присягнуть фракции «Устав»/ }).click();
  await page.waitForSelector('.oath-confirm', { timeout: 3000 });
  await breakSaveWrites();
  await page.getByRole('button', { name: 'Подтвердить присягу' }).click();
  await page.waitForTimeout(500);
  const enterToast = await toastTextNow();
  const enterFlash = await flashTextNow();
  const enterPanel = await oathPanelNow();
  const enterUiOk =
    enterToast.includes('Не удалось сохранить') &&
    enterFlash.includes('Изменение не сохранено') &&
    !enterFlash.includes('Присяга принесена') &&
    enterPanel.includes('Присяга фракции «Устав»') &&
    enterPanel.includes('бесплатно — первый вход') &&
    !enterPanel.includes('Выход из фракции «Устав»') &&
    (await page.locator('.oath-confirm').count()) === 0;
  const enterStorage = await readSave();
  const enterStorageOk = coreEq(enterStorage, neutralCore);
  await shot('28-oath-save-error-enter');
  await restoreSaveWrites();
  await backToLocation();
  const enterHeroFaction = (await page.locator('.hero-faction').innerText().catch(() => '')).replace(/\s+/g, ' ');
  await toggleSound();
  const afterEnterSound = await readSave();
  const enterSoundOk = afterEnterSound?.settings?.sound === !soundStart && coreEq(afterEnterSound, neutralCore);
  await reloadToLocation();
  const afterEnterReload = await readSave();
  const enterReloadOk =
    coreEq(afterEnterReload, neutralCore) && afterEnterReload?.settings?.sound === !soundStart;
  log(`  C23a вход: тост «${enterToast.slice(0, 40)}», флеш «${enterFlash.slice(0, 40)}», герой «${enterHeroFaction}»`);

  // 23b. Платный выход: отказ записи оставляет героя в Уставе; звук и F5 не меняют членство.
  let memberBase = await readSave();
  await setSaveAndReload({
    ...memberBase,
    locationId: 'loc_shelter12',
    travel: null,
    battle: null,
    battleSource: 'location',
    dungeon: null,
    gold: 1000,
    character: { ...memberBase.character, level: 11, exp: 0, hp: 210, spirit: 30, faction: 'ustav', hasSworn: true },
  });
  const soundBeforeExit = (await readSave()).settings.sound;
  await openNpc('npc_rep_ustav');
  const exitOfferPanel = await oathPanelNow();
  const exitOfferOk =
    exitOfferPanel.includes('Выход из фракции «Устав»') &&
    exitOfferPanel.includes('500 крышек') &&
    (await page.locator('.oath-actions button').first().innerText()).includes('Выйти из фракции «Устав»');
  await page.getByRole('button', { name: /Выйти из фракции «Устав»/ }).click();
  await page.waitForSelector('.oath-confirm', { timeout: 3000 });
  await breakSaveWrites();
  await page.getByRole('button', { name: 'Подтвердить выход' }).click();
  await page.waitForTimeout(500);
  const exitToast = await toastTextNow();
  const exitFlash = await flashTextNow();
  const exitPanel = await oathPanelNow();
  const exitUiOk =
    exitToast.includes('Не удалось сохранить') &&
    exitFlash.includes('Изменение не сохранено') &&
    !exitFlash.includes('Вы вышли') &&
    exitPanel.includes('Выход из фракции «Устав»') &&
    !exitPanel.includes('бесплатно — первый вход') &&
    (await page.locator('.oath-confirm').count()) === 0;
  const exitStorage = await readSave();
  const exitStorageOk = coreEq(exitStorage, memberCore);
  await shot('29-oath-save-error-exit');
  await restoreSaveWrites();
  await backToLocation();
  await toggleSound();
  const afterExitSound = await readSave();
  await reloadToLocation();
  const afterExitReload = await readSave();
  const exitPersistOk =
    coreEq(afterExitSound, memberCore) &&
    coreEq(afterExitReload, memberCore) &&
    afterExitSound?.settings?.sound === !soundBeforeExit &&
    afterExitReload?.settings?.sound === !soundBeforeExit;
  log(`  C23b выход: тост «${exitToast.slice(0, 40)}», флеш «${exitFlash.slice(0, 40)}», герой ${afterExitReload?.character?.faction}`);

  // 23c. Успешный выход (500) → повторный вход с отказом записи → повторный вход успешно (500, без двойного списания).
  await openNpc('npc_rep_ustav');
  await page.getByRole('button', { name: /Выйти из фракции «Устав»/ }).click();
  await page.waitForSelector('.oath-confirm', { timeout: 3000 });
  await page.getByRole('button', { name: 'Подтвердить выход' }).click();
  await page.waitForTimeout(500);
  const afterExitSave = await readSave();
  const exitSuccessFlash = (await flashTextNow()).replace(/\s+/g, ' ');
  const afterExitPanel = await oathPanelNow();
  const exitSuccessOk =
    coreEq(afterExitSave, neutralSwornCore) &&
    exitSuccessFlash.includes('Вы вышли из фракции «Устав»') &&
    afterExitPanel.includes('Присяга фракции «Устав»') &&
    afterExitPanel.includes('500 крышек');
  await breakSaveWrites();
  await page.getByRole('button', { name: /Присягнуть фракции «Устав»/ }).click();
  await page.waitForSelector('.oath-confirm', { timeout: 3000 });
  await page.getByRole('button', { name: 'Подтвердить присягу' }).click();
  await page.waitForTimeout(500);
  const reentryToast = await toastTextNow();
  const reentryFlash = await flashTextNow();
  const reentryPanel = await oathPanelNow();
  const reentryUiOk =
    reentryToast.includes('Не удалось сохранить') &&
    reentryFlash.includes('Изменение не сохранено') &&
    !reentryFlash.includes('Присяга принесена') &&
    reentryPanel.includes('Присяга фракции «Устав»') &&
    reentryPanel.includes('500 крышек') &&
    !reentryPanel.includes('Выход из фракции «Устав»') &&
    (await page.locator('.oath-confirm').count()) === 0;
  const reentryStorage = await readSave();
  const reentryStorageOk = coreEq(reentryStorage, neutralSwornCore);
  await shot('30-oath-save-error-reentry');
  await restoreSaveWrites();
  await backToLocation();
  await toggleSound();
  const afterReentrySound = await readSave();
  await reloadToLocation();
  const afterReentryReload = await readSave();
  const reentryPersistOk = coreEq(afterReentrySound, neutralSwornCore) && coreEq(afterReentryReload, neutralSwornCore);
  await openNpc('npc_rep_ustav');
  await page.getByRole('button', { name: /Присягнуть фракции «Устав»/ }).click();
  await page.waitForSelector('.oath-confirm', { timeout: 3000 });
  await page.getByRole('button', { name: 'Подтвердить присягу' }).click();
  await page.waitForTimeout(500);
  const afterReentrySave = await readSave();
  const reentrySuccessOk =
    afterReentrySave?.character?.faction === 'ustav' &&
    afterReentrySave?.character?.hasSworn === true &&
    afterReentrySave?.gold === 0 &&
    afterReentrySave?.character?.hp === 196 &&
    afterReentrySave?.character?.spirit === 30;
  await backToLocation();
  log(`  C23c повторный вход: тост «${reentryToast.slice(0, 40)}», после успеха ${afterReentrySave?.character?.faction}/${afterReentrySave?.gold}`);
  check(
    'C23',
    'Отказ записи при присяге (вход, платный выход, повторный вход): UI и storage прежние, успех не объявлен; смена звука и F5 не записывают присягу; успешные выход/повторный вход без двойного списания',
    enterUiOk &&
      enterStorageOk &&
      enterHeroFaction.includes('Нейтрал') &&
      enterSoundOk &&
      enterReloadOk &&
      exitOfferOk &&
      exitUiOk &&
      exitStorageOk &&
      exitPersistOk &&
      exitSuccessOk &&
      reentryUiOk &&
      reentryStorageOk &&
      reentryPersistOk &&
      reentrySuccessOk,
    `вход: UI ${enterUiOk}, storage ${enterStorageOk}, звук ${enterSoundOk}, F5 ${enterReloadOk}; выход: UI ${exitUiOk}, storage ${exitStorageOk}, звук+F5 ${exitPersistOk}, успех ${exitSuccessOk}; повторный вход: UI ${reentryUiOk}, storage ${reentryStorageOk}, звук+F5 ${reentryPersistOk}, успех ${reentrySuccessOk}`,
  );

  // ---------- 24. Ошибка чтения getItem: экран восстановления, НЕ создание, без записи поверх ----------
  const recoveryBase = await readSave();
  const recoveryHero = (name, changes = {}) => ({
    ...structuredClone(recoveryBase),
    locationId: 'loc_shelter12',
    travel: null,
    battle: null,
    battleSource: 'location',
    dungeon: null,
    gold: 1000,
    ...changes,
    character: {
      ...structuredClone(recoveryBase.character),
      name,
      level: 11,
      exp: 0,
      hp: 196,
      spirit: 30,
      faction: null,
      hasSworn: false,
      ...(changes.character ?? {}),
    },
  });
  const openWithSave = async (raw, init) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    const p = await ctx.newPage();
    p.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    p.on('pageerror', (err) => consoleErrors.push('pageerror: ' + err.message));
    if (init) {
      await p.addInitScript(init, raw);
    } else {
      await p.addInitScript((value) => {
        if (window.localStorage.getItem('urba-save-v3') === null) window.localStorage.setItem('urba-save-v3', value);
      }, raw);
    }
    await p.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
    return { ctx, p };
  };
  const readErrorInit = (raw) => {
    const proto = Storage.prototype;
    const originalGet = proto.getItem;
    const originalSet = proto.setItem;
    window.__urbaOriginalGetItem = originalGet;
    if (originalGet.call(window.localStorage, 'urba-save-v3') === null) {
      originalSet.call(window.localStorage, 'urba-save-v3', raw);
    }
    // Флаг переживает F5: после восстановления доступа читаем героя без повторного отказа.
    let fail = window.localStorage.getItem('__urbaBreakRead') !== '0';
    window.__urbaSetReadFailure = (value) => {
      fail = value;
    };
    proto.getItem = function (key) {
      if (fail && key === 'urba-save-v3') throw new Error('SecurityError');
      return originalGet.call(this, key);
    };
  };
  const recoveryRaw = JSON.stringify(recoveryHero('Лира'));
  const recCtx = await openWithSave(recoveryRaw, readErrorInit);
  const recPage = recCtx.p;
  await recPage.waitForSelector('.save-recovery', { timeout: 10000 });
  const readErrText = (await recPage.locator('.save-recovery').innerText()).replace(/\s+/g, ' ');
  const readErrUi =
    (await recPage.locator('.create-screen').count()) === 0 &&
    (await recPage.locator('.location-scene-cell').count()) === 0 &&
    readErrText.includes('Не удалось открыть профиль') &&
    readErrText.includes('Браузер не дал прочитать') &&
    readErrText.includes('Повторить чтение') &&
    readErrText.includes('Перезагрузить');
  const keyDuringReadError = await recPage.evaluate(() =>
    window.__urbaOriginalGetItem.call(window.localStorage, 'urba-save-v3'),
  );
  await recPage.screenshot({ path: join(SHOTS, '31-save-read-error.png') });
  // Повтор чтения, пока доступ ещё закрыт: остаёмся на экране восстановления, ключ цел.
  await recPage.getByRole('button', { name: 'Повторить чтение' }).click();
  await recPage.waitForTimeout(450);
  const stillRecovery =
    (await recPage.locator('.save-recovery').count()) === 1 && (await recPage.locator('.create-screen').count()) === 0;
  const keyAfterFailedRetry = await recPage.evaluate(() =>
    window.__urbaOriginalGetItem.call(window.localStorage, 'urba-save-v3'),
  );
  // Доступ вернулся: «Повторить чтение» открывает исходного героя, ничего не перезаписав.
  await recPage.evaluate(() => {
    window.__urbaSetReadFailure(false);
    window.localStorage.setItem('__urbaBreakRead', '0');
  });
  await recPage.getByRole('button', { name: 'Повторить чтение' }).click();
  await recPage.waitForSelector('.location-scene-cell', { timeout: 10000 });
  const recoveredName = await recPage.locator('.hero-name').innerText();
  const recoveredFaction = (await recPage.locator('.hero-faction').innerText()).replace(/\s+/g, ' ');
  const keyAfterRecovery = await recPage.evaluate(() =>
    window.__urbaOriginalGetItem.call(window.localStorage, 'urba-save-v3'),
  );
  await recPage.screenshot({ path: join(SHOTS, '31-save-read-recovered.png') });
  await recPage.reload({ waitUntil: 'networkidle', timeout: 30000 });
  await recPage.waitForSelector('.location-scene-cell', { timeout: 10000 });
  const recoveredAfterReload = await recPage.locator('.hero-name').innerText();
  const keyAfterReload = await recPage.evaluate(() =>
    window.__urbaOriginalGetItem.call(window.localStorage, 'urba-save-v3'),
  );
  await recCtx.ctx.close();
  check(
    'C24',
    'Отказ getItem: экран восстановления вместо создания, «Повторить чтение» и «Перезагрузить», ключ не изменён; после восстановления доступа читается исходный герой и остаётся после F5',
    readErrUi &&
      keyDuringReadError === recoveryRaw &&
      stillRecovery &&
      keyAfterFailedRetry === recoveryRaw &&
      recoveredName === 'Лира' &&
      recoveredFaction.includes('Нейтрал') &&
      keyAfterRecovery === recoveryRaw &&
      recoveredAfterReload === 'Лира' &&
      keyAfterReload === recoveryRaw,
    `UI ${readErrUi}; ключ до/после ${keyDuringReadError === recoveryRaw}/${keyAfterFailedRetry === recoveryRaw}; герой «${recoveredName}», ${recoveredFaction}; после F5 «${recoveredAfterReload}»`,
  );

  // ---------- 25. Неполный/повреждённый v3: восстановление без затирания; settings — безопасно ----------
  const withoutSettings = recoveryHero('Без настроек');
  delete withoutSettings.settings;
  const withoutSettingsRaw = JSON.stringify(withoutSettings);
  const settingsCtx = await openWithSave(withoutSettingsRaw);
  const settingsPage = settingsCtx.p;
  await settingsPage.waitForSelector('.location-scene-cell', { timeout: 10000 });
  const settingsName = await settingsPage.locator('.hero-name').innerText();
  const settingsSoundAria = await settingsPage.locator('.top-bar-right button[aria-label*="звук"]').getAttribute('aria-label');
  const settingsRawBefore = await settingsPage.evaluate(() => window.localStorage.getItem('urba-save-v3'));
  await settingsPage.locator('.top-bar-right button[aria-label*="звук"]').click();
  await settingsPage.waitForTimeout(350);
  const settingsRawAfter = JSON.parse(await settingsPage.evaluate(() => window.localStorage.getItem('urba-save-v3')));
  const settingsCaseOk =
    settingsName === 'Без настроек' &&
    settingsSoundAria === 'Выключить звук' &&
    settingsRawBefore === withoutSettingsRaw &&
    settingsRawAfter?.settings?.sound === false &&
    settingsRawAfter?.character?.name === 'Без настроек';
  await settingsPage.screenshot({ path: join(SHOTS, '32-missing-settings-loaded.png') });
  await settingsCtx.ctx.close();

  const corruptCases = [];
  const runRecoveryCase = async (id, raw, expected) => {
    const { ctx, p } = await openWithSave(raw);
    await p.waitForSelector('.save-recovery', { timeout: 10000 });
    const text = (await p.locator('.save-recovery').innerText()).replace(/\s+/g, ' ');
    const createCount = await p.locator('.create-screen').count();
    const locationCount = await p.locator('.location-scene-cell').count();
    const stored = await p.evaluate(() => window.localStorage.getItem('urba-save-v3'));
    await p.screenshot({ path: join(SHOTS, `33-recovery-${id}.png`) });
    await ctx.close();
    corruptCases.push({
      id,
      ok:
        createCount === 0 &&
        locationCount === 0 &&
        text.includes('Не удалось открыть профиль') &&
        text.includes(expected) &&
        stored === raw,
    });
  };
  const noQuests = recoveryHero('Без заданий');
  delete noQuests.quests;
  await runRecoveryCase('quests', JSON.stringify(noQuests), 'Повреждён список заданий.');
  await runRecoveryCase(
    'location',
    JSON.stringify({ ...recoveryHero('Не та локация'), locationId: 'loc_nowhere' }),
    'Указана неизвестная локация.',
  );
  const brokenBattle = structuredClone(firstRaiderFight);
  delete brokenBattle.battle.player;
  await runRecoveryCase('battle', JSON.stringify(brokenBattle), 'Повреждено состояние сохранённого боя.');
  await runRecoveryCase(
    'dungeon',
    JSON.stringify({
      ...recoveryHero('Не то подземелье'),
      dungeon: { dungeonId: 'dungeon_bunker', seed: 1, floor: 0, roomIndex: 0 },
    }),
    'Повреждено состояние подземелья.',
  );
  await runRecoveryCase('json', '{не json', 'Запись не читается как JSON.');
  const futureRaw = JSON.stringify({ ...recoveryHero('Будущее'), version: 99 });
  await runRecoveryCase('version', futureRaw, 'другой версией игры');

  // Явный сброс с экрана восстановления: только после подтверждения; исходник до него на месте.
  const futureCtx = await openWithSave(futureRaw);
  const futurePage = futureCtx.p;
  await futurePage.waitForSelector('.save-recovery', { timeout: 10000 });
  await futurePage.getByRole('button', { name: 'Сбросить профиль…' }).click();
  await futurePage.waitForSelector('.save-recovery-confirm', { timeout: 3000 });
  const futureKeyBeforeConfirm = await futurePage.evaluate(() => window.localStorage.getItem('urba-save-v3'));
  await futurePage.screenshot({ path: join(SHOTS, '34-recovery-reset-confirm.png') });
  await futurePage.getByRole('button', { name: 'Да, сбросить профиль' }).click();
  await futurePage.waitForSelector('.create-screen', { timeout: 5000 });
  const futureKeyAfterReset = await futurePage.evaluate(() => window.localStorage.getItem('urba-save-v3'));
  const futureResetOk =
    (await futurePage.locator('.create-screen').count()) === 1 &&
    (await futurePage.locator('.save-recovery').count()) === 0 &&
    futureKeyBeforeConfirm === futureRaw &&
    futureKeyAfterReset === null;
  await futureCtx.ctx.close();
  check(
    'C25',
    'Неполный v3: без settings герой загружается со sound=true; нет quests, невалидный locationId, неполный battle/dungeon, битый JSON и неизвестная версия — восстановление без затирания; сброс только по подтверждению',
    settingsCaseOk && corruptCases.every((c) => c.ok) && futureResetOk,
    `settings: ${settingsCaseOk}; случаи: ${corruptCases.map((c) => `${c.id}:${c.ok}`).join(', ')}; сброс: ${futureResetOk}`,
  );

  // ---------- 26. Сброс при отказе removeItem: ошибка, герой остаётся; успешный сброс → создание ----------
  const resetRaw = JSON.stringify(recoveryHero('Сбрасываемый'));
  const resetCtx = await openWithSave(resetRaw);
  const resetPage = resetCtx.p;
  await resetPage.waitForSelector('.location-scene-cell', { timeout: 10000 });
  await resetPage.locator('.top-bar-right').getByRole('button', { name: 'Сброс', exact: true }).click();
  await resetPage.waitForSelector('.modal-card', { timeout: 3000 });
  await resetPage.evaluate(() => {
    const proto = Storage.prototype;
    if (!window.__urbaOriginalRemoveItem) window.__urbaOriginalRemoveItem = proto.removeItem;
    proto.removeItem = function (key) {
      if (key === 'urba-save-v3') throw new Error('SecurityError');
      return window.__urbaOriginalRemoveItem.call(this, key);
    };
  });
  await resetPage.getByRole('button', { name: 'Да, сбросить', exact: true }).click();
  await resetPage.waitForTimeout(500);
  const resetFailText = (await resetPage.locator('.banner-error').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
  const resetFailLocation =
    (await resetPage.locator('.location-scene-cell').count()) === 1 &&
    (await resetPage.locator('.create-screen').count()) === 0;
  const resetFailName = await resetPage.locator('.hero-name').innerText();
  const resetFailStorage = await resetPage.evaluate(() => window.localStorage.getItem('urba-save-v3'));
  await resetPage.screenshot({ path: join(SHOTS, '35-reset-failed.png') });
  await resetPage.evaluate(() => {
    if (window.__urbaOriginalRemoveItem) {
      Storage.prototype.removeItem = window.__urbaOriginalRemoveItem;
      delete window.__urbaOriginalRemoveItem;
    }
  });
  await resetPage.locator('.top-bar-right').getByRole('button', { name: 'Сброс', exact: true }).click();
  await resetPage.waitForSelector('.modal-card', { timeout: 3000 });
  await resetPage.getByRole('button', { name: 'Да, сбросить', exact: true }).click();
  await resetPage.waitForSelector('.create-screen', { timeout: 5000 });
  const resetSuccessKey = await resetPage.evaluate(() => window.localStorage.getItem('urba-save-v3'));
  const resetSuccessOk =
    (await resetPage.locator('.create-screen').count()) === 1 && resetSuccessKey === null;
  await resetCtx.ctx.close();
  check(
    'C26',
    'Сброс: при отказе removeItem показана ошибка, герой и ключ на месте; после успешного удаления открывается создание',
    resetFailLocation &&
      resetFailText.includes('Не удалось сбросить') &&
      resetFailName === 'Сбрасываемый' &&
      resetFailStorage === resetRaw &&
      resetSuccessOk,
    `ошибка «${resetFailText.slice(0, 60)}»; герой «${resetFailName}»; ключ ${resetFailStorage === resetRaw ? 'на месте' : 'изменён'}; успех ${resetSuccessOk}`,
  );

  // ---------- 27. Лор на 390×844: возврат по Escape и кнопке оставляет фокус на видимой кнопке ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo(0, 0));
  const loreFocusInfo = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      const target = document.querySelector('.hero-lore-btn');
      const r = target?.getBoundingClientRect();
      return {
        isTarget: el === target,
        top: r?.top ?? null,
        bottom: r?.bottom ?? null,
        vh: window.innerHeight,
        vw: window.innerWidth,
        scrollY: Math.round(window.scrollY),
      };
    });
  const loreFocusOk = (info) =>
    info.isTarget && info.top !== null && info.top >= 0 && info.bottom <= info.vh + 1 && info.bottom > 0;
  await page.locator('.hero-lore-btn').click();
  await page.waitForSelector('.lore-screen', { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  await page.waitForTimeout(300);
  const loreEscapeInfo = await loreFocusInfo();
  await shot('36-lore-focus-mobile');
  await page.locator('.hero-lore-btn').click();
  await page.waitForSelector('.lore-screen', { timeout: 5000 });
  await page.locator('.lore-back').click();
  await page.waitForSelector('.location-scene-cell', { timeout: 5000 });
  await page.waitForTimeout(300);
  const loreBackInfo = await loreFocusInfo();
  const loreMobileFocusOk = loreFocusOk(loreEscapeInfo) && loreFocusOk(loreBackInfo);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(250);
  await page.evaluate(() => window.scrollTo(0, 0));
  check(
    'C27',
    'Лор на 390×844: возврат по Escape и кнопке «Назад» фокусирует кнопку «Лор» в области просмотра (не за экраном)',
    loreMobileFocusOk,
    `Escape: target ${loreEscapeInfo.isTarget}, y ${Math.round(loreEscapeInfo.top ?? -1)}–${Math.round(loreEscapeInfo.bottom ?? -1)} при ${loreEscapeInfo.vh}, scroll ${loreEscapeInfo.scrollY}; кнопка: target ${loreBackInfo.isTarget}, y ${Math.round(loreBackInfo.top ?? -1)}–${Math.round(loreBackInfo.bottom ?? -1)}`,
  );

  // ---------- 28. Подтверждение присяги на 320×568: вся группа кнопок прокручена в видимую область ----------
  await page.setViewportSize({ width: 320, height: 568 });
  await page.waitForTimeout(250);
  let narrowBase = await readSave();
  await setSaveAndReload({
    ...narrowBase,
    locationId: 'loc_shelter12',
    travel: null,
    battle: null,
    battleSource: 'location',
    dungeon: null,
    gold: 1000,
    character: { ...narrowBase.character, level: 11, exp: 0, hp: 196, spirit: 30, faction: null, hasSworn: false },
  });
  await openNpc('npc_rep_ustav');
  await page.getByRole('button', { name: /Присягнуть фракции «Устав»/ }).click();
  await page.waitForSelector('.oath-confirm', { timeout: 3000 });
  await page.waitForTimeout(400);
  const confirm320 = await page.evaluate(() => {
    const group = document.querySelector('.oath-confirm');
    const g = group?.getBoundingClientRect();
    const buttons = Array.from(document.querySelectorAll('.oath-confirm .oath-actions button')).map((el) => {
      const r = el.getBoundingClientRect();
      return { text: (el.textContent ?? '').trim(), top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    });
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      group: g ? { top: g.top, bottom: g.bottom, left: g.left, right: g.right } : null,
      buttons,
      focused: (document.activeElement?.textContent ?? '').trim(),
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  const inViewport = (r, vw, vh) =>
    r.top >= -0.5 && r.bottom <= vh + 0.5 && r.left >= -0.5 && r.right <= vw + 0.5;
  const confirm320Ok =
    Boolean(confirm320.group) &&
    confirm320.buttons.length === 2 &&
    inViewport(confirm320.group, confirm320.vw, confirm320.vh) &&
    confirm320.buttons.every((b) => inViewport(b, confirm320.vw, confirm320.vh)) &&
    confirm320.focused.includes('Подтвердить присягу') &&
    confirm320.overflowX <= 1;
  await shot('37-oath-confirm-320x568');
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  await page.waitForTimeout(200);
  const confirm320CancelOk = (await page.locator('.oath-confirm').count()) === 0;
  await backToLocation();
  check(
    'C28',
    'Присяга на 320×568: подтверждение прокручивает в видимую область всю группу кнопок («Подтвердить» и «Отмена»), фокус на подтверждении, «Отмена» доступна',
    confirm320Ok && confirm320CancelOk,
    `группа y ${Math.round(confirm320.group?.top ?? -1)}–${Math.round(confirm320.group?.bottom ?? -1)} при ${confirm320.vh}; кнопки: ${confirm320.buttons.map((b) => `${b.text} ${Math.round(b.top)}–${Math.round(b.bottom)}`).join(', ')}; фокус «${confirm320.focused.slice(0, 30)}»; переполнение ${confirm320.overflowX}px`,
  );

  // ---------- 29. Мобильная присяга 390×844: баннер не перекрывает кнопки, вход/выход/повторный вход ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  let mobileBase = await readSave();
  await setSaveAndReload({
    ...mobileBase,
    locationId: 'loc_shelter12',
    travel: null,
    battle: null,
    battleSource: 'location',
    dungeon: null,
    gold: 1000,
    character: { ...mobileBase.character, level: 11, exp: 0, hp: 196, spirit: 30, faction: null, hasSworn: false },
  });
  await openNpc('npc_rep_ustav');
  await page.getByRole('button', { name: /Присягнуть фракции «Устав»/ }).click();
  await page.waitForSelector('.oath-confirm', { timeout: 3000 });
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: 'Подтвердить присягу' }).click();
  await page.waitForTimeout(500);
  const mobileEntryPanel = await oathPanelNow();
  const mobileEntryFlash = await flashTextNow();
  const mobileExitBtn = page.getByRole('button', { name: /Выйти из фракции «Устав»/ });
  const mobileExitEnabled = await mobileExitBtn.isEnabled();
  // Без force: клик должен пройти, даже пока виден баннер «Присяга принесена».
  await mobileExitBtn.click({ timeout: 5000 });
  await page.waitForSelector('.oath-confirm', { timeout: 3000 });
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: 'Подтвердить выход' }).click();
  await page.waitForTimeout(500);
  const mobileAfterExit = await readSave();
  const mobileExitPanel = await oathPanelNow();
  const mobileReentryBtn = page.getByRole('button', { name: /Присягнуть фракции «Устав»/ });
  await mobileReentryBtn.click({ timeout: 5000 });
  await page.waitForSelector('.oath-confirm', { timeout: 3000 });
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: 'Подтвердить присягу' }).click();
  await page.waitForTimeout(500);
  const mobileAfterReentry = await readSave();
  const mobileOathOk =
    mobileEntryPanel.includes('Выход из фракции «Устав»') &&
    mobileEntryFlash.includes('Присяга принесена') &&
    mobileExitEnabled &&
    coreEq(mobileAfterExit, neutralSwornCore) &&
    mobileExitPanel.includes('Присяга фракции «Устав»') &&
    mobileAfterReentry?.character?.faction === 'ustav' &&
    mobileAfterReentry?.character?.hasSworn === true &&
    mobileAfterReentry?.gold === 0;
  await shot('38-oath-mobile-390x844');
  await backToLocation();
  await page.setViewportSize({ width: 1440, height: 900 });
  check(
    'C29',
    'Присяга на 390×844: подтверждение, вход, выход и повторный вход проходят при видимом баннере без force-click; крышки и членство верны',
    mobileOathOk,
    `вход: ${mobileEntryPanel.includes('Выход из фракции «Устав»')} (баннер «${mobileEntryFlash.slice(0, 40)}»); выход: ${coreEq(mobileAfterExit, neutralSwornCore)}; повторный вход: ${mobileAfterReentry?.character?.faction}/${mobileAfterReentry?.gold}`,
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
if (failed > 0 || consoleErrors.length > 0 || checks.length < 29) exitCode = 1;
log(`EXIT: ${exitCode}`);

writeFileSync(join(SHOTS, 'run-log.txt'), lines.join('\n'), 'utf8');
process.exit(exitCode);
