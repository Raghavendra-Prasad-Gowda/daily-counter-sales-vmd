import { defineConfig, devices } from '@playwright/test';

const baseURL = (process.env.WEB_BASE_URL || 'http://localhost:5173').replace(/\/$/, '');

export default defineConfig({
  testDir: './tests',
  // Signs each role in once (login is limited to 20/hour/IP) and creates the run's throwaway salesperson.
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  // @shared-state changes state every user of the environment shares (finalising today's shift); run it on purpose
  // with E2E_INCLUDE_ALL=true.
  grepInvert: process.env.E2E_INCLUDE_ALL === 'true' ? undefined : /@shared-state/,
  // The testing backend sleeps on the free tier, so the first screen can be slow.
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
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    // Optional: use an already-installed Chromium instead of the one `playwright install` downloads.
    ...(process.env.CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } }
      : {}),
    // VERCEL_BYPASS_SECRET is applied per context in src/browser.ts, only to the frontend's own requests: as a global
    // extra header it would also go to the API and fail CORS.
  },
});
