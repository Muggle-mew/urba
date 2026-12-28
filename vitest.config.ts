import { defineConfig } from 'vitest/config';

// Единый запуск тестов монорепо: тесты движка и тесты клиентских модулей (без DOM).
export default defineConfig({
  test: {
    include: ['packages/*/tests/**/*.test.ts', 'apps/client/src/**/*.test.ts'],
    environment: 'node',
    pool: 'threads',
  },
});
