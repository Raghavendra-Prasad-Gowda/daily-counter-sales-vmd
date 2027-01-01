/**
 * CSRF protection. The session cookie is sent by the browser on its own, so a state-changing request
 * that relies on it must also echo the CSRF cookie in the X-CSRF-Token header, which another site cannot
 * read or forge. Requests carrying the token in a header (the web client) need nothing extra: a
 * cross-site page cannot add that header without passing CORS.
 */
const crypto = require('crypto');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
// Signing in cannot use an existing session, and a stale cookie must not block it. The crash beacon changes
// nothing and must get through whatever state the session is in.
const EXEMPT_PATHS = new Set([
    '/api/auth/login', '/api/auth/mfa/verify', '/api/auth/mfa/setup-required', '/api/auth/mfa/confirm-required',
    '/api/errors/client'
]);

const tokensEqual = (expected, given) => {
    if (!expected || !given) return false;
    const a = Buffer.from(String(expected));
    const b = Buffer.from(String(given));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const csrfProtection = (req, res, next) => {
    if (SAFE_METHODS.has(req.method) || !req.cookies?.token) return next();
    if (req.headers['authorization'] || req.headers['x-access-token']) return next();
    if (EXEMPT_PATHS.has(req.path.replace(/\/$/, '').toLowerCase())) return next();
    if (tokensEqual(req.cookies.csrfToken, req.headers['x-csrf-token'])) return next();
    return res.status(403).json({ message: 'CSRF token missing or invalid' });
};

module.exports = csrfProtection;
