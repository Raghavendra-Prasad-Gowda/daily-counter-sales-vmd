import { defineConfig } from '@playwright/test';

// The deployed backend (Render free tier) can take ~1 minute to wake, so the timeouts are generous.
const baseURL = (process.env.API_BASE_URL || 'http://localhost:5001').replace(/\/$/, '');

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  // @known-defect documents API bugs that are not fixed yet; @shared-state changes state real users share
  // (finalising a shift). Neither belongs in the release gate: run them on purpose with E2E_INCLUDE_ALL=true.
  grepInvert: process.env.E2E_INCLUDE_ALL === 'true' ? undefined : /@known-defect|@shared-state/,
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    // Read by the Slack card, the job summary and the pipeline dashboard.
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: { baseURL },
});
