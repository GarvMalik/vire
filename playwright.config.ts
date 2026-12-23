import { defineConfig } from '@playwright/test'

/** Runs against the production build: run `pnpm build` first. Every test starts its own app, on a free port and with its own temporary data (tests/e2e/helpers.ts). */
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  // More than three apps and browsers at once do not fit in 8 GB, and the suite gets slower.
  workers: 3,
  forbidOnly: true,
  reporter: 'list',
  use: { trace: 'off' },
})
