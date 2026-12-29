const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate } = require('../utils/validate');
const { JWT_EXPIRES_IN, BCRYPT_ROUNDS, SYSTEM_USER_ID, MFA_PENDING_EXPIRES_IN } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');
const mfaService = require('../services/mfaService');
const mfaCrypto = require('../utils/mfaCrypto');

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

    // 'super_admin' is a request-level role: it is stored as role 'admin' plus
    // the is_super_admin flag (the flag is what every permission check reads).
    const isSuperAdminRole = role === 'super_admin';
    const storedRole = isSuperAdminRole ? 'admin' : (role || 'salesperson');

    // Role creation permissions:
    // - Super admins can create 'super_admin', 'admin' and 'salesperson' users
    // - Regular admins can only create 'salesperson' users
    if ((role === 'admin' || isSuperAdminRole) && !req.user.is_super_admin) {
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
        data: { username, mobile, password_hash: passwordHash, role: storedRole, is_super_admin: isSuperAdminRole, shift_id: shift_id ?? null }
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.USER_REGISTERED,
        tableName: 'users',
        recordId: newUser.id,
        newValues: { username, role: newUser.role, is_super_admin: newUser.is_super_admin, shift_id: newUser.shift_id },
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

    // Password is proven. Admins with MFA on (or required by a super admin)
    // don't get a session yet — they get a short-lived pending token that only
    // the /mfa/* endpoints accept (verifyToken rejects it).
    if (user.role === 'admin' && user.mfa_enabled) {
        return res.status(200).send({ mfaVerifyRequired: true, mfaToken: signPendingToken(user.id) });
    }
    if (user.role === 'admin' && user.mfa_required) {
        return res.status(200).send({ mfaSetupRequired: true, mfaToken: signPendingToken(user.id) });
    }

    await respondWithSession(req, res, user);
});

/** Short-lived token that proves the password step only; carries no `id`/`role`. */
function signPendingToken(userId) {
    return jwt.sign({ mfaUserId: userId, mfaPending: true }, process.env.JWT_SECRET, {
        expiresIn: MFA_PENDING_EXPIRES_IN
    });
}

/**
 * Issues the real session — signs the JWT, sets the cookie, writes the LOGIN
 * audit row, fires the login Slack card and responds. Shared by the plain
 * login path, MFA verify, and completing a forced enrollment (`extra` is
 * merged into the body, e.g. the freshly issued backup codes).
 */
async function respondWithSession(req, res, user, extra = {}) {
    // For the request log: who signed in (there is no req.user yet).
    res.locals.signedIn = { id: user.id, role: user.role };
    const token = jwt.sign(
        { id: user.id, role: user.role, isSuperAdmin: user.is_super_admin },
        process.env.JWT_SECRET,
        { expiresIn: JWT_EXPIRES_IN }
    );

    // Set token as httpOnly cookie (defence-in-depth for browsers that honour it).
    res.cookie('token', token, cookieOptions);
    // Readable by script on purpose: cookie-only callers echo it in X-CSRF-Token (middleware/csrf.middleware.js).
    res.cookie('csrfToken', crypto.randomBytes(32).toString('hex'), { ...cookieOptions, httpOnly: false });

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
        accessToken: token,
        ...extra
    });
}

/**
 * Decodes a pending mfaToken handed back by login() and loads its user.
 * Shared by mfaLogin / mfaSetupRequired / mfaConfirmRequired — none of them
 * have a full session yet, only this token.
 */
async function resolvePendingUser(mfaToken) {
    let decoded;
    try {
        decoded = jwt.verify(mfaToken, process.env.JWT_SECRET);
    } catch {
        throw new AppError('MFA session expired. Please log in again.', 401);
    }
    if (!decoded.mfaPending || !decoded.mfaUserId) {
        throw new AppError('Invalid MFA session. Please log in again.', 401);
    }

    const user = await prisma.user.findUnique({
        where: { id: decoded.mfaUserId },
        include: { shift: true }
    });
    if (!user || !user.is_active || user.role !== 'admin') {
        throw new AppError('MFA session is no longer valid. Please log in again.', 401);
    }
    return user;
}

/**
 * POST /auth/mfa/verify
 * Completes a login that login() paused for an already-enrolled admin:
 * the pending mfaToken plus a live 6-digit TOTP code or a one-time backup code.
 */
