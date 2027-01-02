'use strict';

/**
 * MFA API Tests
 *
 * Covers: login pausing for MFA, POST /api/auth/mfa/{verify,setup-required,confirm-required},
 *         self-service /api/mfa/*, PUT /api/users/:id/mfa-required, the pending-token guard,
 *         and the mfaCrypto / mfaService helpers.
 */

const { expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const otplib = require('otplib');
const { setupSuite } = require('../helpers/test-setup');
const mfaCrypto = require('../../utils/mfaCrypto');
const mfaService = require('../../services/mfaService');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken } = setupSuite();

const SECRET = 'test-secret-for-ci';
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const pendingToken = (id = 10, opts = {}) =>
  jwt.sign({ mfaUserId: id, mfaPending: true }, SECRET, { expiresIn: 300, ...opts });

const totpSecret = otplib.generateSecret();
// mockFn has no call recording — capture user.update / auditLog.create args by hand.
const captureCalls = (fn, ret) => {
  const calls = [];
  fn.mockImplementation(async (arg) => { calls.push(arg); return ret; });
  return calls;
};

const validCode = () => otplib.generate({ secret: totpSecret });

const baseUser = (over = {}) => ({
  id: 10,
  username: 'alice',
  password_hash: 'hashed',
  role: 'admin',
  is_active: true,
  is_super_admin: false,
  mobile: '9999999999',
  shift: null,
  mfa_enabled: false,
  mfa_required: false,
  mfa_secret: null,
  mfa_backup_codes: [],
  ...over,
});

// ─── login ────────────────────────────────────────────────────────────────────

test.describe('POST /api/auth/login with MFA', () => {
  test('enrolled admin gets mfaVerifyRequired and NO session', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_enabled: true, mfa_secret: mfaCrypto.encrypt(totpSecret) }));
    ctx.mockBcrypt.compare = async () => true;

    const res = await request.post('/api/auth/login', { data: { username: 'alice', password: 'pw' } });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.mfaVerifyRequired).toBe(true);
    expect(body.mfaToken).toBeTruthy();
    expect(body.accessToken).toBeUndefined();
    expect(res.headers()['set-cookie']).toBeUndefined();
  });

  test('admin with mfa_required but not enrolled gets mfaSetupRequired', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_required: true }));
    ctx.mockBcrypt.compare = async () => true;

    const res = await request.post('/api/auth/login', { data: { username: 'alice', password: 'pw' } });
    const body = await res.json();
    expect(body.mfaSetupRequired).toBe(true);
    expect(body.accessToken).toBeUndefined();
  });

  test('a wrong password never reaches the MFA step', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_enabled: true }));
    ctx.mockBcrypt.compare = async () => false;

    const res = await request.post('/api/auth/login', { data: { username: 'alice', password: 'bad' } });
    expect(res.status()).toBe(401);
  });

  test('a salesperson is never put through MFA', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ role: 'salesperson', mfa_enabled: true }));
    ctx.mockBcrypt.compare = async () => true;

    const res = await request.post('/api/auth/login', { data: { username: 'alice', password: 'pw' } });
    const body = await res.json();
    expect(body.accessToken).toBeTruthy();
    expect(body.mfaVerifyRequired).toBeUndefined();
  });
});

// ─── pending token guard ──────────────────────────────────────────────────────

test.describe('pending MFA token', () => {
  test('is rejected by verifyToken on ordinary routes', async ({ request }) => {
    const res = await request.get('/api/shifts', { headers: bearer(pendingToken()) });
    expect(res.status()).toBe(401);
  });
});

// ─── POST /api/auth/mfa/verify ────────────────────────────────────────────────

