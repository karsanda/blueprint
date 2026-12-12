import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  // Each launch has its own HOME and user data, so spec files run side by side; a file's tests run in order.
  // GitHub's runners have 3 (macOS) or 4 (Ubuntu) cores.
  workers: process.env.CI ? 3 : 4,
  fullyParallel: false,
  // A slow macOS runner sometimes misses a timing by a little; a test that passes on its second try is reported as flaky.
  retries: process.env.CI ? 1 : 0,
  // A busy macOS runner has taken 13 s to load a page and 15 s to start a second session, so tests that passed
  // every check still ran past 30 s.
  timeout: process.env.CI ? 60_000 : 30_000,
  // A busy macOS runner has started Claude's terminal 4.5 s after the page was ready, leaving its first output
  // too little of a 5 s wait.
  expect: { timeout: process.env.CI ? 10_000 : 5_000 },
  reporter: 'list',
  globalSetup: './tests/e2e/global_setup.ts',
  globalTeardown: './tests/e2e/global_teardown.ts',
})