const mfaLogin = asyncHandler(async (req, res) => {
    const data = validate(schemas.verifyMfaLogin, req, res);
    if (!data) return;

    const user = await resolvePendingUser(data.mfaToken);
    if (!user.mfa_enabled) {
        throw new AppError('MFA session is no longer valid. Please log in again.', 401);
    }

    const result = await mfaService.verifyLoginCode(user, data.code);
    if (!result.ok) {
        await createAuditLog({
            userId: user.id,
            action: AUDIT_ACTIONS.MFA_FAILED,
            tableName: 'users',
            recordId: user.id,
            ipAddress: req.ip,
            outcome: 'FAILURE'
        });
        void notifySlack(SLACK_EVENTS.MFA_FAILED, { username: user.username, ip: req.ip });
        throw new AppError('Invalid authentication code', 401);
    }

    if (result.usedBackupCode) {
        // Backup codes are single-use — drop the one just consumed.
        await prisma.user.update({
            where: { id: user.id },
            data: { mfa_backup_codes: result.remainingBackupCodes }
        });
    }
    await respondWithSession(req, res, user);
});

/**
 * POST /auth/mfa/setup-required
 * First step of a FORCED enrollment (a super admin set mfa_required but the
 * account was never enrolled): generates a pending secret and returns the QR.
 */
const mfaSetupRequired = asyncHandler(async (req, res) => {
    const data = validate(schemas.mfaSetupToken, req, res);
    if (!data) return;

    const user = await resolvePendingUser(data.mfaToken);
    if (!user.mfa_required || user.mfa_enabled) {
        throw new AppError('MFA session is no longer valid. Please log in again.', 401);
    }

    const secret = mfaService.generateSecret();
    const { otpauth, qrCodeDataUrl } = await mfaService.buildEnrollment(user.username, secret);

    // Stored encrypted immediately; mfa_enabled flips only once a live code proves it.
    await prisma.user.update({
        where: { id: user.id },
        data: { mfa_secret: mfaCrypto.encrypt(secret) }
    });

    res.status(200).send({ otpauth, qrCodeDataUrl });
});

/**
 * POST /auth/mfa/confirm-required
 * Second step of forced enrollment — verifies the code, turns MFA on and
 * issues the real session (completing this IS completing the login). Backup
 * codes are returned once, alongside the session.
 */
const mfaConfirmRequired = asyncHandler(async (req, res) => {
    const data = validate(schemas.confirmRequiredMfa, req, res);
    if (!data) return;

    const user = await resolvePendingUser(data.mfaToken);
    if (!user.mfa_required || user.mfa_enabled || !user.mfa_secret) {
        throw new AppError('MFA session is no longer valid. Please log in again.', 401);
    }

    const secret = mfaCrypto.decrypt(user.mfa_secret);
    if (!(await mfaService.verifyEnrollmentCode(secret, data.code))) {
        await createAuditLog({
            userId: user.id,
            action: AUDIT_ACTIONS.MFA_FAILED,
            tableName: 'users',
            recordId: user.id,
            ipAddress: req.ip,
            outcome: 'FAILURE'
        });
        void notifySlack(SLACK_EVENTS.MFA_FAILED, { username: user.username, ip: req.ip });
        throw new AppError('Invalid code. Please try again.', 400);
    }

    const backupCodes = mfaService.generateBackupCodes();
    const hashedCodes = await mfaService.hashBackupCodes(backupCodes);
    const updated = await prisma.user.update({
        where: { id: user.id },
        data: { mfa_enabled: true, mfa_backup_codes: hashedCodes },
        include: { shift: true }
    });

    await createAuditLog({
        userId: user.id,
        action: AUDIT_ACTIONS.MFA_ENABLED,
        tableName: 'users',
        recordId: user.id,
        ipAddress: req.ip
    });
    void notifySlack(SLACK_EVENTS.MFA_ENABLED, {
        username: user.username,
        requiredBy: 'Required by a super admin'
    });

    await respondWithSession(req, res, updated, { backupCodes });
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
    res.clearCookie('csrfToken', {
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'
    });
    res.status(200).send({ message: 'Logged out successfully' });
});

module.exports = { register, login, mfaLogin, mfaSetupRequired, mfaConfirmRequired, logout };
