import fs from 'node:fs';
import { Api } from './src/api';
import { readState, AUTH_DIR, STATE_FILE } from './src/state';

/** Deletes a throwaway salesperson, or deactivates it when it has records (the API refuses to delete users with data). */
export async function removeSalesperson(adminToken: string, id: number): Promise<void> {
  const admin = await Api.create(adminToken);
  try {
    const del = await admin.del(`/api/users/${id}`);
    if (del.status !== 200) await admin.put(`/api/users/${id}`, { is_active: false });
  } finally {
    await admin.dispose();
  }
}

export default async function globalTeardown(): Promise<void> {
  if (!fs.existsSync(STATE_FILE)) return;
  const state = readState();
  if (state.admin && state.sales) await removeSalesperson(state.admin.token, state.sales.id);
  fs.rmSync(AUTH_DIR, { recursive: true, force: true });
}
