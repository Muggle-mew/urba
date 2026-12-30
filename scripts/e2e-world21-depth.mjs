// E2E #21: пост О6 и пограничная дорога, присяга в v4, полный поход в Пепелище, поражение.
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.E2E_BASE || 'http://localhost:4173/';
const EXE = process.env.E2E_CHROMIUM_PATH || undefined;
const root = fileURLToPath(new URL('../.tmp/e2e-world21-depth/', import.meta.url));
mkdirSync(root, { recursive: true });
const SHOTS = mkdtempSync(join(root, 'run-'));
console.log('E2E #21 depth:', SHOTS);
// Трофей Смотрителя золы — один из шести слотов серии «Сборщик» (включая старый «Обрез»).
const SBORSHCHIK_TROPHIES = ['w_sawed_shotgun', 'gear_scrap_shield', 'gear_scrap_head', 'gear_scrap_chest', 'gear_scrap_waist', 'gear_scrap_legs'];

const checks = [];
const errors = [];
const check = (id, name, ok, detail = '') => {
  checks.push({ id, name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id} | ${name}${detail ? ' — ' + detail : ''}`);
};

async function fight(page, maxTurns = 100) {
  for (let i = 0; i < maxTurns; i++) {
    if (await page.locator('.result-card').count()) return await page.locator('.result-card').getAttribute('class');
    const submit = page.locator('.battle-panel button.btn-primary.btn-big');
    if (await submit.isDisabled()) {
      await page.waitForTimeout(150);
      continue;
    }
    await submit.click();
    await page.waitForTimeout(105);
  }
  throw new Error('бой не завершился');
}

async function newHero(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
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
  // ---------- 1. О6, открытие дороги и переход через карту ----------
  {
    const { ctx, page } = await newHero(browser, 'Печать');
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 10;
      s.character.exp = 0;
      s.locationId = 'loc_dead_forest';
      s.world.visited = ['loc_shelter12', 'loc_dump', 'loc_old_city_ruins', 'loc_dead_forest'];
      s.world.permits = [];
      s.quests = [{ id: 'qst_water_seal', status: 'active', progress: 0 }];
      s.gold = 0;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell');
    const road = page.locator('.travel-btn[data-travel-to="loc_salt_tract"]');
    check('D1', 'до О6 дорога в Соль закрыта', await road.isDisabled());
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    await page.locator('[data-post-id="qst_water_seal"] button').click();
    await page.waitForTimeout(700);
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('D2', 'О6 сдан атомарно: допуск Соли, награда, статус', JSON.stringify(after.world.permits) === JSON.stringify(['salt']) && after.quests.find((q) => q.id === 'qst_water_seal')?.status === 'rewarded' && after.gold === before.gold + 90 && after.character.exp === 270);
    check('D3', 'после О6 дорога в Соль открыта', await road.isEnabled());
    await page.screenshot({ path: join(SHOTS, '01-post-done.png') });
    // Пограничная дорога через карту: из Мёртвого леса в Соляной тракт.
    await page.getByRole('button', { name: 'Карта' }).click();
    await page.waitForSelector('.world-map-canvas');
    await page.locator('.map-road-btn', { hasText: 'Соляной тракт' }).click();
    await page.waitForTimeout(200);
    const travelBtn = page.locator('.map-panel .travel-btn');
    check('D4', 'на чужой карте пограничная дорога доступна для перехода', (await travelBtn.count()) === 1 && (await travelBtn.isEnabled()));
    await page.screenshot({ path: join(SHOTS, '02-map-border-road.png') });
    await travelBtn.click();
    await page.waitForFunction(() => document.querySelector('.location-title')?.textContent?.includes('Соляной тракт'), null, { timeout: 26000 });
    const arrived = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('D5', 'переход в Соляной тракт состоялся, тракт в visited', arrived.locationId === 'loc_salt_tract' && arrived.world.visited.includes('loc_salt_tract'));
    await page.screenshot({ path: join(SHOTS, '03-salt-tract.png') });
    await ctx.close();
  }

  // ---------- 2. Присяга в v4 ----------
  {
    const { ctx, page } = await newHero(browser, 'Присяга');
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 11;
      s.character.exp = 0;
      s.gold = 100;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell');
    await page.locator('[data-npc-id="npc_rep_ustav"] [data-npc-role="representative"]').click();
    await page.waitForSelector('.npc-shell');
    await page.locator('[data-npc-tab="oath"]').click();
    await page.getByRole('button', { name: /Присягнуть фракции «Устав»/ }).click();
    await page.getByRole('button', { name: 'Подтвердить присягу' }).click();
    await page.waitForTimeout(700);
    const save = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('D6', 'присяга в v4: фракция и hasSworn, первый вход бесплатный', save.character.faction === 'ustav' && save.character.hasSworn === true && save.gold === 100);
    await page.screenshot({ path: join(SHOTS, '04-oath.png') });
    await ctx.close();
  }

  // ---------- 3. Полный поход в Пепелище ----------
  {
    const { ctx, page } = await newHero(browser, 'Рейд');
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 15;
      s.character.exp = 0;
      s.character.stats = { strength: 60, dexterity: 40, intuition: 40, intelligence: 40 };
      s.character.freePoints = 0;
      s.character.hp = 500;
      s.character.spirit = 200;
      s.locationId = 'loc_dump';
      s.world.visited = ['loc_shelter12', 'loc_dump'];
      s.world.permits = [];
      s.gold = 100;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell');
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    await page.locator('[data-dungeon-id="dungeon_ashfield"] button').click();
    await page.waitForSelector('.dungeon-shell', { timeout: 10000 });
    check('D7', 'вход в Пепелище: 4 комнаты на этаже', (await page.locator('.dungeon-rooms .dungeon-room').count()) === 4);
    await page.screenshot({ path: join(SHOTS, '05-dungeon-start.png') });
    let completed = false;
    let died = false;
    let steps = 0;
    for (let step = 0; step < 40; step++) {
      if (await page.locator('.world-location-shell').count()) break;
      if (!(await page.locator('.dungeon-shell').count())) break;
      steps += 1;
      const actions = page.locator('.dungeon-actions');
      const fightBtn = actions.locator('button', { hasText: 'Сразиться' });
      if (await fightBtn.count()) {
        await fightBtn.click();
        await page.waitForSelector('.battle-panel', { timeout: 8000 });
        const outcome = await fight(page);
        if (!outcome.includes('result-victory')) {
          died = true;
          await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
          await page.waitForSelector('.world-location-shell');
          break;
        }
        await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
        await page.waitForSelector('.dungeon-shell', { timeout: 8000 });
        continue;
      }
      const finishBtn = actions.locator('button', { hasText: 'Завершить поход' });
      if (await finishBtn.count()) {
        await finishBtn.click();
        await page.waitForSelector('.world-location-shell', { timeout: 10000 });
        completed = true;
        break;
      }
      const nextBtn = actions.locator('button', { hasText: 'Идти дальше' });
      if (await nextBtn.count()) {
        await nextBtn.click();
        await page.waitForTimeout(220);
        continue;
      }
      const actionBtn = actions.locator('button').first();
      if (await actionBtn.count()) {
        await actionBtn.click();
        await page.waitForTimeout(330);
        continue;
      }
      break;
    }
    check('D8', 'поход в Пепелище не закончился гибелью', !died, `шагов: ${steps}`);
    check('D9', 'поход завершён кнопкой «Завершить поход»', completed);
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    const banner = await page.locator('.banner').first().innerText().catch(() => '');
    check('D10', 'после похода: dungeon null, локация Свалка', after.dungeon === null && after.locationId === 'loc_dump');
    check('D11', 'баннер: Смотритель золы повержен', banner.includes('Подземелье пройдено') && banner.includes('Смотритель золы'), banner.replace(/\s+/g, ' ').slice(0, 100));
    const itemsBefore = before.inventory.length + (before.pendingRewards?.length ?? 0);
    const itemsAfter = after.inventory.length + (after.pendingRewards?.length ?? 0);
    const trophyOwned = after.inventory.some((i) => SBORSHCHIK_TROPHIES.includes(i.id)) || (after.pendingRewards ?? []).some((p) => SBORSHCHIK_TROPHIES.includes(p.itemId));
    check('D12', 'опыт/крышки/добыча за поход начислены, трофей Смотрителя получен', (after.gold > before.gold || after.character.level > before.character.level || after.character.exp !== before.character.exp) && itemsAfter >= itemsBefore && trophyOwned, `gold ${before.gold}→${after.gold}, items ${itemsBefore}→${itemsAfter}, trophy=${trophyOwned}`);
    await page.screenshot({ path: join(SHOTS, '06-after-dungeon.png') });
    await ctx.close();
  }

  // ---------- 4. Поражение в новом полевом бою (замена карточки, возрождение) ----------
  {
    const { ctx, page } = await newHero(browser, 'Слабый');
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 1;
      s.character.exp = 0;
      s.character.hp = 1;
      s.locationId = 'loc_dump';
      s.world.visited = ['loc_shelter12', 'loc_dump'];
      s.gold = 100;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell');
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    const oldCardId = await page.locator('.encounter-card[data-species="en_drone_guard"]').getAttribute('data-encounter-id');
    await page.locator('.encounter-card[data-species="en_drone_guard"] button').click();
    await page.waitForSelector('.prebattle-modal');
    await page.getByRole('button', { name: 'В бой', exact: true }).click();
    await page.waitForSelector('.battle-panel');
    const outcome = await fight(page);
    check('D13', 'слабый герой проигрывает Дрону-стражу', outcome.includes('result-defeat'), outcome);
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('D14', 'поражение: возрождение в Убежище 12, штраф 10% крышек, бой снят', after.locationId === 'loc_shelter12' && after.gold === before.gold - Math.floor(before.gold * 0.1) && after.battle === null);
    check('D15', 'поражение (#4): опыт 10% начислен', after.character.exp > 0 || after.character.level > 1, `exp ${after.character.exp}`);
    const newCard = after.world.encounters.loc_dump?.find((c) => c.species === 'en_drone_guard');
    check('D16', 'карточка Дрона обновлена (новый id)', Boolean(oldCardId && newCard && oldCardId !== newCard.id), `${oldCardId} → ${newCard?.id}`);
    await page.screenshot({ path: join(SHOTS, '07-after-defeat.png') });
    await ctx.close();
  }
} catch (e) {
  console.error('E2E DEPTH ERROR:', e);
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
