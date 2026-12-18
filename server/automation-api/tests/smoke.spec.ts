import { test, expect } from '../src/fixtures';
import { env } from '../src/env';

// @smoke = read-only and needs no credentials, so it is safe against production. Never write data in a @smoke test.
test.describe('Backend health and edge @smoke', () => {
  test('GET /health reports a healthy backend on the expected commit @smoke', async ({ anon }) => {
    const res = await anon.get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.version).toBeTruthy();
    // The pipeline passes the commit it is verifying; wait-for-backend.sh already decided the build is that commit
    // (or one with identical server/ code).
    if (env.expectedCommit) expect(res.body.commit).toBe(env.expectedCommit);
  });

  test('health does not leak secrets or internals @smoke', async ({ anon }) => {
    const res = await anon.get('/health');
    const text = JSON.stringify(res.body).toLowerCase();
    for (const word of ['password', 'secret', 'database_url', 'postgres', 'stack']) expect(text).not.toContain(word);
  });

  test('a protected route refuses a request with no token @smoke', async ({ anon }) => {
    const res = await anon.get('/api/products');
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('No token provided!');
  });

  test('a protected route refuses a malformed token @smoke', async ({ anon }) => {
    const res = await anon.get('/api/products', { Authorization: 'Bearer abc.def.ghi' });
    expect(res.status).toBe(401);
  });

  test('browser security headers are present @smoke', async ({ anon }) => {
    const res = await anon.get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeTruthy();
    expect(res.headers['strict-transport-security']).toBeTruthy();
    expect(res.headers['content-security-policy']).toBeTruthy();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('login is not enumerable: unknown user and wrong password look the same @smoke', async ({ anon }) => {
    const res = await anon.post('/api/auth/login', { username: 'no-such-user-e2e', password: 'Not-a-password-1' });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid username or password');
  });
});
