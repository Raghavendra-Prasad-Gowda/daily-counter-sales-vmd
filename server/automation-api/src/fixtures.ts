import crypto from 'node:crypto';
import { test as base, expect } from '@playwright/test';
import { Api } from './api';
import { env } from './env';
import { readState, type RunState } from './state';

export { expect };

type Undo = () => Promise<unknown>;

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

interface Fixtures {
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


export const test = base.extend<Fixtures>({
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
