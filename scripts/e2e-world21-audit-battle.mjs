// E2E #21 · регрессии аудита: зоны атаки после F5, скрытая подсказка, одинаковые расходники.
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.E2E_BASE || 'http://localhost:4173/';
const EXE = process.env.E2E_CHROMIUM_PATH || undefined;
const root = fileURLToPath(new URL('../.tmp/e2e-world21-audit-battle/', import.meta.url));
mkdirSync(root, { recursive: true });
const SHOTS = mkdtempSync(join(root, 'run-'));
console.log('E2E #21 audit battle:', SHOTS);

const checks = [];
const errors = [];
const check = (id, name, ok, detail = '') => {
  checks.push({ id, name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id} | ${name}${detail ? ' — ' + detail : ''}`);
};

async function fight(page, maxTurns = 80) {
  for (let i = 0; i < maxTurns; i++) {
    if (await page.locator('.result-card').count()) return await page.locator('.result-card').getAttribute('class');
    const submit = page.locator('.battle-panel button.btn-primary.btn-big');
    if (await submit.isDisabled()) {
      await page.waitForTimeout(120);
      continue;
    }
    await submit.click();
    await page.waitForTimeout(140);
  }
  throw new Error('бой не завершился');
}

const browser = await chromium.launch({ executablePath: EXE, headless: true });
try {
  const options = { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' };
  const hook = (page) => {
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  };
  const readSave = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
  const createBase = async () => {
    const ctx = await browser.newContext(options);
    const page = await ctx.newPage();
    hook(page);
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#hero-name', { timeout: 10000 });
    await page.fill('#hero-name', 'Зоны');
    await page.getByRole('button', { name: 'Начать игру' }).click();
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const raw = await page.evaluate(() => localStorage.getItem('urba-save-v4'));
    await ctx.close();
    return raw;
  };
  const baseRaw = await createBase();
  const baseObj = JSON.parse(baseRaw);
  const seeded = async (mutate) => {
    const save = JSON.parse(JSON.stringify(baseObj));
    mutate(save);
    const raw = JSON.stringify(save);
    const ctx = await browser.newContext(options);
    const page = await ctx.newPage();
    hook(page);
    await page.addInitScript(({ text, savedAt }) => {
      if (localStorage.getItem('urba-save-v4') === null) {
        const obj = JSON.parse(text);
        // Сохранение должно быть «свежим»: иначе таймер восстановления HP успеет начислить тики.
        obj.savedAt = Date.now();
        if (obj.character) obj.character.hpUpdatedAt = Date.now();
        localStorage.setItem('urba-save-v4', JSON.stringify(obj));
      }
    }, { text: raw, savedAt: baseObj.savedAt });
    return { ctx, page, raw };
  };
  const enterBattle = async (page) => {
    await page.locator('.encounter-card[data-species="en_raider"] button').click();
    await page.waitForSelector('.prebattle-modal', { timeout: 5000 });
    await page.getByRole('button', { name: 'В бой', exact: true }).click();
    await page.waitForSelector('.battle-panel', { timeout: 5000 });
  };

  // ---------- Z1. Зона атаки и скрытая подсказка переживают F5 в текущем бою ----------
  {
    const { ctx, page } = await seeded(() => {});
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    await enterBattle(page);
    const tutorialInitially = (await page.locator('.battle-tutorial').count()) === 1;
    await page.getByRole('button', { name: 'Понятно, скрыть подсказку' }).click();
    await page.waitForTimeout(300);
    const tutorialGone = (await page.locator('.battle-tutorial').count()) === 0;
    // task-30: по умолчанию стоят «умные» рекомендации (атака — слабое место, защита — вероятный удар).
    // Запоминаем их и проверяем ручной выбор: при лимите 1 клик заменяет атаку, защита остаётся прежней.
    const ZONE_BY_NAME = { 'Голова': 1, 'Грудь': 2, 'Живот': 3, 'Ноги': 4 };
    const defaultAttack = (await page.locator('.zone-btn.attack.selected').allInnerTexts())[0];
    const defaultDefense = (await page.locator('.zone-btn.defense.selected').allInnerTexts())[0];
    const defaultDefenseZone = ZONE_BY_NAME[defaultDefense];
    const targetName = defaultAttack === 'Голова' ? 'Ноги' : 'Голова';
    const targetZone = ZONE_BY_NAME[targetName];
    await page.locator('.zone-btn.attack', { hasText: targetName }).click();
    await page.waitForTimeout(250);
    const selectedBefore = await page.locator('.zone-btn.attack.selected').allInnerTexts();
    const defenseBefore = await page.locator('.zone-btn.defense.selected').allInnerTexts();
    const saveBeforeTurn = await readSave(page);
    const zoneSavedBeforeTurn =
      JSON.stringify(saveBeforeTurn?.battle?.selectedZones?.attackZones) === JSON.stringify([targetZone]) &&
      JSON.stringify(saveBeforeTurn?.battle?.selectedZones?.defenseZones) === JSON.stringify([defaultDefenseZone]);
    await page.screenshot({ path: join(SHOTS, 'z1-zones-before-turn.png') });
    await page.locator('.battle-panel button.btn-primary.btn-big').click();
    await page.waitForTimeout(500);
    const endedAfterOne = (await page.locator('.result-card').count()) === 1;
    let reloadOk = false;
    let tutorialAfter = null;
    let zonesAfter = [];
    if (!endedAfterOne) {
      const saveAfterTurn = await readSave(page);
      const turnAfter = saveAfterTurn?.battle?.turn;
      const savedZones = saveAfterTurn?.battle?.selectedZones?.attackZones;
      const savedDefenseZones = saveAfterTurn?.battle?.selectedZones?.defenseZones;
      await page.screenshot({ path: join(SHOTS, 'z1-zones-after-turn.png') });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.battle-panel', { timeout: 10000 });
      await page.waitForTimeout(400);
      zonesAfter = await page.locator('.zone-btn.attack.selected').allInnerTexts();
      const defenseAfter = await page.locator('.zone-btn.defense.selected').allInnerTexts();
      tutorialAfter = await page.locator('.battle-tutorial').count();
      const afterSave = await readSave(page);
      reloadOk =
        JSON.stringify(savedZones) === JSON.stringify([targetZone]) &&
        JSON.stringify(savedDefenseZones) === JSON.stringify([defaultDefenseZone]) &&
        zonesAfter.length === 1 &&
        zonesAfter.includes(targetName) &&
        defenseAfter.length === 1 &&
        defenseAfter.includes(defaultDefense) &&
        JSON.stringify(afterSave?.battle?.selectedZones?.attackZones) === JSON.stringify([targetZone]) &&
        JSON.stringify(afterSave?.battle?.selectedZones?.defenseZones) === JSON.stringify([defaultDefenseZone]) &&
        tutorialAfter === 0 &&
        afterSave?.battle?.turn === turnAfter &&
        afterSave?.settings?.battleTutorialDone === true;
      check(
        'Z1',
        `после первого хода и F5: выбраны одна зона атаки «${targetName}» и одна защита «${defaultDefense}», подсказка скрыта, ход/журнал сохранены`,
        tutorialInitially &&
          tutorialGone &&
          JSON.stringify(selectedBefore) === JSON.stringify([targetName]) &&
          JSON.stringify(defenseBefore) === JSON.stringify([defaultDefense]) &&
          zoneSavedBeforeTurn &&
          reloadOk,
        `до хода: атака ${selectedBefore.join('+')}, защита ${defenseBefore.join('+')}; после F5: атака ${zonesAfter.join('+')}; подсказка: ${tutorialAfter}; ход: ${saveAfterTurn?.battle?.turn}`,
      );
    } else {
      check('Z1', 'после первого хода и F5: выбраны ручные зоны, подсказка скрыта, ход/журнал сохранены', false, 'бой завершился за один ход — не удалось проверить F5 в середине боя');
    }
    await ctx.close();
  }

  // ---------- C1. Два одинаковых стимулятора на экране победы — одна кнопка с количеством ----------
  {
    const { ctx, page } = await seeded((s) => {
      // Сильный, но раненый герой: победа не должна зависеть от случайного seed/крита
      // (в CI на Ubuntu первый вариант с level 5 иногда заканчивался поражением).
      s.character.level = 1;
      s.character.exp = 0;
      s.character.hp = 120;
      s.character.spirit = 100;
      s.character.stats = { ...s.character.stats, strength: 100, dexterity: 100, intelligence: 100 };
      const stim = s.inventory.find((i) => i.id === 'p_small_stim') ?? s.inventory[0];
      s.inventory = [{ ...stim, uid: 'audit_stim_1' }, { ...stim, uid: 'audit_stim_2' }];
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    await enterBattle(page);
    const outcome = await fight(page);
    await page.waitForTimeout(400);
    const before = await readSave(page);
    const buttons = page.locator('.result-heal-list [data-consumable-id="p_small_stim"]');
    const buttonCount = await buttons.count();
    const labelBefore = buttonCount ? (await buttons.first().innerText()).replace(/\s+/g, ' ') : '';
    const victory = outcome.includes('result-victory');
    await page.screenshot({ path: join(SHOTS, 'c1-victory-consumables.png') });
    let after = before;
    if (victory && buttonCount === 1) {
      await buttons.first().click();
      await page.waitForTimeout(450);
      after = await readSave(page);
    }
    const invBefore = before?.inventory?.filter((i) => i.id === 'p_small_stim').length ?? -1;
    const invAfter = after?.inventory?.filter((i) => i.id === 'p_small_stim').length ?? -1;
    const labelAfter = (await buttons.first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    check(
      'C1',
      'два одинаковых стимулятора: одна кнопка «×2»; нажатие списывает ровно одну единицу',
      victory && buttonCount === 1 && labelBefore.includes('×2') && invBefore === 2 && invAfter === 1 && !labelAfter.includes('×2') && (await page.locator('.result-card').count()) === 1,
      `победа: ${victory}; кнопок: ${buttonCount}; до: «${labelBefore}», ${invBefore} шт.; после: «${labelAfter}», ${invAfter} шт.`,
    );
    await ctx.close();
  }

  check('Z2', 'консоль браузера без ошибок', errors.length === 0, errors.length ? errors.join(' | ').slice(0, 300) : 'нет');
  const failed = checks.filter((c) => !c.ok);
  console.log(`CHECKS: ${checks.length - failed.length}/${checks.length}`);
  if (failed.length) process.exitCode = 1;
} catch (e) {
  console.error('E2E #21 audit battle упал:', e);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
