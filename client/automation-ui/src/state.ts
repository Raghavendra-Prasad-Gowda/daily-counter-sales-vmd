import fs from 'node:fs';
import path from 'node:path';

/** One signed-in role: the login answer, kept so the browser can be given the same session without another login. */
export interface Session {
  token: string;
  /** The login body without the token: what the app keeps in localStorage as `user`. */
  user: Record<string, any>;
}

/** What global-setup learned once per run (login is limited to 20/hour/IP). */
export interface RunState {
  runId: string;
  admin: Session | null;
  superAdmin: Session | null;
  /** The run's throwaway salesperson on the first (Morning) shift. */
  sales: (Session & { id: number; username: string; password: string; shiftId: number }) | null;
}

export const AUTH_DIR = path.join(__dirname, '..', '.auth');
export const STATE_FILE = path.join(AUTH_DIR, 'state.json');

export function writeState(state: RunState): void {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
}

export function readState(): RunState {
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
}
