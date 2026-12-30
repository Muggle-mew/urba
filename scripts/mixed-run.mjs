// Node.js 24. Разрешаем относительные импорты пакетов как в scripts/combat-baseline.ts.
import { registerHooks } from 'node:module';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    // На Windows pnpm может разместить физическую копию в node_modules.
    // Node не снимает типы из таких .ts, поэтому берём исходник рабочего дерева.
    if (specifier === '@urba/shared') {
      return nextResolve(new URL('../packages/shared/src/index.ts', import.meta.url).href, context);
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith('.')) throw error;
      if (error.code === 'ERR_UNSUPPORTED_DIR_IMPORT') return nextResolve(specifier + '/index.ts', context);
      if (error.code === 'ERR_MODULE_NOT_FOUND') return nextResolve(specifier + '.ts', context);
      throw error;
    }
  },
});
const { mixedResults } = await import('./mixed.ts');
hooks.deregister();
const rows = [mixedResults(false), mixedResults(true)];
console.log(Object.keys(rows[0]).join(','));
for (const row of rows) console.log(Object.values(row).join(','));
