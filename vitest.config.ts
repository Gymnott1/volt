import { defineConfig } from 'vitest/config';

// Timing-sensitive perf tests run separately (npm run test:perf) so the main suite stays deterministic.
const perf = process.env.VITEST_PERF === '1';

export default defineConfig({
  test: {
    include: perf
      ? ['apps/*/src/**/*.perf.test.ts']
      : ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts', 'scripts/**/*.test.ts'],
    exclude: perf ? [] : ['**/*.perf.test.ts', '**/node_modules/**'],
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    fileParallelism: !perf,
  },
});
