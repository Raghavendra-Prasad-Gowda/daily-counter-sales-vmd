import fs from 'node:fs';
import path from 'node:path';

/** What global-setup learned once per run: tokens (login is limited to 20/hour/IP) and the throwaway salesperson. */
export interface RunState {
  runId: string;
  adminToken: string | null;
  adminIsSuper: boolean;
  superToken: string | null;
  salesToken: string | null;
  salesperson: { id: number; username: string; shiftId: number } | null;
}

export const STATE_FILE = path.join(__dirname, '..', '.auth', 'state.json');

export function writeState(state: RunState): void {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
}

export function readState(): RunState {
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
}
