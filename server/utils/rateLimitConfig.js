/**
 * Reads a rate-limit ceiling from an environment variable.
 *
 * Production leaves the variables unset and keeps the defaults. A test environment can raise them so repeated
 * automation runs are not refused. A missing, non-numeric, zero or negative value falls back to the default,
 * so a typo can never switch a limiter off.
 */
const limitFromEnv = (name, fallback, env = process.env) => {
    const n = Number(env[name]);
    return Number.isInteger(n) && n > 0 ? n : fallback;
};

module.exports = { limitFromEnv };
