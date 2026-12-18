import { defineConfig, devices } from '@playwright/test';

const baseURL = (process.env.WEB_BASE_URL || 'http://localhost:5173').replace(/\/$/, '');
const bypass = process.env.VERCEL_BYPASS_SECRET;

export default defineConfig({
  testDir: './tests',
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
    // Lets the browser past Vercel Deployment Protection on the testing project.
    ...(bypass
      ? { extraHTTPHeaders: { 'x-vercel-protection-bypass': bypass, 'x-vercel-set-bypass-cookie': 'true' } }
      : {}),
  },
});
