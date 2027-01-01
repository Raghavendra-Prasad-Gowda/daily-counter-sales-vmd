import { test, expect } from '../src/fixtures';
import { Api } from '../src/api';
import { env } from '../src/env';

// Login is limited to 20 attempts/hour/IP and global-setup already used a few, so keep the number of logins here small.
test.describe('Authentication', () => {
  test('admin sign-in returns a token and a profile without secrets', async ({ run }) => {
    test.skip(!run.adminToken, 'E2E admin credentials are not configured');
    // The answer global-setup got for this very sign-in (a second login would spend one of the 20 per hour).
    const res = { status: 200, body: run.adminLogin!.body, headers: { 'set-cookie': run.adminLogin!.setCookie } };
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.role).toBe('admin');
    expect(res.body.username).toBe(env.adminUsername);
    const text = JSON.stringify(res.body).toLowerCase();
    expect(text).not.toContain('password');
    expect(text).not.toContain('hash');
    expect(res.headers['set-cookie']).toMatch(/httponly/i);
  });

  test('wrong password is refused with the same message as an unknown user', async ({ run }) => {
    test.skip(!run.adminToken, 'E2E admin credentials are not configured');
    const res = await Api.login(env.adminUsername, 'definitely-not-the-password');
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid username or password');
  });

  test('missing password is a validation error, not a server error', async ({ anon }) => {
    const res = await anon.post('/api/auth/login', { username: 'someone' });
    expect(res.status).toBe(400);
    expect(res.body.message).toEqual(expect.any(String));
  });

  test('a deactivated account cannot sign in', async ({ admin, make }) => {
    const sp = await make.salesperson();
    const off = await admin.put(`/api/users/${sp.id}`, { is_active: false });
    expect(off.status).toBe(200);
    const res = await Api.login(sp.username, sp.password);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Account is inactive');
    // Without the password, nothing says the account exists
    const guess = await Api.login(sp.username, `${sp.password}-wrong`);
    expect(guess.status).toBe(401);
    expect(guess.body.message).toBe('Invalid username or password');
  });

  test('a token works for its owner: profile matches the account', async ({ sales, run }) => {
    const res = await sales.get('/api/settings/profile');
    expect(res.status).toBe(200);
    expect(res.body.username).toBe(run.salesperson!.username);
    expect(res.body.role).toBe('salesperson');
  });

  test('change password refuses a wrong current password', async ({ sales }) => {
    const res = await sales.post('/api/settings/change-password', { currentPassword: 'wrong-current-pw', newPassword: 'Another-Pw-1234' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Current password is incorrect');
  });

  test('change password rejects a too-short new password', async ({ sales }) => {
    const res = await sales.post('/api/settings/change-password', { currentPassword: 'x', newPassword: 'short' });
    expect(res.status).toBe(400);
  });

  test('registering a user needs an admin', async ({ sales, anon }) => {
    const body = { username: 'E2E-never', password: 'Passw0rd-123', role: 'salesperson', shift_id: 1 };
    expect((await sales.post('/api/auth/register', body)).status).toBe(403);
    expect((await anon.post('/api/auth/register', body)).status).toBe(403);
  });
});
