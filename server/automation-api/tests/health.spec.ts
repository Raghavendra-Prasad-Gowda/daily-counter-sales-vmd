import { test, expect } from '@playwright/test';

// Starter API check. Read-only, so it is safe to run against production (@smoke).
// Add real scenarios as new *.spec.ts files; tag read-only ones @smoke, and never write data in them.
test.describe('Backend health', () => {
  test('GET /health reports a healthy backend @smoke', async ({ request }) => {
    const res = await request.get('/health');
    expect(res.status()).toBe(200);

    const body = await res.json();
    expect(body.status).toBe('healthy');

    // The pipeline passes the commit it is verifying; the deployed build must be that commit
    // (or one with identical server/ code - wait-for-backend.sh decides that before this runs).
    const expected = (process.env.EXPECTED_COMMIT || '').slice(0, 7);
    if (expected) expect(body.commit).toBe(expected);
  });
});
