/** Every setting comes from environment variables, so the same suite runs locally, in staging and in production smoke. */
export const env = {
  /** Backend origin, no trailing slash and no /api. */
  baseUrl: (process.env.API_BASE_URL || 'http://localhost:5001').replace(/\/$/, ''),
  /** An admin WITHOUT MFA. Needed by every scenario that is not anonymous. */
  adminUsername: process.env.E2E_ADMIN_USERNAME || '',
  adminPassword: process.env.E2E_ADMIN_PASSWORD || '',
  /** Optional super admin WITHOUT MFA: unlocks scenarios that need super-admin rights. */
  superUsername: process.env.E2E_SUPERADMIN_USERNAME || '',
  superPassword: process.env.E2E_SUPERADMIN_PASSWORD || '',
  /** With E2E_STRICT=true a missing prerequisite fails the run instead of skipping the scenario. */
  strict: process.env.E2E_STRICT === 'true',
  /** Commit the pipeline expects the backend to run (health scenario only). */
  expectedCommit: (process.env.EXPECTED_COMMIT || '').slice(0, 7),
};

export const hasAdmin = () => Boolean(env.adminUsername && env.adminPassword);
export const hasSuperAdmin = () => Boolean(env.superUsername && env.superPassword);
