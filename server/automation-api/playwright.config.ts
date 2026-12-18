import { defineConfig } from '@playwright/test';

// The deployed backend (Render free tier) can take ~1 minute to wake, so the timeouts are generous.
const baseURL = (process.env.API_BASE_URL || 'http://localhost:5001').replace(/\/$/, '');

export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 30_000 },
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
