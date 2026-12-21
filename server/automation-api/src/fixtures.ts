import crypto from 'node:crypto';
import { test as base, expect } from '@playwright/test';
import { Api } from './api';
import { env } from './env';
import { readState, type RunState } from './state';
import { istDate } from './dates';
import { removeSalesperson } from '../global-teardown';

export { expect };

type Undo = () => Promise<unknown>;

let shiftUsersFailure: Error | null = null;

export interface Factories {
  /** Throwaway category (E2E-named); soft-deleted afterwards (the API never hard-deletes categories). */
  category(overrides?: Record<string, unknown>): Promise<any>;
  /** Throwaway product in a throwaway category; soft-deleted afterwards. */
  product(overrides?: Record<string, unknown>): Promise<any>;
  /** Throwaway customer; its ledger entries and the customer are removed afterwards. */
  customer(overrides?: Record<string, unknown>): Promise<any>;
  /** Throwaway salesperson (no data, so it can be deleted afterwards). */
  salesperson(): Promise<{ id: number; username: string; password: string }>;
  /** A unique E2E-... name. */
  name(label?: string): string;
}

/** One throwaway business day, isolated from real data: a far-past date, its own product and rate, one salesperson per shift. */
export interface Day {
  date: string;
  nextDate: string;
  product: any;
  /** Salespersons on each shift of the day. `morning` is the run's throwaway salesperson. */
  morning: Api;
  midday: Api;
  evening: Api;
  shifts: { morning: number; midday: number; evening: number };
  /** Save (or finalise) as one shift: only the fields given are sent for the product. */
  save(who: Api, fields: Record<string, unknown>, finalize?: boolean): Promise<import('./api').Res>;
  /** Opening, intake, ... of the day's product as one salesperson reads it back. */
  read(who: Api): Promise<any>;
  /** The day's product in the admin aggregate. */
  aggregate(on?: string): Promise<any>;
}

interface WorkerFixtures {
  /** Midday and Evening salespersons, created once per worker. Null when no admin credentials. */
  shiftUsers: { midday: Api; evening: Api; shifts: { morning: number; midday: number; evening: number } } | null;
}

interface Fixtures {
  /** A fresh far-past business day with its own product, rate and per-shift salespersons. Needs a super admin (backdated rate). */
  day: Day;
  /** The same day on a date of your choosing (month end, year end, leap day, ...). Several can be opened in one scenario. */
  dayOn: (date: string, opts?: { reopen?: boolean }) => Promise<Day>;
  /**
   * A random far-past date (or the one given), opened first (an admin unlock). For a scenario that picks its own day and has
   * a salesperson write on it: an earlier run's day may be locked (auto-lock, startup lock) and the salesperson would be refused with 403.
   */
  openDay: (date?: string) => Promise<string>;
  /** Anonymous: no token. */
  anon: Api;
  /** Admin (E2E_ADMIN_*). Skips the scenario when not configured, or fails it under E2E_STRICT. */
  admin: Api;
  /** Super admin (E2E_SUPERADMIN_*). Same skip rule. */
  superAdmin: Api;
  /** The run's throwaway salesperson (Morning shift or the first shift). */
  sales: Api;
  run: RunState;
  /** Registers an undo action; they run newest first after the scenario, pass or fail. */
  onCleanup: (undo: Undo) => void;
  make: Factories;
}

function need(ok: boolean, what: string, skip: (cond: boolean, reason: string) => void): void {
  if (ok) return;
  if (env.strict) throw new Error(`${what} is not configured and E2E_STRICT=true`);
  skip(true, `${what} is not configured`);
}


