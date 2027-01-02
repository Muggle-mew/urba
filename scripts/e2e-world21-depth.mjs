// E2E #21: пост О6 и пограничная дорога, присяга в v4, полный поход в Пепелище,
// полевое поражение и поражение в подземелье (герой остаётся в походе и повторяет бой).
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
          const dungeonReturn = page.getByRole('button', { name: 'Вернуться в подземелье' });
          if (await dungeonReturn.count()) {
            await dungeonReturn.click();
            await page.waitForSelector('.dungeon-shell', { timeout: 8000 });
          } else {
            await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
          }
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

  // ---------- 4. Поражение в новом полевом бою: герой остаётся в той же локации, карточка врага сохраняется ----------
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
    const resultText = (await page.locator('.result-card').innerText()).replace(/\s+/g, ' ');
    await page.getByRole('button', { name: 'Вернуться в локацию' }).click();
    await page.waitForSelector('.world-location-shell', { timeout: 10000 });
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
    check('D14', 'поражение в поле: герой остался в той же локации, крышки не списаны, бой снят, строки о штрафе нет', after.locationId === 'loc_dump' && after.gold === before.gold && after.battle === null && resultText.includes('остались в той же локации') && !resultText.includes('Убежище 12') && !resultText.includes('Потеряно крышек'), `loc ${before.locationId}→${after.locationId}, gold ${before.gold}→${after.gold}, text: ${resultText.slice(0, 110)}`);
    check('D15', 'поражение (#4): опыт 10% начислен', after.character.exp > 0 || after.character.level > 1, `exp ${after.character.exp}`);
    const newCard = after.world.encounters.loc_dump?.find((c) => c.species === 'en_drone_guard');
    check('D16', 'карточка Дрона сохранилась (тот же id) — с тем же врагом можно повторить бой', Boolean(oldCardId && newCard && oldCardId === newCard.id), `${oldCardId} → ${newCard?.id}`);
    await page.screenshot({ path: join(SHOTS, '07-after-defeat.png') });
    await ctx.close();
  }

  // ---------- 5. Поражение в новом подземелье: герой остаётся в походе и комнате ----------
  {
    const { ctx, page } = await newHero(browser, 'Стойкий');
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('urba-save-v4'));
      s.character.level = 6;
      s.character.exp = 0;
      s.character.stats = { strength: 1, dexterity: 1, intuition: 1, intelligence: 1 };
      s.character.freePoints = 0;
      s.character.hp = 1;
      s.character.spirit = 1;
      s.locationId = 'loc_dump';
      s.world.visited = ['loc_shelter12', 'loc_dump'];
      s.world.permits = [];
      s.gold = 100;
      s.dungeon = null;
      localStorage.setItem('urba-save-v4', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.world-location-shell');
    await page.locator('[data-dungeon-enter="dungeon_ashfield"]').click();
    await page.waitForSelector('.dungeon-shell', { timeout: 10000 });

    // Ищем боевую комнату: небоевые проходим, пока не появится «Сразиться».
    let foundCombat = false;
    for (let step = 0; step < 16; step += 1) {
      if (!(await page.locator('.dungeon-shell').count())) break;
      const actions = page.locator('.dungeon-actions');
      if (await actions.locator('button', { hasText: 'Сразиться' }).count()) {
        foundCombat = true;
        break;
      }
      const current = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null').dungeon);
      if (!current) break;
      const action = actions.locator('button').first();
      if (!(await action.count())) break;
      await action.click();
      // Ждём, пока комната будет отмечена пройденной и сохранение обновится.
      await page.waitForFunction(
        ({ floor, roomIndex }) => {
          const s = JSON.parse(localStorage.getItem('urba-save-v4') || 'null');
          return Boolean(s?.dungeon?.resolved?.includes(`f${floor}r${roomIndex}`));
        },
        { floor: current.floor, roomIndex: current.roomIndex },
        { timeout: 5000 },
      );
      const advance = actions.locator('button', { hasText: 'Идти дальше' });
      if (!(await advance.count())) break;
      await advance.click();
      await page.waitForFunction(
        ({ floor, roomIndex }) => {
          const s = JSON.parse(localStorage.getItem('urba-save-v4') || 'null');
          return s?.dungeon && (s.dungeon.floor !== floor || s.dungeon.roomIndex !== roomIndex);
        },
        { floor: current.floor, roomIndex: current.roomIndex },
        { timeout: 5000 },
      );
    }
    check('D17', 'в Пепелище найдена боевая комната', foundCombat);
    if (foundCombat) {
      // Перед боем гарантируем 1 HP: иначе привал/восстановление могли бы вылечить героя.
      await page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem('urba-save-v4'));
        s.character.hp = 1;
        s.character.hpUpdatedAt = Date.now();
        s.character.spirit = 1;
        s.character.exp = 0;
        localStorage.setItem('urba-save-v4', JSON.stringify(s));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.dungeon-shell', { timeout: 10000 });
      const before = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
      const fightBtn = page.locator('.dungeon-actions button', { hasText: 'Сразиться' });
      check('D18', 'кнопка «Сразиться» доступна перед первым боем в подземелье', (await fightBtn.count()) === 1 && (await fightBtn.isEnabled()));
      await fightBtn.click();
      await page.waitForSelector('.battle-panel', { timeout: 8000 });
      const inBattle = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
      const victoryExp = inBattle.battle.rewards.exp;
      const playerMaxHp = inBattle.battle.player.maxHp;
      const firstEnemy = {
        id: inBattle.battle.enemyId,
        name: inBattle.battle.enemy.name,
        level: inBattle.battle.enemy.level,
        maxHp: inBattle.battle.enemy.maxHp,
      };
      const outcome = await fight(page);
      const resultText = (await page.locator('.result-card').innerText()).replace(/\s+/g, ' ');
      check('D19', 'слабый герой проигрывает в подземелье', outcome.includes('result-defeat'), outcome);
      check('D20', 'экран поражения в подземелье: без Убежища 12 и без строки о крышках', resultText.includes('остались в подземелье') && !resultText.includes('Убежище 12') && !resultText.includes('Потеряно крышек'), resultText.slice(0, 120));
      const returnDungeon = page.getByRole('button', { name: 'Вернуться в подземелье' });
      check('D21', 'кнопка возврата ведёт в подземелье', (await returnDungeon.count()) === 1);
      // Дожидаемся записи состояния после поражения, чтобы не читать прошлый ход.
      await page.waitForFunction(
        () => {
          const s = JSON.parse(localStorage.getItem('urba-save-v4') || 'null');
          return Boolean(s) && s.battle === null && s.character.hp > 0;
        },
        null,
        { timeout: 5000 },
      );
      await page.waitForTimeout(150);
      const after = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
      const expectedExp = Math.round(victoryExp * 0.1);
      check('D22', 'поражение в подземелье: поход и комната сохранены, бой снят, локация та же', after.dungeon !== null && JSON.stringify(after.dungeon) === JSON.stringify(before.dungeon) && after.battle === null && after.locationId === 'loc_dump', `dungeon ${JSON.stringify(before.dungeon)} → ${JSON.stringify(after.dungeon)}`);
      check('D23', 'поражение в подземелье: HP 25%, крышки без изменений, опыт 10%', after.character.hp === Math.max(1, Math.round(playerMaxHp * 0.25)) && after.gold === before.gold && after.character.exp === expectedExp, `hp ${after.character.hp}/${playerMaxHp}, gold ${before.gold}→${after.gold}, exp ${after.character.exp} (ожидалось ${expectedExp})`);
      // Аптечка (малый стимулятор) в окне поражения: +30 HP, не выше максимума.
      const hpBeforePotion = after.character.hp;
      const potion = page.locator('[data-consumable-id="p_small_stim"]');
      const potionAvailable = (await potion.count()) > 0;
      let hpAfterPotion = hpBeforePotion;
      if (potionAvailable) {
        await potion.click();
        await page.waitForFunction(
          (prev) => {
            const s = JSON.parse(localStorage.getItem('urba-save-v4') || 'null');
            return Boolean(s) && s.character.hp > prev;
          },
          hpBeforePotion,
          { timeout: 5000 },
        );
        hpAfterPotion = (await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'))).character.hp;
      }
      check('D24', 'аптечка в окне поражения восстанавливает HP', potionAvailable && hpAfterPotion > hpBeforePotion && hpAfterPotion <= playerMaxHp, `hp ${hpBeforePotion}→${hpAfterPotion}`);
      await returnDungeon.click();
      await page.waitForSelector('.dungeon-shell', { timeout: 10000 });
      const bannerText = (await page.locator('.dungeon-shell .banner').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
      check('D25', 'после возврата — экран подземелья и сообщение о поражении', bannerText.includes('Поражение') && bannerText.includes('повторить бой'), bannerText.slice(0, 120));
      // Естественное восстановление вне боя в подземелье: +1 HP раз в 5 с (тикер WorldApp).
      await page.waitForFunction(
        (prev) => {
          const s = JSON.parse(localStorage.getItem('urba-save-v4') || 'null');
          return Boolean(s) && s.character.hp > prev;
        },
        hpAfterPotion,
        { timeout: 12000 },
      );
      const recovered = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
      check('D26', 'в подземелье вне боя HP восстанавливается само', recovered.character.hp > hpAfterPotion && recovered.dungeon !== null, `hp ${hpAfterPotion}→${recovered.character.hp}`);
      // Повторный бой с тем же врагом: комната не пройдена, кнопка «Сразиться» активна.
      const refight = page.locator('.dungeon-actions button', { hasText: 'Сразиться' });
      const refightReady = (await refight.count()) === 1 && (await refight.isEnabled());
      await refight.click();
      await page.waitForSelector('.battle-panel', { timeout: 8000 });
      const rebattle = await page.evaluate(() => JSON.parse(localStorage.getItem('urba-save-v4') || 'null'));
      const secondEnemy = rebattle.battle
        ? {
            id: rebattle.battle.enemyId,
            name: rebattle.battle.enemy.name,
            level: rebattle.battle.enemy.level,
            maxHp: rebattle.battle.enemy.maxHp,
          }
        : null;
      check('D27', 'повторный бой: тот же враг и комната, герой с восстановленным HP', refightReady && rebattle.battle?.status === 'ongoing' && JSON.stringify(secondEnemy) === JSON.stringify(firstEnemy) && JSON.stringify(rebattle.dungeon) === JSON.stringify(before.dungeon) && rebattle.battle.player.hp === rebattle.character.hp && rebattle.character.hp > after.character.hp, `враг ${JSON.stringify(firstEnemy)} → ${JSON.stringify(secondEnemy)}, hp ${rebattle.battle?.player?.hp}/${recovered.character.hp}`);
      await page.screenshot({ path: join(SHOTS, '08-dungeon-defeat-refight.png') });
    }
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
