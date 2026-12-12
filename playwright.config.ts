import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  // Each launch has its own HOME and user data, so spec files run side by side; a file's tests run in order.
  // GitHub's runners have 3 (macOS) or 4 (Ubuntu) cores. Three apps at once on macOS made tests miss their timings.
  workers: process.env.CI ? (process.platform === 'darwin' ? 2 : 3) : 4,
  fullyParallel: false,
  // A slow macOS runner sometimes misses a timing by a little; a test that passes on its second try is reported as flaky.
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: 'list',
  globalSetup: './tests/e2e/global_setup.ts',
  globalTeardown: './tests/e2e/global_teardown.ts',
})
