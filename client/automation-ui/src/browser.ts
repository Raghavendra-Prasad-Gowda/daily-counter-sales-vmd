import type { Browser, BrowserContext, Page } from '@playwright/test';
import { env } from './env';
import type { Session } from './state';

/**
 * Lets the browser past Vercel Deployment Protection. The header is added only to requests for the frontend's own
 * origin: sent to the API it would trigger a CORS preflight the backend does not expect.
 */
export async function allowThroughProtection(context: BrowserContext): Promise<void> {
  if (!env.bypassSecret) return;
  await context.route(`${env.webBaseUrl}/**`, (route) =>
    route.continue({
      headers: { ...route.request().headers(), 'x-vercel-protection-bypass': env.bypassSecret, 'x-vercel-set-bypass-cookie': 'true' },
    }),
  );
}

/**
 * A browser tab already signed in as `who`: the app restores its session from localStorage (`token` + `user`), so
 * the browser gets the session global-setup obtained instead of spending one of the 20 logins an hour.
 */
export async function signedInPage(browser: Browser, who: Session): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: env.webBaseUrl,
    viewport: { width: 1440, height: 900 },
    storageState: {
      cookies: [],
      origins: [
        {
          origin: env.webBaseUrl,
          localStorage: [
            { name: 'token', value: who.token },
            { name: 'user', value: JSON.stringify(who.user) },
          ],
        },
      ],
    },
  });
  await allowThroughProtection(context);
  const page = await context.newPage();
  return { context, page };
}
