'use strict';

/**
 * In-memory fake database for behavioural API tests.
 *
 * Wires the mock Prisma client (see create-mock-prisma.js) onto plain arrays so
 * controllers run their real logic end to end: stock flow between shifts, lock
 * and propagation, reports and aggregations. It implements only the Prisma
 * features the controllers use (equality / in / gte / lte filters, relation
 * filters, groupBy _sum/_max, upsert on composite keys, include for known
 * relations). Add to it as controllers start using more.
 */

const isPlainObject = (v) => v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v);
const valueOf = (v) => (v instanceof Date ? v.getTime() : v);

const matches = (row, where = {}) =>
  Object.entries(where).every(([key, cond]) => {
    if (key === 'NOT') return !matches(row, cond);
    const val = row[key];
    if (cond instanceof Date) return val instanceof Date && val.getTime() === cond.getTime();
    if (isPlainObject(cond)) {
      if ('in' in cond) return cond.in.map(valueOf).includes(valueOf(val));
      if ('gte' in cond || 'lte' in cond || 'lt' in cond || 'gt' in cond) {
        const v = valueOf(val);
        return (!('gte' in cond) || v >= valueOf(cond.gte))
          && (!('lte' in cond) || v <= valueOf(cond.lte))
          && (!('gt' in cond) || v > valueOf(cond.gt))
          && (!('lt' in cond) || v < valueOf(cond.lt));
      }
      if ('equals' in cond) return String(val).toLowerCase() === String(cond.equals).toLowerCase();
      if ('contains' in cond) return String(val).toLowerCase().includes(String(cond.contains).toLowerCase());
      return val ? matches(val, cond) : false; // relation filter
    }
    return val === cond;
  });

const numeric = (v) => (v === null || v === undefined ? null : Number(v));