export const test = base.extend<Fixtures, WorkerFixtures>({
  shiftUsers: [
    async ({}, use) => {
      const run = readState();
      // Only the full-day scenarios use these, and they need a super admin too: do not spend logins otherwise.
      if (!run.adminToken || !run.superToken) return use(null);
      const admin = await Api.create(run.adminToken);
      const shifts = ((await admin.get('/api/shifts')).body as any[]).slice().sort((a, b) => a.display_order - b.display_order);
      if (shifts.length < 3) return use(null);
      const created: number[] = [];
      const apis: Api[] = [];
      const make = async (shiftId: number, label: string) => {
        const username = `E2E-${label}-${run.runId}-${crypto.randomBytes(2).toString('hex')}`;
        const password = `E2e-${run.runId}-Pw1`;
        const res = await admin.post('/api/auth/register', { username, password, role: 'salesperson', shift_id: shiftId });
        if (res.status !== 201) throw new Error(`Could not create the ${label} salesperson (${res.status}): ${JSON.stringify(res.body)}`);
        created.push(((await admin.get('/api/users')).body as any[]).find((u) => u.username === username).id);
        const login = await Api.login(username, password);
        if (login.status !== 200) throw new Error(`${label} salesperson login failed (${login.status})`);
        const api = await Api.create(login.body.accessToken);
        apis.push(api);
        return api;
      };
      const cleanup = async () => {
        for (const api of apis) await api.dispose();
        for (const id of created) await removeSalesperson(run.adminToken!, id);
        await admin.dispose();
      };
      // A failure (for example the login limit) must not leave users behind, and must not be retried for every scenario:
      // each retry would spend more of the 20 logins per hour.
      if (shiftUsersFailure) {
        await admin.dispose();
        throw shiftUsersFailure;
      }
      let midday: Api;
      let evening: Api;
      try {
        midday = await make(shifts[1].id, 'mid');
        evening = await make(shifts[shifts.length - 1].id, 'eve');
      } catch (e) {
        shiftUsersFailure = e as Error;
        await cleanup();
        throw e;
      }
      await use({ midday, evening, shifts: { morning: shifts[0].id, midday: shifts[1].id, evening: shifts[shifts.length - 1].id } });
      await cleanup();
    },
    { scope: 'worker' },
  ],

  run: async ({}, use) => {
    await use(readState());
  },

  anon: async ({}, use) => {
    const api = await Api.create();
    await use(api);
    await api.dispose();
  },

  admin: async ({ run }, use, testInfo) => {
    need(Boolean(run.adminToken), 'E2E admin credentials', (c, r) => testInfo.skip(c, r));
    const api = await Api.create(run.adminToken);
    await use(api);
    await api.dispose();
  },

  superAdmin: async ({ run }, use, testInfo) => {
    need(Boolean(run.superToken), 'E2E super admin credentials', (c, r) => testInfo.skip(c, r));
    const api = await Api.create(run.superToken);
    await use(api);
    await api.dispose();
  },

  sales: async ({ run }, use, testInfo) => {
    need(Boolean(run.salesToken), 'E2E admin credentials (needed to create the throwaway salesperson)', (c, r) => testInfo.skip(c, r));
    const api = await Api.create(run.salesToken);
    await use(api);
    await api.dispose();
  },

  onCleanup: async ({}, use, testInfo) => {
    const undos: Undo[] = [];
    await use((undo) => void undos.push(undo));
    const failures: string[] = [];
    for (const undo of undos.reverse()) {
      try {
        await undo();
      } catch (e) {
        failures.push(String(e));
      }
    }
    if (failures.length) testInfo.annotations.push({ type: 'cleanup-warning', description: failures.join(' | ') });
  },

  dayOn: async ({ run, shiftUsers, make, onCleanup }, use, testInfo) => {
   await use(async (date: string, { reopen = true } = {}): Promise<Day> => {
    need(Boolean(run.superToken), 'E2E super admin credentials (a backdated rate is needed)', (c, r) => testInfo.skip(c, r));
    need(Boolean(shiftUsers), 'E2E admin credentials and three shifts', (c, r) => testInfo.skip(c, r));
    const users = shiftUsers!;
    // The caller picks a far-past date: no real user works there. Each test also owns its product, so stock left from an
    // earlier run on the same date can never enter a sum.
    const nextDate = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const sup = await Api.create(run.superToken);
    const admin = await Api.create(run.adminToken);
    const product = await make.product();
    const rate = await sup.post('/api/rates', {
      product_id: product.id,
      purchase_price: 10,
      selling_price: 15,
      effective_date: new Date(Date.parse(`${date}T00:00:00Z`) - 5 * 86_400_000).toISOString().slice(0, 10),
    });
    expect(rate.status, JSON.stringify(rate.body)).toBe(201);

    onCleanup(async () => {
      // Unlock the shifts and the day (this also clears the next day's opening-stock rows the run created).
      for (const id of Object.values(users.shifts)) await admin.del(`/api/inventory/lock/shift-lock/${date}/${id}`);
      await admin.del(`/api/inventory/lock/${date}`);
      // Reading a past day auto-locks it, and the scenario reads the next day: release that too, so a later run that meets
      // the same date finds it open (a manual unlock is respected by the auto-lock).
      await admin.del(`/api/inventory/lock/${nextDate}`);
      await sup.dispose();
      await admin.dispose();
    });

    // Start from an open day. Reading a past day auto-locks it and the server locks every past day with stock when it starts,
    // so the far-past days earlier runs used pile up locked (a past scenario that read the next day leaves it auto-locked).
    // A fresh random date lands on one of them more and more often, and the salesperson's first save is refused with 403.
    // An admin unlock is a manual unlock: the auto-lock and the startup lock both respect it. A scenario that needs an
    // untouched day (the auto-lock itself) passes `reopen: false`.
    if (reopen) {
      for (const id of Object.values(users.shifts)) await admin.del(`/api/inventory/lock/shift-lock/${date}/${id}`);
      await admin.del(`/api/inventory/lock/${date}`);
      await admin.del(`/api/inventory/lock/${nextDate}`);
    }

    const morning = await Api.create(run.salesToken);
    onCleanup(() => morning.dispose());
    const save = (who: Api, fields: Record<string, unknown>, finalize = false) =>
      who.post('/api/inventory/daily', { date, items: [{ product_id: product.id, ...fields }], finalize });
    const read = async (who: Api) => ((await who.get(`/api/inventory/daily/${date}`)).body as any[]).find((r) => r.product_id === product.id);
    const aggregate = async (on = date) =>
      ((await admin.get(`/api/inventory/daily/${on}/aggregate`)).body.products as any[]).find((p) => p.product_id === product.id);
    return { date, nextDate, product, morning, midday: users.midday, evening: users.evening, shifts: users.shifts, save, read, aggregate };
   });
  },

  openDay: async ({ run, onCleanup }, use, testInfo) => {
    await use(async (given?: string) => {
      need(Boolean(run.adminToken), 'E2E admin credentials', (c, r) => testInfo.skip(c, r));
      const admin = await Api.create(run.adminToken);
      onCleanup(() => admin.dispose());
      const date = given ?? istDate(-(3650 + crypto.randomInt(0, 33000)));
      const res = await admin.del(`/api/inventory/lock/${date}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return date;
    });
  },

  day: async ({ dayOn }, use) => {
    // 10 to 100 years back: not repeated run to run.
    await use(await dayOn(istDate(-(3650 + crypto.randomInt(0, 33000)))));
  },


  make: async ({ run, onCleanup }, use, testInfo) => {
    // Random suffix: a worker restart after a failure must never reuse a name.
    const name = (label = 'item') => `E2E-${run.runId}-${label}-${crypto.randomBytes(3).toString('hex')}`;
    const getAdmin = async () => {
      need(Boolean(run.adminToken), 'E2E admin credentials', (c, r) => testInfo.skip(c, r));
      return Api.create(run.adminToken);
    };

    const factories: Factories = {
      name,

      async category(overrides = {}) {
        const admin = await getAdmin();
        const res = await admin.post('/api/categories', { name: name('cat'), ...overrides });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        onCleanup(async () => {
          await admin.del(`/api/categories/${res.body.id}`);
          await admin.dispose();
        });
        return res.body;
      },

      async product(overrides = {}) {
        const admin = await getAdmin();
        const category = (overrides.category_id ? null : await factories.category()) as any;
        const res = await admin.post('/api/products', {
          name: name('prod'),
          unit: 'Liters',
          type: 'E2E',
          category_id: category?.id,
          ...overrides,
        });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        onCleanup(async () => {
          await admin.del(`/api/products/${res.body.id}`);
          await admin.dispose();
        });
        return res.body;
      },

      async customer(overrides = {}) {
        const admin = await getAdmin();
        const mobile = `9${String(Date.now()).slice(-9)}`;
        const res = await admin.post('/api/customers', { name: name('cust'), mobile, ...overrides });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        const id = res.body.id;
        onCleanup(async () => {
          // Newest entry first, so a payment goes before the credit it settles and the balance never dips below zero.
          const ledger = await admin.get(`/api/customers/${id}/ledger?limit=100`);
          for (const entry of ledger.body?.entries ?? []) await admin.del(`/api/customers/${id}/entries/${entry.id}`);
          await admin.del(`/api/customers/${id}`);
          await admin.dispose();
        });
        return res.body;
      },

      async salesperson() {
        const admin = await getAdmin();
        const username = name('sp');
        const password = `E2e-${run.runId}-Pw1`;
        const res = await admin.post('/api/auth/register', { username, password, role: 'salesperson', shift_id: run.salesperson?.shiftId });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        const users = await admin.get('/api/users');
        const id = (users.body as any[]).find((u) => u.username === username).id;
        onCleanup(async () => {
          const del = await admin.del(`/api/users/${id}`);
          if (del.status !== 200) await admin.put(`/api/users/${id}`, { is_active: false });
          await admin.dispose();
        });
        return { id, username, password };
      },
    };
    await use(factories);
  },
});