test.describe('POST /api/auth/mfa/verify', () => {
  test('401 when the password changed after the password step', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_enabled: true, token_version: 1 }));
    const res = await request.post('/api/auth/mfa/verify', { data: { mfaToken: pendingToken(), code: '123456' } });
    expect(res.status()).toBe(401);
    expect((await res.json()).message).toContain('no longer valid');
  });

  const enrolled = () => baseUser({ mfa_enabled: true, mfa_secret: mfaCrypto.encrypt(totpSecret), mfa_backup_codes: ['hash-a', 'hash-b'] });

  test('400 on missing fields', async ({ request }) => {
    const res = await request.post('/api/auth/mfa/verify', { data: {} });
    expect(res.status()).toBe(400);
  });

  test('401 on a garbage token', async ({ request }) => {
    const res = await request.post('/api/auth/mfa/verify', { data: { mfaToken: 'nope', code: '123456' } });
    expect(res.status()).toBe(401);
  });

  test('401 when the token is a normal session token (not pending)', async ({ request }) => {
    const res = await request.post('/api/auth/mfa/verify', { data: { mfaToken: makeAdminToken(), code: '123456' } });
    expect(res.status()).toBe(401);
  });

  test('401 when the user is gone, inactive or no longer enrolled', async ({ request }) => {
    for (const row of [null, baseUser({ is_active: false, mfa_enabled: true }), baseUser({ mfa_enabled: false }), baseUser({ role: 'salesperson', mfa_enabled: true })]) {
      ctx.mockPrisma.user.findUnique.mockResolvedValue(row);
      const res = await request.post('/api/auth/mfa/verify', { data: { mfaToken: pendingToken(), code: '123456' } });
      expect(res.status()).toBe(401);
    }
  });

  test('a valid TOTP code issues the session', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(enrolled());
    const res = await request.post('/api/auth/mfa/verify', { data: { mfaToken: pendingToken(), code: await validCode() } });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.accessToken).toBeTruthy();
    expect(body.role).toBe('admin');
  });

  test('a wrong code is 401 and writes a failure audit row', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(enrolled());
    ctx.mockBcrypt.compare = async () => false;
    const audits = captureCalls(ctx.mockPrisma.auditLog.create, {});
    const res = await request.post('/api/auth/mfa/verify', { data: { mfaToken: pendingToken(), code: '000000' } });
    expect(res.status()).toBe(401);
    expect((await res.json()).message).toMatch(/invalid authentication code/i);
    expect(audits[0].data).toMatchObject({ action: 'MFA_FAILED', user_id: 10 });
  });

  test('a backup code logs in and is consumed', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(enrolled());
    ctx.mockBcrypt.compare = async (plain, hash) => plain === 'ABCDE-12345' && hash === 'hash-a';
    const updates = captureCalls(ctx.mockPrisma.user.updateMany, { count: 1 });
    const res = await request.post('/api/auth/mfa/verify', { data: { mfaToken: pendingToken(), code: 'abcde-12345' } });
    expect(res.status()).toBe(200);
    // Only matches while the stored list is still the one that was checked
    expect(updates).toEqual([{ where: { id: 10, mfa_backup_codes: { equals: ['hash-a', 'hash-b'] } }, data: { mfa_backup_codes: ['hash-b'] } }]);
  });

  test('a backup code another request has just used is refused', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(enrolled());
    ctx.mockBcrypt.compare = async (plain, hash) => plain === 'ABCDE-12345' && hash === 'hash-a';
    ctx.mockPrisma.user.updateMany.mockResolvedValue({ count: 0 });
    const res = await request.post('/api/auth/mfa/verify', { data: { mfaToken: pendingToken(), code: 'abcde-12345' } });
    expect(res.status()).toBe(401);
    expect((await res.json()).accessToken).toBeUndefined();
  });
});

// ─── forced enrollment ────────────────────────────────────────────────────────

test.describe('forced enrollment (setup-required / confirm-required)', () => {
  test('setup-required returns a QR code and stores an encrypted secret', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_required: true }));
    const updates = captureCalls(ctx.mockPrisma.user.update, {});

    const res = await request.post('/api/auth/mfa/setup-required', { data: { mfaToken: pendingToken() } });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(body.otpauth).toMatch(/^otpauth:\/\/totp\//);
    const stored = updates[0].data.mfa_secret;
    expect(stored.split(':')).toHaveLength(3);
    expect(stored).not.toContain(body.otpauth.split('secret=')[1].split('&')[0]);
  });

  test('setup-required refuses an account that is not required / already enrolled', async ({ request }) => {
    for (const row of [baseUser(), baseUser({ mfa_required: true, mfa_enabled: true })]) {
      ctx.mockPrisma.user.findUnique.mockResolvedValue(row);
      const res = await request.post('/api/auth/mfa/setup-required', { data: { mfaToken: pendingToken() } });
      expect(res.status()).toBe(401);
    }
  });

  test('confirm-required with a valid code enables MFA, returns backup codes and a session', async ({ request }) => {
    const row = baseUser({ mfa_required: true, mfa_secret: mfaCrypto.encrypt(totpSecret) });
    ctx.mockPrisma.user.findUnique.mockResolvedValue(row);
    const updates = captureCalls(ctx.mockPrisma.user.update, { ...row, mfa_enabled: true });

    const res = await request.post('/api/auth/mfa/confirm-required', { data: { mfaToken: pendingToken(), code: await validCode() } });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.accessToken).toBeTruthy();
    expect(body.backupCodes).toHaveLength(8);
    expect(updates[0].data.mfa_enabled).toBe(true);
    expect(updates[0].data.mfa_backup_codes).toHaveLength(8);
  });

  test('confirm-required with a wrong code is 400', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_required: true, mfa_secret: mfaCrypto.encrypt(totpSecret) }));
    const res = await request.post('/api/auth/mfa/confirm-required', { data: { mfaToken: pendingToken(), code: '000000' } });
    expect(res.status()).toBe(400);
  });

  test('confirm-required rejects when setup was never started / non-numeric code', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_required: true }));
    expect((await request.post('/api/auth/mfa/confirm-required', { data: { mfaToken: pendingToken(), code: '123456' } })).status()).toBe(401);
    expect((await request.post('/api/auth/mfa/confirm-required', { data: { mfaToken: pendingToken(), code: 'abcdef' } })).status()).toBe(400);
  });
});

