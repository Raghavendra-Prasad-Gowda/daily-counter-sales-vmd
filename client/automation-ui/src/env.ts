/** Every setting comes from environment variables, so the same suite runs locally and against staging. */
export const env = {
  /** Frontend origin, no trailing slash. */
  webBaseUrl: (process.env.WEB_BASE_URL || 'http://localhost:5173').replace(/\/$/, ''),
  /** Backend origin the frontend talks to, no trailing slash and no /api. Used to arrange and clean up data. */
  apiBaseUrl: (process.env.API_BASE_URL || 'http://localhost:5001').replace(/\/$/, ''),
  /** Vercel "Protection Bypass for Automation" secret, only when the frontend is protected. */
  bypassSecret: process.env.VERCEL_BYPASS_SECRET || '',
  /** An admin WITHOUT MFA. Needed by every journey that is not signed out. */
  adminUsername: process.env.E2E_ADMIN_USERNAME || '',
  adminPassword: process.env.E2E_ADMIN_PASSWORD || '',
  /** Optional super admin WITHOUT MFA: unlocks backdated rates (stock journeys), audit logs and admin creation. */
  superUsername: process.env.E2E_SUPERADMIN_USERNAME || '',
  superPassword: process.env.E2E_SUPERADMIN_PASSWORD || '',
  /** With E2E_STRICT=true a missing prerequisite fails the run instead of skipping the journey. */
  strict: process.env.E2E_STRICT === 'true',
};

export const hasAdmin = () => Boolean(env.adminUsername && env.adminPassword);
export const hasSuperAdmin = () => Boolean(env.superUsername && env.superPassword);
