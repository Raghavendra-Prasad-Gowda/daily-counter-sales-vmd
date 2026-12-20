import { Api } from './src/api';
import { env, hasAdmin, hasSuperAdmin } from './src/env';
import { writeState, type RunState } from './src/state';
import { removeSalesperson } from './global-teardown';

/**
 * Runs once per run: signs in each role once and creates the throwaway salesperson the scenarios borrow.
 * With no admin credentials it records an empty state; scenarios that need them then skip (or fail under E2E_STRICT).
 */
export default async function globalSetup(): Promise<void> {
  const runId = Date.now().toString(36);
  const state: RunState = { runId, adminToken: null, adminIsSuper: false, superToken: null, salesToken: null, salesperson: null, adminLogin: null, salesLogin: null };

  if (hasAdmin()) {
    const login = await Api.login(env.adminUsername, env.adminPassword);
    if (login.status === 429) throw new Error('Login is rate limited (20 attempts/hour/IP). Wait, or restart a local backend.');
    if (login.status !== 200 || !login.body?.accessToken) {
      throw new Error(`E2E admin login failed (${login.status}): ${JSON.stringify(login.body)}. The account must exist and have no MFA.`);
    }
    state.adminToken = login.body.accessToken;
    state.adminIsSuper = Boolean(login.body.isSuperAdmin);
    state.adminLogin = { body: login.body, setCookie: login.headers['set-cookie'] ?? '' };

    const admin = await Api.create(state.adminToken);
    const shifts = await admin.get('/api/shifts');
    const first = (shifts.body as any[]).slice().sort((a, b) => a.display_order - b.display_order)[0];
    const username = `E2E-sp-${runId}`;
    const password = `E2e-${runId}-Pw1`;
    const created = await admin.post('/api/auth/register', { username, password, role: 'salesperson', shift_id: first.id });
    if (created.status !== 201) throw new Error(`Could not create the throwaway salesperson (${created.status}): ${JSON.stringify(created.body)}`);
    const users = await admin.get('/api/users');
    const me = (users.body as any[]).find((u) => u.username === username);
    state.salesperson = { id: me.id, username, shiftId: first.id };
    await admin.dispose();
    const sales = await Api.login(username, password);
    if (sales.status !== 200) {
      await removeSalesperson(state.adminToken!, me.id);
      throw new Error(`Throwaway salesperson login failed (${sales.status})`);
    }
    state.salesToken = sales.body.accessToken;
    state.salesLogin = { body: sales.body, setCookie: sales.headers['set-cookie'] ?? '' };
  }

  if (hasSuperAdmin() && state.adminIsSuper && env.superUsername === env.adminUsername && env.superPassword === env.adminPassword) {
    // The same account: do not spend another login.
    state.superToken = state.adminToken;
  } else if (hasSuperAdmin()) {
    const login = await Api.login(env.superUsername, env.superPassword);
    if (login.status !== 200 || !login.body?.isSuperAdmin) {
      // Setup is failing, so teardown will not run: do not leave the throwaway salesperson behind.
      if (state.adminToken && state.salesperson) await removeSalesperson(state.adminToken, state.salesperson.id);
      if (login.status === 429) throw new Error('Login is rate limited (20 attempts/hour/IP). Wait, or restart a local backend.');
      throw new Error(`E2E super admin login failed (${login.status}) or the account is not a super admin.`);
    }
    state.superToken = login.body.accessToken;
  }

  writeState(state);
}
