// Загрузка Chromium для Playwright без дочерних процессов (в обход spawn EPERM).
// Использование: node scripts/download-chromium.mjs
import { createWriteStream, existsSync, mkdirSync, statSync, rmSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import path from 'node:path';

const build = process.env.CHROMIUM_BUILD ?? '1260';
const chromeVersion = process.env.CHROME_VERSION ?? '161.0.8219.4';
const candidates = [
  `https://cdn.playwright.dev/dbazure/download/playwright/builds/cft/${chromeVersion}/win64/chrome-win64.zip`,
  `https://playwright.download.prss.microsoft.com/dbazure/download/playwright/builds/cft/${chromeVersion}/win64/chrome-win64.zip`,
  `https://storage.googleapis.com/chrome-for-testing-public/${chromeVersion}/win64/chrome-win64.zip`,
];
const outDir = path.resolve('E:\\Urba\\.playwright-browsers');
const outFile = path.join(outDir, `chromium-${build}.zip`);
mkdirSync(outDir, { recursive: true });

if (existsSync(outFile) && statSync(outFile).size > 100 * 1024 * 1024) {
  console.log('Архив уже скачан:', outFile, statSync(outFile).size);
  process.exit(0);
}

for (const url of candidates) {
  try {
    console.log('Пробую', url);
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok || !res.body) {
      console.log('  статус', res.status);
      continue;
    }
    const total = Number(res.headers.get('content-length') ?? 0);
    console.log('  скачивается', Math.round(total / 1024 / 1024), 'МБ');
    rmSync(outFile, { force: true });
    await pipeline(Readable.fromWeb(res.body), createWriteStream(outFile));
    const size = statSync(outFile).size;
    console.log('  готово:', outFile, (size / 1024 / 1024).toFixed(1), 'МБ');
    process.exit(0);
  } catch (e) {
    console.log('  ошибка:', e?.message ?? e);
  }
}
console.error('Не удалось скачать Chromium ни с одного зеркала.');
process.exit(1);
