import { test, expect } from '../src/fixtures';

const claims = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());

// These reuse the sign-in global-setup already made for the throwaway salesperson: login is limited to 20 per hour.
test.describe('Sign-in and sign-out', () => {
  test('a session sets an httpOnly cookie and a two-hour token with the role in it', async ({ run }) => {
    test.skip(!run.salesLogin, 'E2E admin credentials are not configured');
    const { body, setCookie } = run.salesLogin!;
    expect(body).toMatchObject({ id: run.salesperson!.id, username: run.salesperson!.username, role: 'salesperson', isSuperAdmin: false });
    expect(body.shift).toEqual(expect.objectContaining({ id: run.salesperson!.shiftId, name: expect.any(String), is_last_shift: expect.any(Boolean) }));
    expect(JSON.stringify(body)).not.toMatch(/password|hash/i);
    expect(setCookie).toMatch(/^token=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    const token = claims(body.accessToken);
    expect(token).toMatchObject({ id: run.salesperson!.id, role: 'salesperson', isSuperAdmin: false });
    expect(token.exp - token.iat).toBe(7200);
  });

  test('signing in and out is audited', async ({ superAdmin, sales, run }) => {
    const rows = async (action: string) =>
      ((await superAdmin.get(`/api/audit-logs?action=${action}&userId=${run.salesperson!.id}&limit=10`)).body.data as any[]).length;
    expect(await rows('LOGIN')).toBeGreaterThanOrEqual(1);
    const before = await rows('LOGOUT');
    const out = await sales.post('/api/auth/logout');
    expect(out.status).toBe(200);
    expect(out.body.message).toBe('Logged out successfully');
    expect(out.headers['set-cookie'] ?? '').toMatch(/^token=;/);
    expect(await rows('LOGOUT')).toBe(before + 1);
  });
});
