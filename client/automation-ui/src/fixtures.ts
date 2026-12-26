import crypto from 'node:crypto';
import { test as base, expect, type Page } from '@playwright/test';
import { Api } from './api';
import { env } from './env';
import { readState, type RunState, type Session } from './state';
import { allowThroughProtection, signedInPage } from './browser';
import { addDays, istDate } from './dates';
import { removeSalesperson } from '../global-teardown';

export { expect };

/**
 * Opens a past date for salespersons: lock then unlock the day, then every shift. A date an earlier run used can
 * still carry shift locks from the auto-lock, and unlocking the day does not release them.
 * The unlock lasts until the next 1 AM India time.
 */
export async function openDay(admin: Api, date: string): Promise<void> {
  await admin.must('POST', `/api/inventory/lock/${date}`);
  await admin.must('DELETE', `/api/inventory/lock/${date}`);
  for (const shift of (await admin.must('GET', '/api/shifts')) as { id: number }[]) {
    await admin.must('DELETE', `/api/inventory/lock/shift-lock/${date}/${shift.id}`);
  }
}

type Undo = () => Promise<unknown>;

export interface Factories {
  /** A unique E2E-... name. */
  name(label?: string): string;
  /** Throwaway category; soft-deleted afterwards (the API never hard-deletes categories). */
  category(overrides?: Record<string, unknown>): Promise<any>;
  /** Throwaway product in its own throwaway category; soft-deleted afterwards. */
  product(overrides?: Record<string, unknown>): Promise<any>;
  /** A rate for a product (today unless `effective_date` is given; a past date needs the super admin). */
  rate(productId: number, purchase: number, selling: number, effective_date?: string): Promise<any>;
  /** Throwaway customer; its ledger entries and the customer are removed afterwards. */
  customer(overrides?: Record<string, unknown>): Promise<any>;
  /** A ledger entry recorded by the admin (CREDIT_GIVEN or PAYMENT_RECEIVED). */
  entry(customerId: number, data: Record<string, unknown>): Promise<any>;
  /** Removes a user the journey created through the browser, found by username. */
  forgetUser(username: string): void;
}

/** Salespersons for the later shifts, created and signed in once per worker (each costs one of the 20 logins/hour). */
interface ShiftUsers {
  midday: Session & { id: number; username: string };
  evening: Session & { id: number; username: string };
  shifts: { morning: any; midday: any; evening: any };
}

/**
 * One throwaway business day, isolated from real data: a date 10–100 years back, a product (in its own category)
 * with a rate that started five days earlier, and the run's salespersons on each shift.
 */
export interface Day {
  date: string;
  nextDate: string;
  product: any;
  category: any;
  rate: { purchase: number; selling: number };
  shifts: ShiftUsers['shifts'];
  midday: Session & { id: number; username: string };
  evening: Session & { id: number; username: string };
  /** Saves (or finalises) stock as one salesperson through the API: arrange a shift the journey is not about. */
  save(who: 'morning' | 'midday' | 'evening', fields: Record<string, unknown>, finalize?: boolean): Promise<void>;
  /** A signed-in tab for one shift's salesperson. */
  open(who: 'morning' | 'midday' | 'evening'): Promise<Page>;
}

interface WorkerFixtures {
  shiftUsers: ShiftUsers | null;
}

interface Fixtures {
  run: RunState;
  /** Signed-in tabs. Each skips the journey when its role is not configured (or fails it under E2E_STRICT). */
  adminPage: Page;
  superPage: Page;
  salesPage: Page;
  /** API clients for arranging data, one per role. */
  adminApi: Api;
  superApi: Api;
  salesApi: Api;
  /** Registers an undo action; they run newest first after the journey, pass or fail. */
  onCleanup: (undo: Undo) => void;
  make: Factories;
  day: Day;
}

function need(ok: boolean, what: string, skip: (cond: boolean, reason: string) => void): void {
  if (ok) return;
  if (env.strict) throw new Error(`${what} is not configured and E2E_STRICT=true`);
  skip(true, `${what} is not configured`);
}

let shiftUsersFailure: Error | null = null;

