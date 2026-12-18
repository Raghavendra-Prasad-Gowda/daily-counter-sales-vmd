import { test, expect } from '@playwright/test';

// Starter UI check: the deployed frontend serves the app and its login screen renders.
// Add real journeys as new *.spec.ts files.
test.describe('Frontend health', () => {
  test('login screen renders', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Vikas Milk Dairy' })).toBeVisible();
    await expect(page.getByText('Sign in to your account')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
  });
});
