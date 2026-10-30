const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');

/**
 * verifyToken — extracts and verifies the JWT, then attaches the decoded
 * user to req.user.
 *
 * Token sources (in priority order):
 *   1. httpOnly cookie named "token"   ← preferred; set on login
 *   2. Authorization: Bearer <token>   ← fallback for API clients / mobile apps
 *   3. x-access-token header           ← legacy fallback
 *
 * Downstream middleware and controllers should ONLY use req.user:
 *   req.user.id            — database user ID
 *   req.user.role          — 'admin' | 'salesperson'
 *   req.user.is_super_admin — boolean (a token that claims it is re-checked against the
 *                             database, so a demoted super admin loses it at once)
 */
const verifyToken = (req, res, next) => {
    const token = req.cookies?.token
        || req.headers['authorization']?.split(' ')[1]
        || req.headers['x-access-token'];

    if (!token) {
        return res.status(403).json({ message: 'No token provided!' });
    }

    jwt.verify(token, process.env.JWT_SECRET, async (err, decoded) => {
        if (err) {
            return res.status(401).json({ message: 'Unauthorized!' });
        }
        // A pending MFA token proves the password step only — it must never
        // authenticate an ordinary request.
        if (decoded.mfaPending) {
            return res.status(401).json({ message: 'Unauthorized!' });
        }
        let isSuperAdmin = decoded.isSuperAdmin || false;
        if (isSuperAdmin) {
            // The token is valid for hours; a super admin can be demoted in the meantime.
            try {
                isSuperAdmin = (await prisma.user.count({ where: { id: decoded.id, is_super_admin: true } })) > 0;
            } catch (dbErr) {
                return next(dbErr);
            }
        }
        req.user = {
            id: decoded.id,
            role: decoded.role,
            is_super_admin: isSuperAdmin
        };
        next();
    });
};

/** Allows only users with role === 'admin'. */
const isAdmin = (req, res, next) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Require Admin Role!' });
    }
    next();
};

/** Allows only admin users who also have the super-admin flag. */
const isSuperAdmin = (req, res, next) => {
    if (req.user.role !== 'admin' || !req.user.is_super_admin) {
        return res.status(403).json({ message: 'Require Super Admin Role!' });
    }
    next();
};

module.exports = { verifyToken, isAdmin, isSuperAdmin };
