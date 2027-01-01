import { test, expect } from '../src/fixtures';

// The crash beacon is public and limited to 30 an hour, so keep the number of calls small.
// An accepted report is logged by the server (and posts a Slack card where alerts are on).
test.describe('Frontend crash reports', () => {
  test('a report without a session is accepted', async ({ anon }) => {
    const res = await anon.post('/api/errors/client', {
      message: 'E2E-client-error: automation check, ignore',
      page: '/login',
      version: 'e2e',
      device: 'automation',
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
  });

  test('a report with no message or an over-long device is refused', async ({ anon }) => {
    expect((await anon.post('/api/errors/client', { page: '/login' })).status).toBe(400);
    expect((await anon.post('/api/errors/client', { message: 'x', device: 'd'.repeat(61) })).status).toBe(400);
  });
});
