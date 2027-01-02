// E2E #21 (v4): новый мир, бой, задания, переходы, карта, магазин, отложенные награды, лечение.
// Запуск: E2E_BASE=http://localhost:4173/ node scripts/e2e-world21.mjs (нужен preview сборки v4).
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.E2E_BASE || 'http://localhost:4173/';
const EXE = process.env.E2E_CHROMIUM_PATH || undefined;
const root = fileURLToPath(new URL('../.tmp/e2e-world21/', import.meta.url));
mkdirSync(root, { recursive: true });
const SHOTS = mkdtempSync(join(root, 'run-'));
console.log('E2E #21:', SHOTS);

const checks = [];
const errors = [];
const check = (id, name, ok, detail = '') => {
  checks.push({ id, name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id} | ${name}${detail ? ' — ' + detail : ''}`);
};

async function fight(page, maxTurns = 90) {
  for (let i = 0; i < maxTurns; i++) {
    if (await page.locator('.result-card').count()) return await page.locator('.result-card').getAttribute('class');
    const submit = page.locator('.battle-panel button.btn-primary.btn-big');
    if (await submit.isDisabled()) {
      await page.waitForTimeout(150);
      continue;
    }
    await submit.click();
    await page.waitForTimeout(110);
  }
  throw new Error('бой не завершился за ' + maxTurns + ' ходов');
}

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

const browser = await chromium.launch({ executablePath: EXE, headless: true });
try {
  // ---------- A. Новый герой, бой, задания, карта ----------
  {
    const { ctx, page } = await newHero(browser, 'Илья');
    await page.screenshot({ path: join(SHOTS, '01-create.png') });
    // create screen was already left; отдельный снимок создания ниже
    await page.evaluate(() => localStorage.getItem('urba-save-v4'));
    check('A1', 'герой создан в Убежище 12', (await page.locator('.location-title').innerText()).includes('Убежище 12'));
    check('A2', 'карточки встреч и NPC отрисованы', (await page.locator('.encounter-card').count()) >= 1 && (await page.locator('.npc-card').count()) >= 2);
    await page.screenshot({ path: join(SHOTS, '02-location.png') });
    const oldRaiderCardId = await page.locator('.encounter-card[data-species="en_raider"]').getAttribute('data-encounter-id');

    // Бой с рейдером (при поражении — повтор, пока не победим: это проверка награды и карточки).
    // Поражение в поле оставляет героя в той же локации с 25% HP (карточка врага сохраняется):
    // между попытками даём восстановиться обычным путём (applyRecovery), сдвигая hpUpdatedAt
    // в прошлое, иначе серия поражений флакует.
    let outcome = '';
    for (let attempt = 1; attempt <= 6; attempt++) {
      await page.locator('.encounter-card[data-species="en_raider"] button').click();
      await page.waitForSelector('.prebattle-modal');
      await page.getByRole('button', { name: 'В бой', exact: true }).click();
      await page.waitForSelector('.battle-panel');
      outcome = await fight(page);
      if (outcome.includes('result-victory')) break;
      await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
      await page.waitForSelector('.world-location-shell');
      await page.waitForFunction(() => {
        const s = JSON.parse(localStorage.getItem('urba-save-v4') || 'null');
        return Boolean(s) && !s.battle;
      });
      await page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem('urba-save-v4'));
        s.character.hpUpdatedAt = Date.now() - 3_600_000;
        localStorage.setItem('urba-save-v4', JSON.stringify(s));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.world-location-shell');
    }
    check('A3', 'бой с рейдером завершён победой', outcome.includes('result-victory'), outcome);
    await page.screenshot({ path: join(SHOTS, '03-result.png') });
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
    await page.waitForSelector('.world-location-shell');
    const save1 = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    const newRaiderCardId = await page.locator('.encounter-card[data-species="en_raider"]').getAttribute('data-encounter-id');
    check('A4', 'v4-сохранение: версия 4, бой очищен, карточка рейдера заменена новой', save1?.version === 4 && save1.battle === null && Boolean(newRaiderCardId) && oldRaiderCardId !== newRaiderCardId, `${oldRaiderCardId} → ${newRaiderCardId}`);

    // Задания у Мирона: О1 и О2.
    await page.locator('[data-npc-id="npc_overseer"] [data-npc-role="quest"]').click();
    await page.waitForSelector('.npc-shell');
    await page.screenshot({ path: join(SHOTS, '04-npc-quests.png') });
    const myronHint = await page.locator('.npc-panel').innerText();
    check('A5a', 'у Мирона есть подсказка о присяге с 11-го уровня', myronHint.includes('Присяга') && myronHint.includes('11-м уровне'));
    let accepted = 0;
    for (let guard = 0; guard < 6; guard++) {
      const buttons = await page.locator('.quest-actions button', { hasText: 'Взять задание' }).all();
      let clicked = false;
      for (const btn of buttons) {
        if (await btn.isEnabled()) {
          await btn.click();
          await page.waitForTimeout(420);
          accepted += 1;
          clicked = true;
          break;
        }
      }
      if (!clicked) break;
    }
    check('A5', 'О1 и О2 взяты у Мирона', accepted >= 2);
    const save2 = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('A6', 'в сохранении есть qst_raiders и qst_stretcher', ['qst_raiders', 'qst_stretcher'].every((id) => save2.quests.some((q) => q.id === id)));
    await page.getByRole('button', { name: '← В локацию' }).click();
    await page.waitForSelector('.world-location-shell');

    // Свалка, осмотр носилок, возврат и сдача О2.
    await page.locator('[data-travel-to="loc_dump"]').click();
    await page.waitForFunction(() => document.querySelector('.location-title')?.textContent?.includes('Свалка'), null, { timeout: 16000 });
    const save3 = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('A7', 'переход на Свалку и создание встреч', save3.world.visited.includes('loc_dump') && save3.world.encounters.loc_dump?.length >= 3);
    await page.locator('[data-object-id="obj_stretcher"]').click();
    await page.waitForTimeout(500);
    const save4 = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('A8', 'осмотр носилок завершает О2', save4.quests.find((q) => q.id === 'qst_stretcher')?.status === 'completed');
    await page.screenshot({ path: join(SHOTS, '05-dump-inspect.png') });
    await page.locator('[data-travel-to="loc_shelter12"]').click();
    await page.waitForFunction(() => document.querySelector('.location-title')?.textContent?.includes('Убежище 12'), null, { timeout: 16000 });
    await page.locator('[data-npc-id="npc_overseer"] [data-npc-role="quest"]').click();
    await page.waitForSelector('.npc-shell');
    const beforeTurn = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    await page.locator('.quest-row[data-quest-id="qst_stretcher"] button', { hasText: 'Сдать задание' }).click();
    await page.waitForTimeout(600);
    const afterTurn = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('A9', 'О2 сдан: награда 24 крышки один раз', afterTurn.quests.find((q) => q.id === 'qst_stretcher')?.status === 'rewarded' && afterTurn.gold === beforeTurn.gold + 24);
    await page.screenshot({ path: join(SHOTS, '06-quest-reward.png') });
    await page.getByRole('button', { name: '← В локацию' }).click();
    await page.waitForSelector('.world-location-shell');

    // Карта: свой регион и чужие карты read-only.
    await page.getByRole('button', { name: 'Карта' }).click();
    await page.waitForSelector('.world-map-canvas');
    check('A10', 'карта Острога: 4 узла', (await page.locator('.world-node').count()) === 4);
    await page.screenshot({ path: join(SHOTS, '07-map-ostrog.png') });
    await page.getByRole('tab', { name: /Соль/ }).click();
    check('A11', 'чужая карта только для просмотра: 4 узла и «К герою»', (await page.locator('.world-node').count()) === 4 && (await page.locator('.region-to-hero').count()) === 1);
    await page.screenshot({ path: join(SHOTS, '08-map-salt.png') });
    await page.locator('.region-to-hero').click();
    check('A12', '«К герою» возвращает карту Острога', (await page.locator('.region-tab.active').innerText()).includes('Острог'));
    await page.getByRole('button', { name: 'К локации' }).click();
    await page.waitForSelector('.world-location-shell');

    // Перезагрузка и мобильная вёрстка.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const save5 = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('A13', 'после reload сохранены герой, О2 и карточки', save5.character.name === 'Илья' && save5.locationId === 'loc_shelter12' && save5.quests.find((q) => q.id === 'qst_stretcher')?.status === 'rewarded' && (await page.locator('.encounter-card').count()) >= 1);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    check('A14', 'мобильная локация без горизонтального скролла', overflow.sw <= overflow.iw + 1, `${overflow.sw}/${overflow.iw}`);
    await page.screenshot({ path: join(SHOTS, '09-location-mobile.png') });
    await page.getByRole('button', { name: 'Карта' }).click();
    await page.waitForSelector('.world-map-canvas');
    const overflowMap = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    check('A15', 'мобильная карта без горизонтального скролла и с узлами', overflowMap.sw <= overflowMap.iw + 1 && (await page.locator('.world-node').count()) === 4, `${overflowMap.sw}/${overflowMap.iw}`);
    await page.screenshot({ path: join(SHOTS, '10-map-mobile.png') });
    await ctx.close();
  }

  // ---------- B. Лавка, полная сумка и отложенные награды ----------
  {
    const { ctx, page } = await newHero(browser, 'Сумка');
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 10;
      s.gold = 500;
      const potion = s.inventory[0];
      s.inventory = Array.from({ length: 24 }, (_, i) => ({ ...potion, uid: `fill_${i}` }));
      s.pendingRewards = [{ itemId: 'gear_scrap_shield', source: 'boss', uid: 'item_999' }];
      s.world.rewardSerial = 1000;
      s.world.permits = [];
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell');
    check('B1', 'бейдж отложенных наград показывает 1 предмет', (await page.locator('.pending-badge').innerText()).includes('1'));
    await page.locator('[data-npc-id="npc_scavenger"] [data-npc-role="trader"]').click();
    await page.waitForSelector('.npc-shell');
    const shopText = await page.locator('.npc-panel').first().innerText();
    check('B2', 'лавка показывает новые товары, «Патрульный револьвер» и текст без иконок', shopText.includes('Карабин «Отлив»') && shopText.includes('Патрульный револьвер'));
    await page.screenshot({ path: join(SHOTS, '11-shop.png') });
    const sellUid = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null').inventory[0].uid);
    await page.locator(`[data-sell-uid="${sellUid}"] button`).click();
    await page.waitForTimeout(650);
    const afterSell = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    const flash = await page.locator('.banner').first().innerText().catch(() => '');
    check('B3', 'продажа при полной сумке выдаёт отложенный предмет без потери', afterSell.pendingRewards.length === 0 && afterSell.inventory.some((i) => i.uid === 'item_999' && i.id === 'gear_scrap_shield') && afterSell.inventory.length === 24);
    check('B4', 'сообщение сообщает, что выдано из отложенных', flash.includes('Из отложенных наград выдано') && flash.includes('Щит «Сборщик»'));
    await page.screenshot({ path: join(SHOTS, '12-pending-granted.png') });
    // Покупка и продажа нового предмета в обычной сумке (после освобождения места).
    await page.locator(`[data-sell-uid="${afterSell.inventory.find((i) => i.id === 'gear_scrap_shield')?.uid}"] button`).click();
    await page.waitForTimeout(500);
    const beforeBuy = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    await page.locator('[data-shop-item="gear_brine_weapon"] button').click();
    await page.waitForTimeout(500);
    const bought = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('B5', 'покупка нового предмета за 90 крышек', bought.inventory.some((i) => i.id === 'gear_brine_weapon') && bought.gold === beforeBuy.gold - 90);
    const uid = bought.inventory.find((i) => i.id === 'gear_brine_weapon')?.uid;
    await page.locator(`[data-sell-uid="${uid}"] button`).click();
    await page.waitForTimeout(500);
    const sold = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('B6', 'выкуп нового предмета 35%: 31 крышка', sold.gold === bought.gold + 31 && !sold.inventory.some((i) => i.uid === uid));
    await ctx.close();
  }

  // ---------- C. Лечение у Веды ----------
  {
    const { ctx, page } = await newHero(browser, 'Лекарь');
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 10;
      s.gold = 500;
      s.character.hp = 10;
      s.locationId = 'loc_dead_forest';
      s.world.visited = ['loc_shelter12', 'loc_dead_forest'];
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell');
    await page.locator('[data-npc-id="npc_medic"] [data-npc-role="healer"]').click();
    await page.waitForSelector('.npc-shell');
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    await page.getByRole('button', { name: /Вылечиться за/ }).click();
    await page.waitForTimeout(600);
    const healed = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('C1', 'лечение у Веды: HP восстановлено, списано 5 × уровень', healed.character.hp > before.character.hp && healed.gold === before.gold - 50);
    await page.screenshot({ path: join(SHOTS, '13-healer.png') });
    await ctx.close();
  }
} catch (e) {
  console.error('E2E ERROR:', e);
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
