const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');

/**
 * verifyToken — extracts and verifies the JWT, checks the account against the database, then attaches
 * the user to req.user.
 *
 * Token sources (in priority order):
 *   1. httpOnly cookie named "token"   ← preferred; set on login
 *   2. Authorization: Bearer <token>   ← fallback for API clients / mobile apps
 *   3. x-access-token header           ← legacy fallback
 *
 * A token lasts for hours, so every request re-checks it: an account that has been deactivated, deleted,
 * given another role or given a new password since sign-in gets 401 and has to sign in again.
 *
 * Downstream middleware and controllers should ONLY use req.user:
 *   req.user.id            — database user ID
 *   req.user.role          — 'admin' | 'salesperson'
 *   req.user.is_super_admin — boolean (false as soon as the flag is removed in the database)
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
        try {
            const current = await prisma.user.count({
                where: { id: decoded.id, role: decoded.role, is_active: true, token_version: decoded.tv ?? 0 }
            });
            if (current === 0) {
                return res.status(401).json({ message: 'Unauthorized!' });
            }
            if (isSuperAdmin) {
                isSuperAdmin = (await prisma.user.count({ where: { id: decoded.id, is_super_admin: true } })) > 0;
            }
        } catch (dbErr) {
            return next(dbErr);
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

/** Allows only salespersons, and attaches their current shift (verifyToken has checked the account). */
const isSalesperson = async (req, res, next) => {
    if (req.user.role !== 'salesperson') {
        return res.status(403).json({ message: 'Require Salesperson Role!' });
    }
    try {
        const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { shift_id: true } });
        req.user.shift_id = user?.shift_id ?? null;
    } catch (dbErr) {
        return next(dbErr);
    }
    next();
};

module.exports = { verifyToken, isAdmin, isSuperAdmin, isSalesperson };
