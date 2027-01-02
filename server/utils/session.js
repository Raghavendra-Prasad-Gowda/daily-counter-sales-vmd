const jwt = require('jsonwebtoken');
const { JWT_EXPIRES_IN } = require('./constants');

// Cookie is SameSite=None + Secure in production (cross-origin: Vercel → Render),
// SameSite=Lax in development (same-host localhost).
const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: JWT_EXPIRES_IN * 1000 // convert seconds → milliseconds
};

/**
 * Signs a session token for `user` and sets it as the httpOnly cookie. `tv` is the account's token_version:
 * changing the password raises it, and verifyToken refuses every token that carries an older one.
 */
function issueSessionToken(res, user) {
    const token = jwt.sign(
        { id: user.id, role: user.role, isSuperAdmin: user.is_super_admin, tv: user.token_version ?? 0 },
        process.env.JWT_SECRET,
        { expiresIn: JWT_EXPIRES_IN }
    );
    res.cookie('token', token, cookieOptions);
    return token;
}

module.exports = { cookieOptions, issueSessionToken };