function installFakeDb(mock, seed = {}) {
  const db = {
    shifts: [], users: [], products: [], categories: [], rates: [],
    inventory: [], shiftLocks: [], dayLocks: [], auditLogs: [],
    ...seed,
  };
  let nextId = { inventory: 1000, shiftLock: 1, dayLock: 1, audit: 1 };

  const withIncludes = (table, row, include) => {
    if (!include) return { ...row };
    const out = { ...row };
    if (table === 'inventory') {
      if (include.product) {
        const product = db.products.find((p) => p.id === row.product_id);
        out.product = product && include.product.include?.category
          ? { ...product, category: db.categories.find((c) => c.id === product.category_id) || null }
          : product;
      }
      if (include.user) {
        const user = db.users.find((u) => u.id === row.created_by);
        out.user = user && include.user.include?.shift
          ? { ...user, shift: db.shifts.find((s) => s.id === user.shift_id) || null }
          : user;
      }
    }
    if (table === 'shiftLocks' && include.locker) {
      const u = db.users.find((x) => x.id === row.locked_by);
      out.locker = u ? { id: u.id, username: u.username } : null;
    }
    if (table === 'users' && include.shift) {
      out.shift = db.shifts.find((s) => s.id === row.shift_id) || null;
    }
    if (table === 'products' && include.category) {
      out.category = db.categories.find((c) => c.id === row.category_id) || null;
    }
    return out;
  };

  // Relation filters (e.g. product: { is_active: true }) need the related row attached.
  const forMatching = (table, r) => (table === 'inventory' ? { ...r, product: db.products.find((p) => p.id === r.product_id) } : r);

  const find = (table, args = {}) => {
    let rows = db[table].filter((r) => matches(forMatching(table, r), args.where));
    if (args.orderBy) {
      const orders = Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy];
      rows = [...rows].sort((a, b) => {
        for (const o of orders) {
          const [k, dir] = Object.entries(o)[0];
          if (typeof dir !== 'string') continue; // nested relation ordering is ignored
          if (a[k] < b[k]) return dir === 'asc' ? -1 : 1;
          if (a[k] > b[k]) return dir === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }
    return rows.map((r) => withIncludes(table, r, args.include));
  };

  const groupBy = (table, { by, where, _sum, _max }) => {
    const groups = new Map();
    db[table].filter((r) => matches(forMatching(table, r), where)).forEach((r) => {
      const key = by.map((k) => r[k]).join('|');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    });
    return [...groups.values()].map((rows) => {
      const out = {};
      by.forEach((k) => { out[k] = rows[0][k]; });
      if (_sum) {
        out._sum = {};
        Object.keys(_sum).forEach((f) => { out._sum[f] = rows.reduce((a, r) => a + (numeric(r[f]) || 0), 0); });
      }
      if (_max) {
        out._max = {};
        Object.keys(_max).forEach((f) => {
          const vals = rows.map((r) => numeric(r[f])).filter((v) => v !== null);
          out._max[f] = vals.length ? Math.max(...vals) : null;
        });
      }
      return out;
    });
  };

  // ── shift / user / product / rates ────────────────────────────────────────
  mock.shift.findMany.mockImplementation(async (a) => find('shifts', a));
  mock.shift.findFirst.mockImplementation(async (a) => find('shifts', a)[0] || null);
  mock.shift.findUnique.mockImplementation(async (a) => find('shifts', a)[0] || null);
  mock.user.findUnique.mockImplementation(async (a) => find('users', a)[0] || null);
  mock.user.findFirst.mockImplementation(async (a) => find('users', a)[0] || null);
  mock.user.findMany.mockImplementation(async (a) => find('users', a));
  // Used by verifyToken to re-check a token's super-admin claim: a row that does not state
  // is_super_admin is treated as agreeing with the token.
  mock.user.count.mockImplementation(async ({ where: { is_super_admin: wanted, ...rest } = {} } = {}) =>
    find('users', { where: rest }).filter((u) => u.is_super_admin === undefined || u.is_super_admin === wanted).length);
  mock.product.findMany.mockImplementation(async (a) => find('products', a));
  mock.product.findUnique.mockImplementation(async (a) => find('products', a)[0] || null);
  mock.rateSheet.findMany.mockImplementation(async (a) => find('rates', a));

  // ── daily inventory ───────────────────────────────────────────────────────
  mock.dailyInventory.findMany.mockImplementation(async (a) => find('inventory', a));
  mock.dailyInventory.groupBy.mockImplementation(async (a) => groupBy('inventory', a));
  mock.dailyInventory.updateMany.mockImplementation(async ({ where, data }) => {
    const rows = db.inventory.filter((r) => matches(r, where));
    rows.forEach((r) => Object.assign(r, data));
    return { count: rows.length };
  });
  mock.dailyInventory.upsert.mockImplementation(async ({ where, update, create }) => {
    const key = where.product_id_date_created_by_is_system_row;
    const existing = db.inventory.find((r) => matches(r, key));
    if (existing) return Object.assign(existing, update);
    const row = { id: nextId.inventory++, opening_stock: null, ...create };
    db.inventory.push(row);
    return row;
  });

  // ── shift locks ───────────────────────────────────────────────────────────
  mock.shiftLock.findUnique.mockImplementation(async ({ where }) =>
    db.shiftLocks.find((l) => matches(l, where.date_shift_id)) || null);
  mock.shiftLock.findMany.mockImplementation(async (a) => find('shiftLocks', a));
  mock.shiftLock.upsert.mockImplementation(async ({ where, update, create }) => {
    const existing = db.shiftLocks.find((l) => matches(l, where.date_shift_id));
    if (existing) return Object.assign(existing, update);
    const row = { id: nextId.shiftLock++, ...create };
    db.shiftLocks.push(row);
    return row;
  });

  // ── day locks ─────────────────────────────────────────────────────────────
  mock.inventoryLock.findUnique.mockImplementation(async ({ where }) =>
    db.dayLocks.find((l) => matches(l, where)) || null);
  mock.inventoryLock.upsert.mockImplementation(async ({ where, update, create }) => {
    const existing = db.dayLocks.find((l) => matches(l, where));
    if (existing) return Object.assign(existing, update);
    const row = { id: nextId.dayLock++, ...create };
    db.dayLocks.push(row);
    return row;
  });

  // ── audit + transactions ──────────────────────────────────────────────────
  mock.auditLog.create.mockImplementation(async ({ data }) => {
    const row = { id: nextId.audit++, ...data };
    db.auditLogs.push(row);
    return row;
  });
  mock.$transaction.mockImplementation(async (cbOrArray) =>
    (typeof cbOrArray === 'function' ? cbOrArray(mock) : Promise.all(cbOrArray)));

  return db;
}

/** Standard dairy fixture: 3 shifts, one salesperson per shift, 3 products (one without a rate). */
function standardSeed(overrides = {}) {
  const day0 = new Date('2026-01-01');
  return {
    categories: [{ id: 1, name: 'Milk', display_order: 1 }],
    shifts: [
      { id: 1, name: 'Morning', login_time: '05:00', display_order: 1, is_last_shift: false },
      { id: 2, name: 'Midday', login_time: '12:00', display_order: 2, is_last_shift: false },
      { id: 3, name: 'Evening', login_time: '18:00', display_order: 3, is_last_shift: true },
    ],
    users: [
      { id: 1, username: 'admin', role: 'admin', shift_id: null, is_active: true },
      { id: 10, username: 'morning_user', role: 'salesperson', shift_id: 1, is_active: true },
      { id: 11, username: 'midday_user', role: 'salesperson', shift_id: 2, is_active: true },
      { id: 12, username: 'evening_user', role: 'salesperson', shift_id: 3, is_active: true },
    ],
    products: [
      { id: 1, name: 'Toned Milk 500ml', type: 'Toned', unit: 'pkt', category_id: 1, display_order: 1, is_active: true },
      { id: 2, name: 'Curd 400g', type: 'Curd', unit: 'cup', category_id: 1, display_order: 2, is_active: true },
      { id: 3, name: 'No Rate Item', type: null, unit: 'pkt', category_id: 1, display_order: 3, is_active: true },
    ],
    rates: [
      { id: 1, product_id: 1, selling_price: 50, purchase_price: 40, effective_date: day0, is_current: true },
      { id: 2, product_id: 2, selling_price: 30, purchase_price: 20, effective_date: day0, is_current: true },
    ],
    ...overrides,
  };
}

module.exports = { installFakeDb, standardSeed };