// ─── self-service /api/mfa ────────────────────────────────────────────────────

test.describe('self-service /api/mfa', () => {
  const h = () => bearer(makeSuperAdminToken());

  test('status reflects mfa_enabled; 404 for a missing user', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ mfa_enabled: true });
    expect(await (await request.get('/api/mfa/status', { headers: h() })).json()).toEqual({ mfaEnabled: true });
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    expect((await request.get('/api/mfa/status', { headers: h() })).status()).toBe(404);
  });

  test('regular admin and salesperson are 403', async ({ request }) => {
    expect((await request.get('/api/mfa/status', { headers: bearer(makeAdminToken()) })).status()).toBe(403);
    expect((await request.get('/api/mfa/status', { headers: bearer(makeSalespersonToken()) })).status()).toBe(403);
  });

  test('setup returns a QR and stores an encrypted secret', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ id: 1 }));
    ctx.mockPrisma.user.update.mockResolvedValue({});
    const res = await request.post('/api/mfa/setup', { headers: h() });
    expect(res.status()).toBe(200);
    expect((await res.json()).qrCodeDataUrl).toMatch(/^data:image\/png/);
  });

  test('setup is refused when already enabled or user missing', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_enabled: true }));
    expect((await request.post('/api/mfa/setup', { headers: h() })).status()).toBe(400);
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    expect((await request.post('/api/mfa/setup', { headers: h() })).status()).toBe(404);
  });

  test('confirm enables MFA with a valid code and returns backup codes once', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ id: 1, mfa_secret: mfaCrypto.encrypt(totpSecret) }));
    ctx.mockPrisma.user.update.mockResolvedValue({});
    const res = await request.post('/api/mfa/confirm', { headers: h(), data: { code: await validCode() } });
    expect(res.status()).toBe(200);
    expect((await res.json()).backupCodes).toHaveLength(8);
  });

  test('confirm guards: bad body, no setup, already enabled, wrong code, missing user', async ({ request }) => {
    expect((await request.post('/api/mfa/confirm', { headers: h(), data: { code: 'x' } })).status()).toBe(400);

    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser());
    expect((await request.post('/api/mfa/confirm', { headers: h(), data: { code: '123456' } })).status()).toBe(400);

    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_enabled: true, mfa_secret: 'x' }));
    expect((await request.post('/api/mfa/confirm', { headers: h(), data: { code: '123456' } })).status()).toBe(400);

    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_secret: mfaCrypto.encrypt(totpSecret) }));
    expect((await request.post('/api/mfa/confirm', { headers: h(), data: { code: '000000' } })).status()).toBe(400);

    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    expect((await request.post('/api/mfa/confirm', { headers: h(), data: { code: '123456' } })).status()).toBe(404);
  });

  test('disable requires the right password and wipes MFA state', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_enabled: true }));
    const updates = captureCalls(ctx.mockPrisma.user.update, {});

    ctx.mockBcrypt.compare = async () => false;
    expect((await request.post('/api/mfa/disable', { headers: h(), data: { password: 'bad' } })).status()).toBe(400); // not 401, which would sign them out

    ctx.mockBcrypt.compare = async () => true;
    const res = await request.post('/api/mfa/disable', { headers: h(), data: { password: 'good' } });
    expect(res.status()).toBe(200);
    expect(updates).toHaveLength(1); // the wrong-password attempt wrote nothing
    expect(updates[0].data).toEqual({ mfa_enabled: false, mfa_secret: null, mfa_backup_codes: [] });
  });

  test('disable validates body and 404s a missing user', async ({ request }) => {
    expect((await request.post('/api/mfa/disable', { headers: h(), data: {} })).status()).toBe(400);
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    expect((await request.post('/api/mfa/disable', { headers: h(), data: { password: 'x' } })).status()).toBe(404);
  });
});

