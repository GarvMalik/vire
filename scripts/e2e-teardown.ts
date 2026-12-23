import { rmSync } from 'node:fs'
import { basename } from 'node:path'

/** Removes the temporary data folder that playwright.config.ts made for this run. */
export default function teardown() {
  const dir = process.env.VIRE_E2E_DATA_DIR
  if (dir && basename(dir).startsWith('vire-e2e-')) rmSync(dir, { recursive: true, force: true })
}
