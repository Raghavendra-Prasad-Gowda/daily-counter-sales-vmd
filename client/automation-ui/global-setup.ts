import { Api } from './src/api';
import { env, hasAdmin, hasSuperAdmin } from './src/env';
import { writeState, type RunState, type Session } from './src/state';
import { removeSalesperson } from './global-teardown';

function session(body: any): Session {
  const { accessToken, ...user } = body;
  return { token: accessToken, user };
}

/**
 * Runs once per run: signs each role in once through the API (the browser is then handed the same session) and
 * creates the throwaway salesperson the journeys borrow. With no admin credentials it records an empty state and
 * every signed-in journey skips (or fails under E2E_STRICT).
 */
export default async function globalSetup(): Promise<void> {
  const runId = Date.now().toString(36);
  const state: RunState = { runId, admin: null, superAdmin: null, sales: null };

  if (hasAdmin()) {
    const login = await Api.login(env.adminUsername, env.adminPassword);
    if (login.status === 429) throw new Error('Login is rate limited (20 attempts/hour/IP). Wait, or restart a local backend.');
    if (login.status !== 200 || !login.body?.accessToken) {
      throw new Error(`E2E admin login failed (${login.status}): ${JSON.stringify(login.body)}. The account must exist and have no MFA.`);
    }
    state.admin = session(login.body);

    const admin = await Api.create(state.admin.token);
    const shifts = (await admin.must('GET', '/api/shifts')) as any[];
    const first = shifts.slice().sort((a, b) => a.display_order - b.display_order)[0];
    const username = `E2E-ui-sp-${runId}`;
    const password = `E2e-${runId}-Pw1`;
    await admin.must('POST', '/api/auth/register', { username, password, role: 'salesperson', shift_id: first.id });
    const me = ((await admin.must('GET', '/api/users')) as any[]).find((u) => u.username === username);
    await admin.dispose();
    const sales = await Api.login(username, password);
    if (sales.status !== 200) {
      await removeSalesperson(state.admin.token, me.id);
      throw new Error(`Throwaway salesperson login failed (${sales.status})`);
    }
    state.sales = { ...session(sales.body), id: me.id, username, password, shiftId: first.id };
  }

  if (hasSuperAdmin() && state.admin?.user.isSuperAdmin && env.superUsername === env.adminUsername) {
    // The same account: do not spend another login.
    state.superAdmin = state.admin;
  } else if (hasSuperAdmin()) {
    const login = await Api.login(env.superUsername, env.superPassword);
    if (login.status !== 200 || !login.body?.isSuperAdmin) {
      if (state.admin && state.sales) await removeSalesperson(state.admin.token, state.sales.id);
      if (login.status === 429) throw new Error('Login is rate limited (20 attempts/hour/IP). Wait, or restart a local backend.');
      throw new Error(`E2E super admin login failed (${login.status}) or the account is not a super admin.`);
    }
    state.superAdmin = session(login.body);
  }

  writeState(state);
}
