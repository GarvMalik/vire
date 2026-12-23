import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from '@playwright/test'

const port = 4320
// Workers load this file too. They inherit the folder, so only the first load makes one.
const dataDir = (process.env.VIRE_E2E_DATA_DIR ??= mkdtempSync(join(tmpdir(), 'vire-e2e-')))

/** Runs against the production build on a temporary data folder. Run `pnpm build` first. */
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  globalTeardown: './scripts/e2e-teardown.ts',
  // One server and one database, so tests share state and run in order.
  workers: 1,
  forbidOnly: true,
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'retain-on-failure' },
  webServer: {
    command: 'node .output/server/index.mjs',
    url: `http://127.0.0.1:${port}/health`,
    reuseExistingServer: false,
    // No supplied content, so that a new database holds exactly the twelve starter cards.
    env: { VIRE_MODE: 'test', VIRE_DATA_DIR: dataDir, VIRE_CONTENT_DIR: join(dataDir, 'no-content'), HOST: '127.0.0.1', PORT: String(port) },
  },
})
