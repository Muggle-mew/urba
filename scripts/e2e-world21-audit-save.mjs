// E2E #21 · регрессии аудита: сохранения v4, ошибка чтения, неполный профиль, сброс и присяга.
// Синтетические профили; реальный профиль не используется.
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.E2E_BASE || 'http://localhost:4173/';
const EXE = process.env.E2E_CHROMIUM_PATH || undefined;
const root = fileURLToPath(new URL('../.tmp/e2e-world21-audit-save/', import.meta.url));
mkdirSync(root, { recursive: true });
const SHOTS = mkdtempSync(join(root, 'run-'));
console.log('E2E #21 audit save:', SHOTS);

const checks = [];
const errors = [];
const check = (id, name, ok, detail = '') => {
  checks.push({ id, name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id} | ${name}${detail ? ' — ' + detail : ''}`);
};

let browser;
try {
  browser = await chromium.launch({ executablePath: EXE, headless: true });
  const contextOptions = { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' };
  const hook = (page) => {
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  };
  const readSave = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
  const rawSave = (page) => page.evaluate(() => localStorage.getItem('urba-save-v4'));

  // Базовый синтетический профиль создаём через обычный UI один раз.
  const baseCtx = await browser.newContext(contextOptions);
  const basePage = await baseCtx.newPage();
  hook(basePage);
  await basePage.goto(BASE, { waitUntil: 'domcontentloaded' });
  await basePage.waitForSelector('#hero-name', { timeout: 10000 });
  await basePage.fill('#hero-name', 'Маяк');
  await basePage.getByRole('button', { name: 'Начать игру' }).click();
  await basePage.waitForSelector('.world-location-shell', { timeout: 10000 });
  const BASE_RAW = await rawSave(basePage);
  const baseObj = JSON.parse(BASE_RAW);
  await baseCtx.close();

  const withSave = (mutate) => {
    const copy = JSON.parse(JSON.stringify(baseObj));
    mutate(copy);
    return JSON.stringify(copy);
  };
  const seeded = async (raw, initScript) => {
    const ctx = await browser.newContext(contextOptions);
    const page = await ctx.newPage();
    hook(page);
    await page.addInitScript(({ text }) => {
      // initScript выполняется и при F5; не подменяем сохранение, уже созданное игрой.
      if (localStorage.getItem('urba-save-v4') === null) localStorage.setItem('urba-save-v4', text);
    }, { text: raw });
    if (initScript) await page.addInitScript(initScript);
    return { ctx, page };
  };
  const bootScreen = async (page) => {
    await page.waitForSelector('.migration-screen, .world-location-shell, .create-screen', { timeout: 10000 });
    return (await page.locator('.migration-screen').count()) === 1;
  };

  // ---------- S1. Неполный v4: settings отсутствует — безопасные настройки, герой загружается ----------
  {
    const raw = withSave((s) => { delete s.settings; });
    const { ctx, page } = await seeded(raw);
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const name = await page.locator('.hero-name').innerText();
    const after = await rawSave(page);
    const soundOn = (await page.locator('button[aria-label="Выключить звук"]').count()) === 1;
    check('S1', 'v4 без settings: герой загружается, звук по умолчанию включён, исходник не переписан', name.includes('Маяк') && after === raw && soundOn, `герой «${name}», звук включён: ${soundOn}`);
    await page.screenshot({ path: join(SHOTS, 's1-missing-settings.png') });
    await ctx.close();
  }

  // ---------- S2. Неполный/повреждённый v4: экран восстановления, без создания поверх ----------
  {
    const variants = [
      ['без quests', withSave((s) => { delete s.quests; })],
      ['битый JSON', '{битый'],
      ['неизвестная версия', withSave((s) => { s.version = 99; })],
      ['неполный бой', withSave((s) => { s.battle = { status: 'ongoing' }; })],
      ['неверная локация', withSave((s) => { s.locationId = 'loc_unknown'; })],
    ];
    let ok = true;
    let detail = '';
    for (const [label, raw] of variants) {
      const { ctx, page } = await seeded(raw);
      await page.goto(BASE, { waitUntil: 'domcontentloaded' });
      const isBoot = await bootScreen(page);
      const unchanged = (await rawSave(page)) === raw;
      const noCreate = (await page.locator('.create-screen').count()) === 0;
      const hasRecovery = (await page.locator('.migration-title').innerText().catch(() => '')).includes('восстановление');
      if (!(isBoot && unchanged && noCreate && hasRecovery)) {
        ok = false;
        detail += `${label}: boot=${isBoot}, key=${unchanged}, noCreate=${noCreate}; `;
      }
      await ctx.close();
    }
    check('S2', 'v4 без quests / битый JSON / версия 99 / неполный бой / неверная локация: экран восстановления, ключ не изменён, создания нет', ok, detail || '5 вариантов');
  }

  // ---------- S3. Ошибка чтения v4: не empty; повтор чтения возвращает исходного героя ----------
  {
    const raw = withSave((s) => { s.gold = 777; s.character.name = 'Маяк'; });
    const ctx = await browser.newContext(contextOptions);
    const page = await ctx.newPage();
    hook(page);
    await page.addInitScript(({ text }) => {
      if (localStorage.getItem('urba-save-v4') === null) localStorage.setItem('urba-save-v4', text);
      const original = Storage.prototype.getItem;
      window.__urbaOriginalGetItem = original;
      Storage.prototype.getItem = function (key) {
        if (key === 'urba-save-v4' && window.__failV4Read) throw new Error('SecurityError');
        return original.call(this, key);
      };
      window.__failV4Read = true;
    }, { text: raw });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.migration-screen', { timeout: 10000 });
    const bootText = (await page.locator('.migration-screen').innerText()).replace(/\s+/g, ' ');
    const noCreate = (await page.locator('.create-screen').count()) === 0;
    const hasRetry = (await page.getByRole('button', { name: 'Повторить чтение' }).count()) === 1;
    await page.screenshot({ path: join(SHOTS, 's3-read-error.png') });
    // Восстанавливаем доступ и повторяем чтение в том же документе.
    await page.evaluate(() => { window.__failV4Read = false; });
    await page.getByRole('button', { name: 'Повторить чтение' }).click();
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const restored = await page.locator('.hero-name').innerText();
    const saveAfter = await readSave(page);
    const keyAfter = await rawSave(page);
    check(
      'S3',
      'ошибка getItem для v4: экран восстановления с «Повторить чтение»; доступ вернулся — исходный «Маяк» (777 крышек) загружен, ключ не изменён',
      bootText.includes('Не удалось прочитать') && hasRetry && noCreate && restored.includes('Маяк') && saveAfter?.gold === 777 && keyAfter === raw,
      `герой «${restored}», золото ${saveAfter?.gold}`,
    );
    await ctx.close();
  }

  // ---------- S4. Сброс: отказ removeItem не открывает создание; успешный сброс удаляет ключ ----------
  {
    const raw = withSave((s) => { s.gold = 321; });
    const { ctx, page } = await seeded(raw);
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    await page.evaluate(() => {
      const original = Storage.prototype.removeItem;
      window.__origRemoveItem = original;
      Storage.prototype.removeItem = function (key) {
        if (key === 'urba-save-v4') throw new Error('SecurityError');
        return original.call(this, key);
      };
    });
    await page.getByRole('button', { name: 'Сброс', exact: true }).click();
    await page.waitForSelector('.modal-card');
    await page.getByRole('button', { name: 'Да, сбросить #21' }).click();
    await page.waitForTimeout(400);
    const stillLocation = (await page.locator('.world-location-shell').count()) === 1;
    const noCreate = (await page.locator('.create-screen').count()) === 0;
    const keyKept = (await rawSave(page)) === raw;
    const errText = (await page.locator('.banner.banner-error').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const errorShown = errText.includes('Не удалось сбросить');
    await page.screenshot({ path: join(SHOTS, 's4-reset-failed.png') });
    // Возвращаем removeItem и повторяем сброс — теперь он должен сработать.
    await page.evaluate(() => { Storage.prototype.removeItem = window.__origRemoveItem; });
    await page.getByRole('button', { name: 'Сброс', exact: true }).click();
    await page.waitForSelector('.modal-card');
    await page.getByRole('button', { name: 'Да, сбросить #21' }).click();
    await page.waitForSelector('.create-screen', { timeout: 10000 });
    const keyGone = (await rawSave(page)) === null;
    check(
      'S4',
      'отказ removeItem: ошибка и профиль остаются; успешный сброс: создание и ключ v4 удалён',
      stillLocation && noCreate && keyKept && errorShown && keyGone,
      `ошибка: «${errText.slice(0, 80)}»; ключ после успеха: ${keyGone ? 'удалён' : 'остался'}`,
    );
    await ctx.close();
  }

  // ---------- S5. Присяга: отказ setItem откатывает UI и состояние; звук/F5 не сохраняют присягу ----------
  {
    const raw = withSave((s) => {
      s.character.level = 11;
      s.character.exp = 0;
      s.character.faction = null;
      s.character.hasSworn = false;
      s.locationId = 'loc_shelter12';
      s.travel = null;
      s.battle = null;
      s.dungeon = null;
      s.battleSource = 'location';
      s.gold = 1000;
      // Полный герой 11-го уровня (196/196, 30/30): фоновый тикер не лечит и не
      // перезаписывает сохранение, пока тест намеренно отключает setItem.
      s.character.hp = 196;
      s.character.spirit = 30;
      s.character.hpUpdatedAt = Date.now();
    });
    const { ctx, page } = await seeded(raw);
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const openRep = async () => {
      await page.locator('[data-npc-id="npc_rep_ustav"] [data-npc-role="representative"]').click();
      await page.waitForSelector('.npc-shell', { timeout: 5000 });
      await page.waitForSelector('.oath-panel', { timeout: 5000 });
    };
    const back = async () => {
      await page.getByRole('button', { name: '← В локацию' }).click();
      await page.waitForSelector('.world-location-shell', { timeout: 5000 });
    };
    const armSetFail = () => page.evaluate(() => {
      const original = Storage.prototype.setItem;
      window.__origSetItem = original;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'urba-save-v4') throw new Error('QuotaExceededError');
        return original.call(this, key, value);
      };
    });
    const disarmSetFail = () => page.evaluate(() => {
      if (window.__origSetItem) {
        Storage.prototype.setItem = window.__origSetItem;
        delete window.__origSetItem;
      }
    });
    const toggleSound = async () => {
      const off = page.locator('button[aria-label="Выключить звук"]');
      const on = page.locator('button[aria-label="Включить звук"]');
      if (await off.count()) await off.first().click();
      else await on.first().click();
      await page.waitForTimeout(350);
    };
    const clickConfirmOath = async (action) => {
      await page.getByRole('button', { name: action === 'enter' ? /Присягнуть фракции «Устав»/ : /Выйти из фракции «Устав»/ }).click();
      await page.waitForSelector('.oath-confirm', { timeout: 3000 });
      await page.getByRole('button', { name: action === 'enter' ? 'Подтвердить присягу' : 'Подтвердить выход' }).click();
      await page.waitForTimeout(500);
    };

    // 1) Первая бесплатная присяга: отказ записи.
    await openRep();
    const before = await readSave(page);
    await armSetFail();
    await clickConfirmOath('enter');
    const currentText = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
    const flash = (await page.locator('.npc-shell .banner').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    const afterFail = await readSave(page);
    const failedUiOk = currentText.includes('Присяга фракции «Устав»') && !currentText.includes('Выйти из фракции «Устав»') && !flash.includes('Присяга принесена');
    const failedStateOk =
      afterFail?.character?.faction === null &&
      afterFail?.character?.hasSworn === false &&
      afterFail?.gold === 1000 &&
      afterFail?.character?.hp === before.character.hp &&
      afterFail?.character?.spirit === before.character.spirit;
    await page.screenshot({ path: join(SHOTS, 's5-oath-failed.png') });
    check('S5a', 'отказ setItem при первой присяге: UI остаётся нейтралом, ошибка показана, storage/HP/заряд прежние', failedUiOk && failedStateOk, `флеш: «${flash.slice(0, 70)}»; storage: ${afterFail?.character?.faction}/${afterFail?.character?.hasSworn}/${afterFail?.gold}`);

    // 2) Возвращаем запись, переключаем звук и F5: присяга не должна «всплыть».
    await disarmSetFail();
    await back();
    await toggleSound();
    const afterSound = await readSave(page);
    const soundOk = afterSound?.settings?.sound === false && afterSound?.character?.faction === null && afterSound?.character?.hasSworn === false && afterSound?.gold === 1000;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const afterReload = await readSave(page);
    const heroText = (await page.locator('.hero-panel').innerText()).replace(/\s+/g, ' ');
    const reloadOk = afterReload?.character?.faction === null && afterReload?.gold === 1000 && heroText.includes('Нейтрал');
    await openRep();
    const afterReloadOath = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
    const offerStillEntry = afterReloadOath.includes('Присяга фракции «Устав»') && !afterReloadOath.includes('Выйти из фракции «Устав»');
    check('S5b', 'после отказа: звук переключён и сохранён, присяга не записалась; F5 — нейтрал и предложение входа', soundOk && reloadOk && offerStillEntry, `звук: ${afterSound?.settings?.sound}; фракция после F5: ${afterReload?.character?.faction}`);

    // 3) Успешный вход, затем отказ записи при платном выходе.
    await clickConfirmOath('enter');
    const entered = await readSave(page);
    const enterOk = entered?.character?.faction === 'ustav' && entered?.character?.hasSworn === true && entered?.gold === 1000;
    await armSetFail();
    await clickConfirmOath('exit');
    const afterExitFail = await readSave(page);
    const exitText = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
    const exitFailOk =
      afterExitFail?.character?.faction === 'ustav' &&
      afterExitFail?.gold === 1000 &&
      exitText.includes('Выйти из фракции «Устав»') &&
      !exitText.includes('Присяга фракции «Устав»');
    await disarmSetFail();
    await back();
    await toggleSound();
    const afterExitFailSound = await readSave(page);
    const stillMember = afterExitFailSound?.character?.faction === 'ustav' && afterExitFailSound?.gold === 1000;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const afterExitFailReload = await readSave(page);
    const stillMemberReload = afterExitFailReload?.character?.faction === 'ustav' && afterExitFailReload?.gold === 1000;
    check('S5c', 'успешный вход; отказ setItem при выходе: фракция и 1000 крышек сохранены, звук и F5 не меняют членство', enterOk && exitFailOk && stillMember && stillMemberReload, `вход: ${enterOk}; после отказа выход: ${afterExitFail?.character?.faction}/${afterExitFail?.gold}; после звука: ${afterExitFailSound?.character?.faction}/${afterExitFailSound?.gold}; после F5: ${afterExitFailReload?.character?.faction}/${afterExitFailReload?.gold}; exitFailOk: ${exitFailOk}`);

    // 4) Успешный платный выход, затем отказ записи при повторном входе.
    await openRep();
    await clickConfirmOath('exit');
    const exited = await readSave(page);
    const exitOk = exited?.character?.faction === null && exited?.character?.hasSworn === true && exited?.gold === 500;
    await armSetFail();
    await clickConfirmOath('enter');
    const afterReentryFail = await readSave(page);
    const reentryText = (await page.locator('.oath-panel').innerText()).replace(/\s+/g, ' ');
    const reentryFailOk =
      afterReentryFail?.character?.faction === null &&
      afterReentryFail?.character?.hasSworn === true &&
      afterReentryFail?.gold === 500 &&
      reentryText.includes('Присяга фракции «Устав»') &&
      reentryText.includes('500 крышек') &&
      !reentryText.includes('Выйти из фракции «Устав»');
    await disarmSetFail();
    await back();
    await toggleSound();
    const afterReentryFailSound = await readSave(page);
    const reentryStillNeutral = afterReentryFailSound?.character?.faction === null && afterReentryFailSound?.gold === 500;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const afterReentryFailReload = await readSave(page);
    const reentryReloadOk = afterReentryFailReload?.character?.faction === null && afterReentryFailReload?.character?.hasSworn === true && afterReentryFailReload?.gold === 500;
    // 5) Повторный вход после восстановления записи: списывается 500 ровно один раз.
    await openRep();
    await clickConfirmOath('enter');
    const reentered = await readSave(page);
    const reentrySuccess = reentered?.character?.faction === 'ustav' && reentered?.gold === 0;
    check(
      'S5d',
      'платный выход (500) и повторный вход: отказ на входе не списывает 500; после восстановления записи вход стоит 500 и сохраняется',
      exitOk && reentryFailOk && reentryStillNeutral && reentryReloadOk && reentrySuccess,
      `выход: ${exited?.character?.faction}/${exited?.gold}; отказ входа: ${afterReentryFail?.gold}; повторный вход: ${reentered?.character?.faction}/${reentered?.gold}`,
    );
    await page.screenshot({ path: join(SHOTS, 's5-oath-final.png') });
    await ctx.close();
  }

  // ---------- S6. Мобильный сброс и прокрутка: ошибка не открывает создание на 390×844 ----------
  {
    const raw = withSave((s) => { s.gold = 321; });
    const { ctx, page } = await seeded(raw);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    // Возврат из диалога NPC должен восстанавливать позицию прокрутки локации.
    const scrollBefore = await page.evaluate(() => {
      window.scrollTo(0, 450);
      return Math.round(window.scrollY);
    });
    await page.evaluate(() => {
      document.querySelector('[data-npc-id="npc_overseer"] [data-npc-role="quest"]')?.click();
    });
    await page.waitForSelector('.npc-shell', { timeout: 5000 });
    await page.waitForTimeout(350);
    const scrollNpc = await page.evaluate(() => Math.round(window.scrollY));
    await page.getByRole('button', { name: '← В локацию' }).click();
    await page.waitForSelector('.world-location-shell', { timeout: 5000 });
    await page.waitForTimeout(350);
    const scrollAfter = await page.evaluate(() => Math.round(window.scrollY));
    check(
      'S6',
      'мобильный профиль v4: нет горизонтального переполнения; возврат из NPC восстанавливает позицию локации',
      overflow <= 1 && scrollBefore > 0 && scrollNpc < scrollBefore && Math.abs(scrollAfter - scrollBefore) <= 2,
      `${overflow}px; локация ${scrollBefore} → NPC ${scrollNpc} → локация ${scrollAfter}`,
    );
    await ctx.close();
  }

  check('S7', 'консоль браузера без ошибок', errors.length === 0, errors.length ? errors.join(' | ').slice(0, 300) : 'нет');
  const failed = checks.filter((c) => !c.ok);
  console.log(`CHECKS: ${checks.length - failed.length}/${checks.length}`);
  if (failed.length) process.exitCode = 1;
} catch (e) {
  console.error('E2E #21 audit save упал:', e);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
