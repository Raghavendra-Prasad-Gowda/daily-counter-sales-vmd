const bcrypt = require('bcrypt');
const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId } = require('../utils/validate');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');
const mfaService = require('../services/mfaService');
const mfaCrypto = require('../utils/mfaCrypto');

// ─── Self-service (always the calling super admin's own account) ──────────────
// Routes are guarded by [verifyToken, isSuperAdmin]. None of these take a
// target :id — a super admin enrols/disables their OWN second factor here.

const getStatus = asyncHandler(async (req, res) => {
    const me = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: { mfa_enabled: true }
    });
    if (!me) throw new AppError('User not found', 404);
    res.status(200).send({ mfaEnabled: me.mfa_enabled });
});

const setup = asyncHandler(async (req, res) => {
    const me = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!me) throw new AppError('User not found', 404);
    if (me.mfa_enabled) throw new AppError('MFA is already enabled. Disable it first to re-enroll.', 400);

    const secret = mfaService.generateSecret();
    const { otpauth, qrCodeDataUrl } = await mfaService.buildEnrollment(me.username, secret);

    // Stored encrypted immediately, but mfa_enabled stays false until confirm()
    // proves a live code — an abandoned setup just leaves an unused secret.
    await prisma.user.update({
        where: { id: me.id },
        data: { mfa_secret: mfaCrypto.encrypt(secret) }
    });

    res.status(200).send({ otpauth, qrCodeDataUrl });
});

const confirm = asyncHandler(async (req, res) => {
    const data = validate(schemas.confirmMfa, req, res);
    if (!data) return;

    const me = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!me) throw new AppError('User not found', 404);
    if (!me.mfa_secret) throw new AppError('Start MFA setup first', 400);
    if (me.mfa_enabled) throw new AppError('MFA is already enabled', 400);

    const secret = mfaCrypto.decrypt(me.mfa_secret);
    if (!(await mfaService.verifyEnrollmentCode(secret, data.code))) {
        throw new AppError('Invalid code. Please try again.', 400);
    }

    const backupCodes = mfaService.generateBackupCodes();
    const hashedCodes = await mfaService.hashBackupCodes(backupCodes);
    await prisma.user.update({
        where: { id: me.id },
        data: { mfa_enabled: true, mfa_backup_codes: hashedCodes }
    });

    await createAuditLog({
        userId: me.id,
        action: AUDIT_ACTIONS.MFA_ENABLED,
        tableName: 'users',
        recordId: me.id,
        ipAddress: req.ip
    });
    void notifySlack(SLACK_EVENTS.MFA_ENABLED, { username: me.username });

    // Returned once, in plaintext — the hashed copy can never be shown again.
    res.status(200).send({ backupCodes });
});

const disable = asyncHandler(async (req, res) => {
    const data = validate(schemas.disableMfa, req, res);
    if (!data) return;

    const me = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!me) throw new AppError('User not found', 404);

    const valid = await bcrypt.compare(data.password, me.password_hash);
    if (!valid) throw new AppError('Password is incorrect', 401);

    await prisma.user.update({
        where: { id: me.id },
        data: { mfa_enabled: false, mfa_secret: null, mfa_backup_codes: [] }
    });

    await createAuditLog({
        userId: me.id,
        action: AUDIT_ACTIONS.MFA_DISABLED,
        tableName: 'users',
        recordId: me.id,
        ipAddress: req.ip
    });
    void notifySlack(SLACK_EVENTS.MFA_DISABLED, { username: me.username });

    res.status(200).send({ message: 'MFA disabled' });
});

// ─── Super admin acting on ANOTHER admin's account ────────────────────────────

const setRequired = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'User ID');
    const data = validate(schemas.setMfaRequired, req, res);
    if (!data) return;

    // Managing your OWN MFA goes through the self-service endpoints above.
    if (req.user.id === id) {
        throw new AppError('Use your own MFA settings to manage your MFA', 400);
    }

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) throw new AppError('User not found', 404);
    if (target.role !== 'admin') {
        throw new AppError('MFA is only available for admin accounts', 400);
    }

    // Lifting the requirement also fully turns MFA off for that account: an
    // admin has no self-service way to disable it once enrolled. Setting it
    // only sets the policy; enrollment happens at their next login.
    const updateData = data.required
        ? { mfa_required: true }
        : { mfa_required: false, mfa_enabled: false, mfa_secret: null, mfa_backup_codes: [] };

    const user = await prisma.user.update({
        where: { id },
        data: updateData,
        select: { id: true, username: true, mfa_enabled: true, mfa_required: true }
    });

    await createAuditLog({
        userId: req.user.id,
        action: data.required ? AUDIT_ACTIONS.MFA_REQUIRED_SET : AUDIT_ACTIONS.MFA_REQUIRED_UNSET,
        tableName: 'users',
        recordId: id,
        newValues: { mfa_required: data.required },
        ipAddress: req.ip
    });
    void notifySlack(data.required ? SLACK_EVENTS.MFA_REQUIRED_SET : SLACK_EVENTS.MFA_REQUIRED_UNSET, {
        username: target.username,
        actorId: req.user.id
    });

    res.status(200).send({ message: 'MFA requirement updated', user });
});

module.exports = { getStatus, setup, confirm, disable, setRequired };
