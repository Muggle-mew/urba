// E2E #21: подтверждённый перенос v3→v4, старый поход (включая босса) и старый полевой бой.
// Использует сохранения-образцы stage-a-v3*.json, снятые со сборки #12; браузер #12 не нужен.
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.E2E_BASE || 'http://localhost:4173/';
const EXE = process.env.E2E_CHROMIUM_PATH || undefined;
const root = fileURLToPath(new URL('../.tmp/e2e-world21-migration/', import.meta.url));
mkdirSync(root, { recursive: true });
const SHOTS = mkdtempSync(join(root, 'run-'));
const fixture = (name) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');
console.log('E2E #21 migration:', SHOTS);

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
    await page.waitForTimeout(110);
  }
  throw new Error('бой не завершился');
}

async function openWithV3(browser, v3Text) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ru-RU' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate((text) => {
    localStorage.clear();
    localStorage.setItem('urba-save-v3', text);
  }, v3Text);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.migration-card', { timeout: 10000 });
  return { ctx, page };
}

const baseV3 = JSON.parse(fixture('stage-a-v3.json'));
const battleV3 = JSON.parse(fixture('stage-a-v3-battle.json'));
const browser = await chromium.launch({ executablePath: EXE, headless: true });
try {
  // ---------- 1. Обычный перенос: Соль, Контур 19, опыт 100 ----------
  {
    const v3 = structuredClone(baseV3);
    v3.character.level = 19;
    v3.character.exp = 100;
    v3.character.faction = 'kontur';
    v3.character.hasSworn = true;
    v3.locationId = 'loc_salt';
    const v3Text = JSON.stringify(v3);
    const { ctx, page } = await openWithV3(browser, v3Text);
    const preview = await page.locator('.migration-card').innerText();
    check('M1', 'предпросмотр: Соль, допуск Соли, Контур снят, опыт 100 → 60', preview.includes('Соль') && preview.includes('допуск Соли') && preview.includes('Контур снят') && preview.includes('100 → 60'));
    await page.screenshot({ path: join(SHOTS, '01-preview.png') });
    const pre = await page.evaluate(() => ({ v4: localStorage.getItem('urba-save-v4'), backup: localStorage.getItem('urba-save-v3-backup'), v3: localStorage.getItem('urba-save-v3') }));
    check('M2', 'до подтверждения ничего не записано', pre.v4 === null && pre.backup === null && pre.v3 === v3Text);
    await page.getByRole('button', { name: 'Остаться в #12' }).click();
    await page.waitForSelector('.migration-title');
    check('M3', 'отмена не пишет в хранилище', (await page.evaluate(() => localStorage.getItem('urba-save-v4'))) === null);
    await page.getByRole('button', { name: 'Повторить перенос' }).click();
    await page.waitForSelector('.migration-card');
    await page.getByRole('button', { name: 'Перенести и начать в #21' }).click();
    await page.waitForSelector('.world-location-shell', { timeout: 15000 });
    check('M4', 'после переноса герой в Соли', (await page.locator('.location-title').innerText()).includes('Соль'));
    const storage = await page.evaluate(() => ({ v4: JSON.parse(localStorage.getItem('urba-save-v4') || 'null'), backup: localStorage.getItem('urba-save-v3-backup'), v3: localStorage.getItem('urba-save-v3') }));
    check('M5', 'v3 не изменён, резервная копия точна', storage.v3 === v3Text && storage.backup === v3Text);
    check('M6', 'v4: нейтрал, hasSworn, допуск Соли, посещена только Соль', storage.v4?.version === 4 && storage.v4.character.faction === null && storage.v4.character.hasSworn === true && JSON.stringify(storage.v4.world.permits) === JSON.stringify(['salt']) && JSON.stringify(storage.v4.world.visited) === JSON.stringify(['loc_salt']));
    check('M7', 'перенос не засчитал О6/С6 и не выдал награды', storage.v4.quests.length === 0 && storage.v4.gold === v3.gold);
    await page.screenshot({ path: join(SHOTS, '02-after-migration.png') });
    // Повторная загрузка читает v4 и не предлагает перенос снова.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell');
    check('M8', 'повторная загрузка открывает v4 без повторного импорта', (await page.locator('.migration-card').count()) === 0);
    await ctx.close();
  }

  // ---------- 2. Старый поход: выход и переселение ----------
  {
    const v3 = structuredClone(baseV3);
    v3.character.level = 12;
    v3.character.exp = 50;
    v3.locationId = 'loc_salt';
    v3.battle = null;
    v3.travel = null;
    v3.dungeon = { dungeonId: 'dungeon_salt_mines', seed: 12345, floor: 0, roomIndex: 0, resolved: [] };
    const { ctx, page } = await openWithV3(browser, JSON.stringify(v3));
    const preview = await page.locator('.migration-card').innerText();
    check('M9', 'предпросмотр старого похода с фактическим именем и боссом', preview.includes('старом походе') && preview.includes('Соляные шахты') && preview.includes('Псионик-Владыка'));
    await page.getByRole('button', { name: 'Перенести и начать в #21' }).click();
    await page.waitForSelector('.dungeon-shell', { timeout: 15000 });
    check('M10', 'открыт старый экран «Соляные шахты»', (await page.locator('.logo-sub').innerText()).toLowerCase().includes('соляные шахты'));
    const save = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('M11', 'старый поход сохранён с rules:v3, переселение отложено', save.dungeon?.rules === 'v3' && save.world.visited.length === 0 && save.world.permits.length === 0 && save.migration?.pendingRelocation?.locationId === 'loc_salt' && save.migration?.pendingRelocation?.legacyLocationId === 'loc_salt');
    await page.screenshot({ path: join(SHOTS, '03-legacy-dungeon.png') });
    await page.getByRole('button', { name: 'Покинуть подземелье' }).click();
    await page.getByRole('button', { name: 'Да, выйти' }).click();
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('M12', 'после выхода: Соль, допуск Соли, pending снят', (await page.locator('.location-title').innerText()).includes('Соль') && after.dungeon === null && after.migration?.pendingRelocation === undefined && JSON.stringify(after.world.permits) === JSON.stringify(['salt']) && JSON.stringify(after.world.visited) === JSON.stringify(['loc_salt']));
    await ctx.close();
  }

  // ---------- 3. Старый поход: победа над боссом ----------
  {
    const v3 = structuredClone(baseV3);
    v3.character.level = 20;
    v3.character.exp = 0;
    v3.character.stats = { strength: 60, dexterity: 40, intuition: 40, intelligence: 40 };
    v3.character.hp = 500;
    v3.character.spirit = 200;
    v3.locationId = 'loc_salt';
    v3.battle = null;
    v3.travel = null;
    v3.dungeon = {
      dungeonId: 'dungeon_salt_mines',
      seed: 12345,
      floor: 2,
      roomIndex: 3,
      resolved: ['f0r0', 'f0r1', 'f0r2', 'f0r3', 'f1r0', 'f1r1', 'f1r2', 'f1r3', 'f2r0', 'f2r1', 'f2r2'],
    };
    const { ctx, page } = await openWithV3(browser, JSON.stringify(v3));
    await page.getByRole('button', { name: 'Перенести и начать в #21' }).click();
    await page.waitForSelector('.dungeon-shell', { timeout: 15000 });
    check('M13', 'старый поход открыт на комнате босса', (await page.locator('.dungeon-room-title').innerText()).toLowerCase().includes('псионика-владыки'));
    await page.locator('.dungeon-actions button').first().click();
    await page.waitForSelector('.battle-panel', { timeout: 8000 });
    const outcome = await fight(page);
    check('M14', 'старый босс побеждён', outcome.includes('result-victory'), outcome);
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('M15', 'старый поход завершён: dungeon null, Соль, допуск Соли, pending снят', after.dungeon === null && after.locationId === 'loc_salt' && JSON.stringify(after.world.permits) === JSON.stringify(['salt']) && JSON.stringify(after.world.visited) === JSON.stringify(['loc_salt']) && after.migration?.pendingRelocation === undefined);
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const banner = await page.locator('.banner').first().innerText().catch(() => '');
    check('M16', 'после босса: экран Соли и баннер о победе', (await page.locator('.location-title').innerText()).includes('Соль') && banner.includes('Подземелье пройдено'));
    await page.screenshot({ path: join(SHOTS, '04-after-legacy-boss.png') });
    await ctx.close();
  }

  // ---------- 4. Старый полевой бой ----------
  {
    const v3 = structuredClone(battleV3);
    v3.character.level = 20;
    v3.character.exp = 0;
    v3.locationId = 'loc_kuznya';
    // Проверяем именно перенос и награду: ослабляем врага в старом сохранении, чтобы исход был предсказуем.
    v3.battle.enemy.hp = 1;
    v3.battle.player.hp = v3.battle.player.maxHp;
    const { ctx, page } = await openWithV3(browser, JSON.stringify(v3));
    const preview = await page.locator('.migration-card').innerText();
    check('M17', 'предпросмотр старого боя: Кузня и оба допуска', preview.includes('старом бою') && preview.includes('Кузня') && preview.includes('допуск Соли + допуск Кузни'));
    await page.getByRole('button', { name: 'Перенести и начать в #21' }).click();
    await page.waitForSelector('.battle-panel', { timeout: 15000 });
    const save = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('M18', 'старый бой продолжается с rules:v3, допуски ждут', save.battle?.rules === 'v3' && save.world.permits.length === 0 && save.migration?.pendingRelocation?.locationId === 'loc_kuznya');
    const outcome = await fight(page);
    check('M19', 'старый бой завершён победой', outcome.includes('result-victory'), outcome);
    const mid = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('M20', 'после победы: Кузня, оба допуска, visited, pending снят', mid.battle === null && mid.locationId === 'loc_kuznya' && JSON.stringify(mid.world.permits) === JSON.stringify(['salt', 'kuznya']) && JSON.stringify(mid.world.visited) === JSON.stringify(['loc_kuznya']) && mid.migration?.pendingRelocation === undefined);
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    check('M21', 'после старого боя открыта Кузня', (await page.locator('.location-title').innerText()).includes('Кузня'));
    await page.screenshot({ path: join(SHOTS, '05-after-legacy-battle.png') });
    await ctx.close();
  }

  // ---------- 5. Восстановление повреждённого v3 из резервной копии ----------
  {
    const backup = JSON.stringify(baseV3);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ru-RU' });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.evaluate(({ backupText }) => {
      localStorage.clear();
      localStorage.setItem('urba-save-v3', '{"version":3,"повреждён":true}');
      localStorage.setItem('urba-save-v3-backup', backupText);
    }, { backupText: backup });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.migration-card', { timeout: 10000 });
    const restoreText = await page.locator('.migration-card').innerText();
    check('M22', 'повреждённый v3 с копией предлагает восстановление', restoreText.includes('Профиль #12 повреждён') && restoreText.includes('Восстановить #12 из копии'));
    await page.screenshot({ path: join(SHOTS, '06-restore-v3.png') });
    await page.getByRole('button', { name: 'Восстановить #12 из копии' }).click();
    await page.getByRole('button', { name: 'Подтвердить восстановление #12' }).click();
    await page.waitForSelector('.migration-card', { timeout: 12000 });
    await page.waitForFunction(() => document.querySelector('.migration-title')?.textContent?.includes('Мир трёх карт'), null, { timeout: 12000 }).catch(() => {});
    const restored = await page.evaluate(() => ({ v3: localStorage.getItem('urba-save-v3'), backup: localStorage.getItem('urba-save-v3-backup'), v4: localStorage.getItem('urba-save-v4') }));
    check('M23', 'v3 восстановлен из копии байтами, v4 не создан', restored.v3 === backup && restored.backup === backup && restored.v4 === null);
    const afterRestore = await page.locator('.migration-card').innerText();
    check('M24', 'после восстановления открыт обычный предпросмотр переноса', afterRestore.includes('Мир трёх карт') && afterRestore.includes('Старый'));
    await ctx.close();
  }
} catch (e) {
  console.error('E2E MIGRATION ERROR:', e);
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