export const test = base.extend<Fixtures, WorkerFixtures>({
  // The signed-out tab also needs to get past deployment protection.
  context: async ({ context }, use) => {
    await allowThroughProtection(context);
    await use(context);
  },

  run: async ({}, use) => {
    await use(readState());
  },

  adminPage: async ({ browser, run }, use, testInfo) => {
    need(Boolean(run.admin), 'E2E admin credentials', (c, r) => testInfo.skip(c, r));
    const { context, page } = await signedInPage(browser, run.admin!);
    await use(page);
    await context.close();
  },

  superPage: async ({ browser, run }, use, testInfo) => {
    need(Boolean(run.superAdmin), 'E2E super admin credentials', (c, r) => testInfo.skip(c, r));
    const { context, page } = await signedInPage(browser, run.superAdmin!);
    await use(page);
    await context.close();
  },

  salesPage: async ({ browser, run }, use, testInfo) => {
    need(Boolean(run.sales), 'E2E admin credentials (needed to create the throwaway salesperson)', (c, r) => testInfo.skip(c, r));
    const { context, page } = await signedInPage(browser, run.sales!);
    await use(page);
    await context.close();
  },

  adminApi: async ({ run }, use, testInfo) => {
    need(Boolean(run.admin), 'E2E admin credentials', (c, r) => testInfo.skip(c, r));
    const api = await Api.create(run.admin!.token);
    await use(api);
    await api.dispose();
  },

  superApi: async ({ run }, use, testInfo) => {
    need(Boolean(run.superAdmin), 'E2E super admin credentials', (c, r) => testInfo.skip(c, r));
    const api = await Api.create(run.superAdmin!.token);
    await use(api);
    await api.dispose();
  },

  salesApi: async ({ run }, use, testInfo) => {
    need(Boolean(run.sales), 'E2E admin credentials (needed to create the throwaway salesperson)', (c, r) => testInfo.skip(c, r));
    const api = await Api.create(run.sales!.token);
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

  make: async ({ run, onCleanup }, use, testInfo) => {
    // Random suffix: a retry must never reuse a name.
    const name = (label = 'item') => `E2E-${run.runId}-${label}-${crypto.randomBytes(3).toString('hex')}`;
    const admin = async () => {
      need(Boolean(run.admin), 'E2E admin credentials', (c, r) => testInfo.skip(c, r));
      const api = await Api.create(run.admin!.token);
      onCleanup(() => api.dispose());
      return api;
    };

    const factories: Factories = {
      name,

      async category(overrides = {}) {
        const api = await admin();
        const body = await api.must('POST', '/api/categories', { name: name('cat'), ...overrides });
        onCleanup(() => api.del(`/api/categories/${body.id}`));
        return body;
      },

      async product(overrides = {}) {
        const api = await admin();
        const category = overrides.category_id === undefined ? await factories.category() : null;
        // The stock sheet shows a product's type, so it defaults to the (unique) name to keep rows identifiable.
        const productName = name('prod');
        const body = await api.must('POST', '/api/products', {
          name: productName,
          unit: 'Liters',
          type: productName,
          category_id: category?.id,
          ...overrides,
        });
        onCleanup(() => api.del(`/api/products/${body.id}`));
        return { ...body, category };
      },

      async rate(productId, purchase, selling, effective_date = istDate()) {
        const past = effective_date < istDate();
        need(!past || Boolean(run.superAdmin), 'E2E super admin credentials (a backdated rate is needed)', (c, r) => testInfo.skip(c, r));
        const api = past ? await Api.create(run.superAdmin!.token) : await admin();
        if (past) onCleanup(() => api.dispose());
        return api.must('POST', '/api/rates', { product_id: productId, purchase_price: purchase, selling_price: selling, effective_date });
      },

      async customer(overrides = {}) {
        const api = await admin();
        const mobile = `9${String(Date.now()).slice(-6)}${crypto.randomInt(100, 999)}`;
        const body = await api.must('POST', '/api/customers', { name: name('cust'), mobile, ...overrides });
        onCleanup(async () => {
          // Newest entry first, so a payment goes before the credit it settles and the balance never dips below zero.
          const ledger = await api.get(`/api/customers/${body.id}/ledger?limit=100`);
          for (const entry of ledger.body?.entries ?? []) await api.del(`/api/customers/${body.id}/entries/${entry.id}`);
          await api.del(`/api/customers/${body.id}`);
        });
        return body;
      },

      async entry(customerId, data) {
        const api = await admin();
        return api.must('POST', `/api/customers/${customerId}/entries`, { date: istDate(), ...data });
      },

      forgetUser(username) {
        onCleanup(async () => {
          const api = await Api.create(run.admin!.token);
          const user = ((await api.get('/api/users')).body as any[]).find((u) => u.username === username);
          if (user) await removeSalesperson(run.admin!.token, user.id);
          await api.dispose();
        });
      },
    };
    await use(factories);
  },

  shiftUsers: [
    async ({}, use) => {
      const run = readState();
      // Only the stock journeys use these, and they need a super admin too: do not spend logins otherwise.
      if (!run.admin || !run.superAdmin || !run.sales) return use(null);
      if (shiftUsersFailure) throw shiftUsersFailure;
      const admin = await Api.create(run.admin.token);
      const shifts = ((await admin.must('GET', '/api/shifts')) as any[]).slice().sort((a, b) => a.display_order - b.display_order);
      if (shifts.length < 3) {
        await admin.dispose();
        return use(null);
      }
      const created: number[] = [];
      const make = async (shift: any, label: string) => {
        const username = `E2E-ui-${label}-${run.runId}-${crypto.randomBytes(2).toString('hex')}`;
        const password = `E2e-${run.runId}-Pw1`;
        await admin.must('POST', '/api/auth/register', { username, password, role: 'salesperson', shift_id: shift.id });
        const id = ((await admin.must('GET', '/api/users')) as any[]).find((u) => u.username === username).id;
        created.push(id);
        const login = await Api.login(username, password);
        if (login.status !== 200) throw new Error(`${label} salesperson login failed (${login.status})`);
        const { accessToken, ...user } = login.body;
        return { token: accessToken, user, id, username };
      };
      const cleanup = async () => {
        for (const id of created) await removeSalesperson(run.admin!.token, id);
        await admin.dispose();
      };
      let users: ShiftUsers;
      try {
        users = {
          midday: await make(shifts[1], 'mid'),
          evening: await make(shifts[shifts.length - 1], 'eve'),
          shifts: { morning: shifts[0], midday: shifts[1], evening: shifts[shifts.length - 1] },
        };
      } catch (e) {
        // Never retried per journey: each retry would spend more of the 20 logins an hour.
        shiftUsersFailure = e as Error;
        await cleanup();
        throw e;
      }
      await use(users);
      await cleanup();
    },
    { scope: 'worker' },
  ],

  day: async ({ browser, run, shiftUsers, make, onCleanup }, use, testInfo) => {
    need(Boolean(run.superAdmin), 'E2E super admin credentials (a backdated rate is needed)', (c, r) => testInfo.skip(c, r));
    need(Boolean(shiftUsers), 'E2E admin credentials and three shifts', (c, r) => testInfo.skip(c, r));
    const users = shiftUsers!;
    const date = istDate(-(3650 + crypto.randomInt(0, 33000)));
    const product = await make.product();
    const rate = { purchase: 10, selling: 15 };
    await make.rate(product.id, rate.purchase, rate.selling, addDays(date, -5));

    const admin = await Api.create(run.admin!.token);
    await openDay(admin, date);
    onCleanup(async () => {
      // Unlock the shifts and the day (this also clears the next day's opening-stock rows the journey created).
      for (const shift of Object.values(users.shifts)) await admin.del(`/api/inventory/lock/shift-lock/${date}/${shift.id}`);
      await admin.del(`/api/inventory/lock/${date}`);
      await admin.dispose();
    });

    const sessions = { morning: run.sales!, midday: users.midday, evening: users.evening };
    const save = async (who: keyof typeof sessions, fields: Record<string, unknown>, finalize = false) => {
      const api = await Api.create(sessions[who].token);
      try {
        await api.must('POST', '/api/inventory/daily', { date, items: [{ product_id: product.id, ...fields }], finalize });
      } finally {
        await api.dispose();
      }
    };
    const open = async (who: keyof typeof sessions) => {
      const { context, page } = await signedInPage(browser, sessions[who]);
      onCleanup(() => context.close());
      return page;
    };
    await use({
      date,
      nextDate: addDays(date, 1),
      product,
      category: product.category,
      rate,
      shifts: users.shifts,
      midday: users.midday,
      evening: users.evening,
      save,
      open,
    });
  },
});
