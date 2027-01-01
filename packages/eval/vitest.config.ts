import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  // Exercise the same dashboard from a fresh checkout before lib/ is built.
  resolve: { alias: {
    '#eval-core': fileURLToPath(new URL('./src/index.ts', import.meta.url)), '#eval-ab': fileURLToPath(new URL('./src/ab.ts', import.meta.url)),
    '#eval-dashboard': fileURLToPath(new URL('./src/dashboard.ts', import.meta.url)),
    '#eval-benchmark': fileURLToPath(new URL('./src/benchmark.ts', import.meta.url)),
  } },
  test: {
    include: ['tests/**/*.spec.ts', 'regression/test/**/*.test.js'],
    environment: 'node',
    // Several tests spawn headless child processes. Under a fully parallel
    // coverage run on a loaded CI machine, 30s was occasionally too tight and
    // made unrelated tests fail; 60s keeps those checks meaningful.
    testTimeout: 60_000,
    // Regex guards and CLI tests spawn child processes and Workers. On a
    // 4-core machine, one worker per test file oversubscribes them and makes
    // time-boxed assertions flaky (different failures on each run).
    maxWorkers: 4,
    coverage: {
      provider: 'v8',
      // The README advertises 100% on `src`; without thresholds that claim
      // decays silently the next time a branch is added untested.
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
      },
    },
  },
})
