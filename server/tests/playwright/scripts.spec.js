'use strict';

/**
 * Startup scripts: lock-previous-dates (auto-lock + propagation) and
 * seed-super-admin (idempotent super-admin bootstrap).
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { SHIFTS, recorder } = require('../helpers/fixtures');

const { test, ctx } = setupSuite();

const RealDate = Date;
/** Runs fn with `new Date()` / `Date.now()` frozen to the given instant. */
const withNow = async (iso, fn) => {
  const fixed = new RealDate(iso).getTime();
  class FrozenDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(fixed); else super(...args); }
    static now() { return fixed; }
  }
  global.Date = FrozenDate;
  try { return await fn(); } finally { global.Date = RealDate; }
};

// ─── lock-previous-dates ──────────────────────────────────────────────────────

test.describe('lock-previous-dates', () => {
  // 14:30 IST on 2025-03-10
  const AFTERNOON_IST = '2025-03-10T09:00:00Z';
  const run = () => require('../../scripts/lock-previous-dates').lockPreviousDates();

  let lockUpserts;
  let invUpserts;
  let audit;
  let batches;

  test.beforeEach(() => {
    const p = ctx.mockPrisma;
    lockUpserts = recorder(async ({ create }) => ({ id: 1, ...create }));
    invUpserts = recorder(async () => ({}));
    audit = recorder();
    batches = [];
    p.inventoryLock.upsert.mockImplementation(lockUpserts);
    p.inventoryLock.findUnique.mockResolvedValue(null);
    p.dailyInventory.upsert.mockImplementation(invUpserts);
    p.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _sum: { night_stock: '9' } }]);
    p.shift.findFirst.mockResolvedValue(SHIFTS.evening);
    p.user.findMany.mockResolvedValue([{ id: 30 }]);
    p.product.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }]);
    p.auditLog.create.mockImplementation(audit);
    p.$transaction.mockImplementation(async (ops, opts) => { batches.push(opts); return Promise.all(ops); });
  });

  const dates = (...ds) => ctx.mockPrisma.dailyInventory.findMany.mockResolvedValue(ds.map((d) => ({ date: new RealDate(d) })));

  test('locks every past unlocked date, propagates opening stock and audits each one', async () => {
    dates('2025-03-07', '2025-03-08');
    await withNow(AFTERNOON_IST, run);

    expect(lockUpserts.calls.map(([a]) => a.where.date.toISOString().slice(0, 10))).toEqual(['2025-03-07', '2025-03-08']);
    expect(lockUpserts.calls[0][0].create).toMatchObject({ is_locked: true, locked_by: null });

    // 2 dates × 2 active products, each written as a system row for the NEXT day
    expect(invUpserts.calls).toHaveLength(4);
    const first = invUpserts.calls[0][0];
    expect(first.create).toMatchObject({ created_by: 1, is_system_row: true, opening_stock: 9 });
    expect(first.create.date.toISOString().slice(0, 10)).toBe('2025-03-08');
    expect(invUpserts.calls[1][0].create.product_id).toBe(2);
    expect(invUpserts.calls[1][0].create.opening_stock).toBe(0); // product 2 had no rows → explicit zero
    expect(batches).toEqual([{ timeout: 30000 }, { timeout: 30000 }]);

    expect(audit.calls).toHaveLength(2);
    expect(audit.calls[0][0].data).toMatchObject({ action: 'AUTO_LOCKED', user_id: 1 });
    expect(JSON.parse(audit.calls[0][0].data.new_values)).toEqual({ date: '2025-03-07', triggered_by: 'server_startup' });
  });

  test('uses only the last shift\'s users for the propagated night stock', async () => {
    const grouped = recorder(async () => []);
    ctx.mockPrisma.dailyInventory.groupBy.mockImplementation(grouped);
    dates('2025-03-07');
    await withNow(AFTERNOON_IST, run);
    expect(grouped.calls[0][0].where.created_by).toEqual({ in: [30] });
    expect(grouped.calls[0][0].where.is_system_row).toBe(false);
  });

  test('skips today, future dates, already-locked dates and manually unlocked dates', async () => {
    dates('2025-03-10', '2025-03-11', '2025-03-05', '2025-03-06', '2025-03-04');
    ctx.mockPrisma.inventoryLock.findUnique.mockImplementation(async ({ where }) => {
      const d = where.date.toISOString().slice(0, 10);
      if (d === '2025-03-05') return { is_locked: true };
      if (d === '2025-03-06') return { is_locked: false, locked_by: 1 }; // admin unlocked on purpose
      return null;
    });
    await withNow(AFTERNOON_IST, run);
    expect(lockUpserts.calls.map(([a]) => a.where.date.toISOString().slice(0, 10))).toEqual(['2025-03-04']);
  });

  test('re-locks a system-unlocked date (locked_by null)', async () => {
    dates('2025-03-05');
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: false, locked_by: null });
    await withNow(AFTERNOON_IST, run);
    expect(lockUpserts.calls).toHaveLength(1);
  });

  test('is idempotent: a second run with everything locked writes nothing', async () => {
    dates('2025-03-05', '2025-03-06');
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: true });
    await withNow(AFTERNOON_IST, run);
    await withNow(AFTERNOON_IST, run);
    expect(lockUpserts.calls).toHaveLength(0);
    expect(invUpserts.calls).toHaveLength(0);
    expect(audit.calls).toHaveLength(0);
  });

  test('does nothing before 1 AM India time', async () => {
    const finder = recorder(async () => []);
    ctx.mockPrisma.dailyInventory.findMany.mockImplementation(finder);
    await withNow('2025-03-09T19:00:00Z', run); // 00:30 IST
    expect(finder.calls).toHaveLength(0);
    expect(lockUpserts.calls).toHaveLength(0);
  });

  test('propagation without a last shift falls back to all non-system rows', async () => {
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(null);
    const grouped = recorder(async () => []);
    ctx.mockPrisma.dailyInventory.groupBy.mockImplementation(grouped);
    dates('2025-03-07');
    await withNow(AFTERNOON_IST, run);
    expect(grouped.calls[0][0].where.created_by).toBeUndefined();
  });

  test('swallows database errors instead of crashing the server', async () => {
    ctx.mockPrisma.dailyInventory.findMany.mockRejectedValue(new Error('db down'));
    await expect(withNow(AFTERNOON_IST, run)).resolves.toBeUndefined();
  });
});

