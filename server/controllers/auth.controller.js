const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate } = require('../utils/validate');
const { JWT_EXPIRES_IN, BCRYPT_ROUNDS, SYSTEM_USER_ID } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');

// Cookie is SameSite=None + Secure in production (cross-origin: Vercel → Render),
// SameSite=Lax in development (same-host localhost).
const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: JWT_EXPIRES_IN * 1000 // convert seconds → milliseconds
};

const register = asyncHandler(async (req, res) => {
    const data = validate(schemas.register, req, res);
    if (!data) return;

    const { username, mobile, password, role, shift_id } = data;

    // Role creation permissions:
    // - Super admins can create 'admin' and 'salesperson' users
    // - Regular admins can only create 'salesperson' users
    if (role === 'admin' && !req.user.is_super_admin) {
        throw new AppError('Only super admins can create admin users', 403);
    }
    if (!req.user.is_super_admin && role !== 'salesperson') {
        throw new AppError('You can only create salesperson users', 403);
    }

    const existingUser = await prisma.user.findUnique({ where: { username } });
    if (existingUser) {
        throw new AppError('Username already exists', 400);
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const newUser = await prisma.user.create({
        data: { username, mobile, password_hash: passwordHash, role: role || 'salesperson', shift_id: shift_id ?? null }
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.USER_REGISTERED,
        tableName: 'users',
        recordId: newUser.id,
        newValues: { username, role: newUser.role, shift_id: newUser.shift_id },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.USER_REGISTERED, {
        username: newUser.username,
        role: newUser.role,
        shiftId: newUser.shift_id,
        registeredById: req.user.id
    });

    res.status(201).send({ message: 'User registered successfully' });
});

const login = asyncHandler(async (req, res) => {
    const data = validate(schemas.login, req, res);
    if (!data) return;

    const { username, password } = data;
    const user = await prisma.user.findUnique({ where: { username }, include: { shift: true } });

    // Generic message for non-existent user — do not reveal whether the
    // username or the password was wrong (prevents username enumeration).
    if (!user) {
        await createAuditLog({
            userId: SYSTEM_USER_ID,
            action: AUDIT_ACTIONS.FAILED_LOGIN,
            tableName: 'users',
            newValues: { attempted_username: username },
            ipAddress: req.ip,
            outcome: 'FAILURE'
        });
        void notifySlack(SLACK_EVENTS.FAILED_LOGIN, {
            attemptedUsername: username,
            ip: req.ip,
            reason: 'Invalid credentials'
        });
        throw new AppError('Invalid username or password', 401);
    }

    if (!user.is_active) {
        await createAuditLog({
            userId: user.id,
            action: AUDIT_ACTIONS.FAILED_LOGIN,
            tableName: 'users',
            recordId: user.id,
            newValues: { reason: 'account_inactive' },
            ipAddress: req.ip,
            outcome: 'FAILURE'
        });
        void notifySlack(SLACK_EVENTS.FAILED_LOGIN, {
            attemptedUsername: user.username,
            ip: req.ip,
            reason: 'Account inactive'
        });
        throw new AppError('Account is inactive', 401);
    }

    const passwordIsValid = await bcrypt.compare(password, user.password_hash);
    if (!passwordIsValid) {
        await createAuditLog({
            userId: user.id,
            action: AUDIT_ACTIONS.FAILED_LOGIN,
            tableName: 'users',
            recordId: user.id,
            newValues: { reason: 'wrong_password' },
            ipAddress: req.ip,
            outcome: 'FAILURE'
        });
        void notifySlack(SLACK_EVENTS.FAILED_LOGIN, {
            attemptedUsername: user.username,
            ip: req.ip,
            reason: 'Invalid credentials'
        });
        throw new AppError('Invalid username or password', 401);
    }

    const token = jwt.sign(
        { id: user.id, role: user.role, isSuperAdmin: user.is_super_admin },
        process.env.JWT_SECRET,
        { expiresIn: JWT_EXPIRES_IN }
    );

    // Set token as httpOnly cookie (defence-in-depth for browsers that honour it).
    res.cookie('token', token, cookieOptions);

    await createAuditLog({
        userId: user.id,
        action: AUDIT_ACTIONS.LOGIN,
        tableName: 'users',
        recordId: user.id,
        ipAddress: req.ip
    });

    if (user.role === 'admin') {
        void notifySlack(SLACK_EVENTS.ADMIN_LOGIN, {
            username: user.username,
            isSuperAdmin: user.is_super_admin,
            ip: req.ip
        });
    } else {
        void notifySlack(SLACK_EVENTS.SALESPERSON_LOGIN, {
            username: user.username,
            shiftName: user.shift?.name || null,
            ip: req.ip
        });
    }

    // Also return the token in the body so the client can send it as an
    // Authorization header. Cross-origin cookie policies (Safari ITP, Chrome
    // Privacy Sandbox) block httpOnly cookies when the frontend (Vercel) and
    // backend (Render) are on different domains, so the Authorization header
    // is the primary auth mechanism in production.
    res.status(200).send({
        id: user.id,
        username: user.username,
        mobile: user.mobile,
        role: user.role,
        isSuperAdmin: user.is_super_admin,
        shift: user.shift ? {
            id: user.shift.id,
            name: user.shift.name,
            login_time: user.shift.login_time,
            display_order: user.shift.display_order,
            is_last_shift: user.shift.is_last_shift
        } : null,
        accessToken: token
    });
});

const logout = asyncHandler(async (req, res) => {
    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.LOGOUT,
        tableName: 'users',
        recordId: req.user.id,
        ipAddress: req.ip
    });

    if (req.user.role === 'admin') {
        void notifySlack(SLACK_EVENTS.ADMIN_LOGOUT, {
            userId: req.user.id,
            isSuperAdmin: req.user.is_super_admin,
            ip: req.ip
        });
    } else {
        void notifySlack(SLACK_EVENTS.SALESPERSON_LOGOUT, {
            userId: req.user.id,
            ip: req.ip
        });
    }

    // Clear the cookie by overwriting it with an already-expired one
    res.clearCookie('token', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'
    });
    res.status(200).send({ message: 'Logged out successfully' });
});

module.exports = { register, login, logout };
