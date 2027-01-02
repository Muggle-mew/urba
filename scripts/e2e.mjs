// E2E #21 (v4): последовательный запуск шести наборов проверок нового клиента.
// Нужен preview сборки v4; базовый URL — E2E_BASE (по умолчанию http://localhost:4173/).
// Старый набор этапа A сохранён как scripts/e2e-stage-a.mjs и относится к сборке #12.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scripts = [
  'e2e-world21.mjs',
  'e2e-world21-migration.mjs',
  'e2e-world21-depth.mjs',
  'e2e-world21-audit-save.mjs',
  'e2e-world21-audit-battle.mjs',
  'e2e-world21-audit-ui.mjs',
];

let failed = false;
for (const name of scripts) {
  const path = fileURLToPath(new URL(`./${name}`, import.meta.url));
  console.log(`\n=== ${name} ===`);
  const res = spawnSync(process.execPath, [path], { stdio: 'inherit', env: process.env });
  if (res.status !== 0) {
    failed = true;
    console.error(`Набор ${name} завершился с кодом ${res.status}`);
  }
}
process.exit(failed ? 1 : 0);