// ─── seed-super-admin ─────────────────────────────────────────────────────────

test.describe('seed-super-admin', () => {
  const ENV_KEYS = ['SUPER_ADMIN_USERNAME', 'SUPER_ADMIN_PASSWORD', 'ROOT_SUPER_ADMIN_USERNAME', 'ROOT_SUPER_ADMIN_PASSWORD'];
  const savedEnv = {};
  let db;
  let exits;
  const realExit = process.exit;
  const prismaClientPath = () => require.resolve('@prisma/client');
  let savedClient;
  const scriptPath = () => require.resolve('../../scripts/seed-super-admin');

  test.beforeEach(() => {
    ENV_KEYS.forEach((k) => { savedEnv[k] = process.env[k]; });
    process.env.ROOT_SUPER_ADMIN_USERNAME = 'root';
    process.env.ROOT_SUPER_ADMIN_PASSWORD = 'S3cretPass!';
    process.env.SUPER_ADMIN_USERNAME = 'boss';
    process.env.SUPER_ADMIN_PASSWORD = 'AdminPass!1';

    exits = [];
    process.exit = (code) => { exits.push(code); throw new Error(`process.exit(${code})`); };

    db = {
      findUnique: recorder(async () => null),
      create: recorder(async () => ({})),
      update: recorder(async () => ({})),
      disconnect: recorder(async () => {}),
    };
    savedClient = require.cache[prismaClientPath()];
    require.cache[prismaClientPath()] = {
      id: prismaClientPath(), filename: prismaClientPath(), loaded: true, children: [], parent: null,
      exports: {
        PrismaClient: class {
          constructor() {
            this.user = { findUnique: db.findUnique, create: db.create, update: db.update };
            this.$disconnect = db.disconnect;
          }
        },
      },
    };
    delete require.cache[scriptPath()];
  });

  test.afterEach(() => {
    process.exit = realExit;
    ENV_KEYS.forEach((k) => { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; });
    if (savedClient) require.cache[prismaClientPath()] = savedClient; else delete require.cache[prismaClientPath()];
    delete require.cache[scriptPath()];
  });

  const seed = () => require('../../scripts/seed-super-admin').seedSuperAdmin();

  const useFindUnique = (fn) => {
    db.findUnique = recorder(fn);
    require.cache[prismaClientPath()].exports.PrismaClient = class {
      constructor() { this.user = { findUnique: db.findUnique, create: db.create, update: db.update }; this.$disconnect = db.disconnect; }
    };
    delete require.cache[scriptPath()];
  };

  test('creates the super admin and a plain admin with bcrypt-hashed passwords when none exist', async () => {
    const hashed = [];
    ctx.mockBcrypt.hash = async (pw, rounds) => { hashed.push([pw, rounds]); return `HASH:${pw}`; };
    await seed();

    expect(hashed).toEqual([['S3cretPass!', 10], ['AdminPass!1', 10]]);
    expect(db.create.calls[0][0].data).toEqual({
      username: 'root', password_hash: 'HASH:S3cretPass!', role: 'admin', is_super_admin: true, is_active: true,
    });
    expect(db.create.calls[1][0].data).toEqual({
      username: 'boss', password_hash: 'HASH:AdminPass!1', role: 'admin', is_super_admin: false, is_active: true,
    });
    expect(db.update.calls).toHaveLength(0);
    expect(JSON.stringify(db.create.calls)).not.toContain('"S3cretPass!"');
    expect(db.disconnect.calls).toHaveLength(1);
  });

  test('re-running is idempotent: re-asserts super admin and demotes the legacy account to admin only', async () => {
    useFindUnique(async () => ({ id: 1 }));
    ctx.mockBcrypt.hash = async () => 'HASH2';

    await seed();
    expect(db.create.calls).toHaveLength(0);
    expect(db.update.calls.map((c) => c[0])).toEqual([
      { where: { username: 'root' }, data: { password_hash: 'HASH2', role: 'admin', is_super_admin: true, is_active: true } },
      { where: { username: 'boss' }, data: { password_hash: 'HASH2', role: 'admin', is_super_admin: false, is_active: true } },
    ]);
  });

  for (const key of ['ROOT_SUPER_ADMIN_USERNAME', 'ROOT_SUPER_ADMIN_PASSWORD', 'SUPER_ADMIN_USERNAME', 'SUPER_ADMIN_PASSWORD']) {
    test(`exits with code 1 and touches no data when ${key} is missing`, async () => {
      delete process.env[key];
      await expect(seed()).rejects.toThrow('process.exit(1)');
      expect(exits[0]).toBe(1);
      expect(db.create.calls).toHaveLength(0);
      expect(db.update.calls).toHaveLength(0);
      expect(db.disconnect.calls).toHaveLength(1);
    });
  }

  test('refuses to run when both env pairs name the same account', async () => {
    process.env.SUPER_ADMIN_USERNAME = 'root';
    await expect(seed()).rejects.toThrow('process.exit(1)');
    expect(db.create.calls).toHaveLength(0);
    expect(db.update.calls).toHaveLength(0);
  });

  test('does not demote the legacy account if seeding the super admin fails', async () => {
    useFindUnique(async ({ where }) => { if (where.username === 'root') throw new Error('db down'); return { id: 2 }; });
    await expect(seed()).rejects.toThrow('process.exit(1)');
    expect(db.update.calls).toHaveLength(0);
  });

  test('exits with code 1 on database failure and still disconnects', async () => {
    db.findUnique = recorder(async () => { throw new Error('db down'); });
    require.cache[prismaClientPath()].exports.PrismaClient = class {
      constructor() { this.user = { findUnique: db.findUnique, create: db.create, update: db.update }; this.$disconnect = db.disconnect; }
    };
    delete require.cache[scriptPath()];
    await expect(seed()).rejects.toThrow('process.exit(1)');
    expect(exits).toContain(1);
    expect(db.disconnect.calls).toHaveLength(1);
  });
});
