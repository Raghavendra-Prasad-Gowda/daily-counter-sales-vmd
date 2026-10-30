'use strict';

/**
 * Shared test setup helpers.
 *
 * Every spec file previously repeated the same ~50 lines of boilerplate:
 *   - JWT_SECRET / NODE_ENV env setup
 *   - makeAdminToken / makeSalespersonToken / makeSuperAdminToken token factories
 *   - mockBcrypt object
 *   - Playwright test fixture that creates a fresh APIRequestContext per test
 *   - beforeAll / afterAll / beforeEach lifecycle hooks
 *
 * Call setupSuite() once at the top of each spec file:
 *
 *   const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();
 *
 * Then use ctx.mockPrisma and ctx.mockBcrypt inside test callbacks
 * (they are populated before any test runs).
 */

process.env.JWT_SECRET = 'test-secret-for-ci';
process.env.NODE_ENV = 'test';

const { test: base } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const { createMockPrisma } = require('./create-mock-prisma');
const { createTestServer } = require('./create-test-server');

const SECRET = 'test-secret-for-ci';

/** Returns a signed JWT for an admin user (id=1, isSuperAdmin=false). */
const makeAdminToken = () =>
  jwt.sign({ id: 1, role: 'admin', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

/** Returns a signed JWT for a super-admin user (id=1, isSuperAdmin=true). */
const makeSuperAdminToken = () =>
  jwt.sign({ id: 1, role: 'admin', isSuperAdmin: true }, SECRET, { expiresIn: '1h' });

/** Returns a signed JWT for a salesperson user (id=2). */
const makeSalespersonToken = () =>
  jwt.sign({ id: 2, role: 'salesperson', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

/** Returns a signed JWT for an arbitrary user (for multi-user scenarios). */
const makeToken = (id, role = 'salesperson', isSuperAdmin = false) =>
  jwt.sign({ id, role, isSuperAdmin }, SECRET, { expiresIn: '1h' });

/**
 * Sets up a complete test suite.
 *
 * Returns:
 *   - test      — Playwright test object extended with a per-test request context
 *   - ctx       — Container whose .mockPrisma and .mockBcrypt are populated before tests run
 *   - makeAdminToken / makeSuperAdminToken / makeSalespersonToken — JWT helpers
 *
 * @param {object} [bcryptDefaults]  Override default mockBcrypt behaviour:
 *   { hash: async () => '...', compare: async () => true/false }
 * @param {object} [options]
 * @param {object} [options.env]  Env vars to set for this suite only (applied before the app loads, restored after)
 */
function setupSuite(bcryptDefaults = {}, options = {}) {
  const suiteEnv = options.env || {};
  const savedEnv = {};
  let serverBaseURL;
  let stopServer;

  // ctx is populated in beforeAll and accessed inside test callbacks.
  // It is safe to reference ctx.mockPrisma inside tests because those run
  // after beforeAll has set the value.
  const ctx = {
    mockPrisma: /** @type {ReturnType<import('./create-mock-prisma').createMockPrisma>|null} */ (null),
    mockBcrypt: {
      hash: bcryptDefaults.hash ?? (async () => 'hashed_password'),
      compare: bcryptDefaults.compare ?? (async () => false),
    },
  };

  const defaultHash = bcryptDefaults.hash ?? (async () => 'hashed_password');
  const defaultCompare = bcryptDefaults.compare ?? (async () => false);

  const test = base.extend({
    request: async ({ playwright }, use) => {
      const reqCtx = await playwright.request.newContext({ baseURL: serverBaseURL });
      await use(reqCtx);
      await reqCtx.dispose();
    },
  });

  test.beforeAll(async () => {
    // Per-suite env vars must be in place BEFORE the app modules load (some are read at require time)
    Object.entries(suiteEnv).forEach(([k, v]) => { savedEnv[k] = process.env[k]; process.env[k] = v; });
    ctx.mockPrisma = createMockPrisma();
    ({ baseURL: serverBaseURL, stop: stopServer } = await createTestServer(
      ctx.mockPrisma,
      ctx.mockBcrypt,
    ));
  });

  test.afterAll(async () => {
    await stopServer();
    Object.keys(suiteEnv).forEach((k) => {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    });
  });

  test.beforeEach(() => {
    ctx.mockPrisma.reset();
    // A token that claims super admin is re-checked against the database on every request;
    // by default the database agrees. Tests of a demoted super admin override this.
    ctx.mockPrisma.user.count.mockResolvedValue(1);
    // Restore bcrypt to defaults before each test so individual tests can override
    ctx.mockBcrypt.hash = defaultHash;
    ctx.mockBcrypt.compare = defaultCompare;
  });

  return {
    test,
    ctx,
    makeAdminToken,
    makeSuperAdminToken,
    makeSalespersonToken,
    makeToken,
  };
}

module.exports = { setupSuite, makeAdminToken, makeSuperAdminToken, makeSalespersonToken, makeToken };