// ─── PUT /api/users/:id/mfa-required ──────────────────────────────────────────

test.describe('PUT /api/users/:id/mfa-required', () => {
  const h = () => bearer(makeSuperAdminToken()); // id 1

  test('requiring sets only the policy flag', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser());
    const updates = captureCalls(ctx.mockPrisma.user.update, { id: 10, username: 'alice', mfa_enabled: false, mfa_required: true });
    const res = await request.put('/api/users/10/mfa-required', { headers: h(), data: { required: true } });
    expect(res.status()).toBe(200);
    expect(updates[0].data).toEqual({ mfa_required: true });
  });

  test('lifting also wipes the enrollment', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ mfa_required: true, mfa_enabled: true }));
    const updates = captureCalls(ctx.mockPrisma.user.update, { id: 10, username: 'alice' });
    const res = await request.put('/api/users/10/mfa-required', { headers: h(), data: { required: false } });
    expect(res.status()).toBe(200);
    expect(updates[0].data).toEqual({
      mfa_required: false, mfa_enabled: false, mfa_secret: null, mfa_backup_codes: [],
    });
  });

  test('guards: bad id, bad body, self, missing, non-admin target', async ({ request }) => {
    expect((await request.put('/api/users/abc/mfa-required', { headers: h(), data: { required: true } })).status()).toBe(400);
    expect((await request.put('/api/users/10/mfa-required', { headers: h(), data: { required: 'yes' } })).status()).toBe(400);
    expect((await request.put('/api/users/1/mfa-required', { headers: h(), data: { required: true } })).status()).toBe(400);

    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    expect((await request.put('/api/users/10/mfa-required', { headers: h(), data: { required: true } })).status()).toBe(404);

    ctx.mockPrisma.user.findUnique.mockResolvedValue(baseUser({ role: 'salesperson' }));
    expect((await request.put('/api/users/10/mfa-required', { headers: h(), data: { required: true } })).status()).toBe(400);
  });
});

// ─── demotion clears MFA ──────────────────────────────────────────────────────

test('demoting an admin to salesperson wipes their MFA state', async ({ request }) => {
  ctx.mockPrisma.user.findUnique.mockResolvedValue({ is_super_admin: false, role: 'admin', username: 'alice', mobile: null, shift_id: null, is_active: true });
  ctx.mockPrisma.user.findFirst.mockResolvedValue(null);
  const updates = captureCalls(ctx.mockPrisma.user.update, { id: 10, username: 'alice', role: 'salesperson' });

  const res = await request.put('/api/users/10', { headers: bearer(makeSuperAdminToken()), data: { role: 'salesperson' } });
  expect(res.status()).toBe(200);
  expect(updates[0].data).toMatchObject({
    mfa_enabled: false, mfa_required: false, mfa_secret: null, mfa_backup_codes: [],
  });
});

// ─── helpers ──────────────────────────────────────────────────────────────────

test.describe('mfaCrypto / mfaService', () => {
  test('encrypt/decrypt round-trips and rejects tampering or malformed input', () => {
    const enc = mfaCrypto.encrypt('hello');
    expect(mfaCrypto.decrypt(enc)).toBe('hello');
    expect(mfaCrypto.encrypt('hello')).not.toBe(enc); // random IV
    const [iv, tag, ct] = enc.split(':');
    expect(() => mfaCrypto.decrypt([iv, tag, ct.replace(/^./, ct[0] === 'a' ? 'b' : 'a')].join(':'))).toThrow();
    expect(() => mfaCrypto.decrypt('garbage')).toThrow(/Malformed/);
  });

  test('generateBackupCodes produces unique XXXXX-XXXXX codes', () => {
    const codes = mfaService.generateBackupCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    codes.forEach((c) => expect(c).toMatch(/^[0-9A-F]{5}-[0-9A-F]{5}$/));
  });

  test('verifyEnrollmentCode / verifyLoginCode reject malformed input and unknown codes', async () => {
    expect(await mfaService.verifyEnrollmentCode(totpSecret, 'abc')).toBe(false);
    expect(await mfaService.verifyEnrollmentCode(totpSecret, null)).toBe(false);
    expect(await mfaService.verifyEnrollmentCode(totpSecret, await validCode())).toBe(true);
    expect(await mfaService.verifyLoginCode({ mfa_secret: null, mfa_backup_codes: undefined }, '123456')).toEqual({ ok: false });
  });
});
