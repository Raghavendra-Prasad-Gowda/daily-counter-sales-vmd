const bcrypt = require('bcrypt');
const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate } = require('../utils/validate');
const { BCRYPT_ROUNDS, DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');

// Get current user profile
const getProfile = asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: {
            id: true,
            username: true,
            mobile: true,
            role: true,
            is_super_admin: true,
            created_at: true
        }
    });

    if (!user) throw new AppError('User not found', 404);

    res.status(200).json(user);
});

// Update user profile
const updateProfile = asyncHandler(async (req, res) => {
    const data = validate(schemas.updateProfile, req, res);
    if (!data) return;
    const { username, mobile } = data;

    const currentUser = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: { role: true, username: true }
    });

    if (!currentUser) throw new AppError('User not found', 404);

    // Salesperson users cannot change their username
    if (currentUser.role === 'salesperson' && username && username !== currentUser.username) {
        throw new AppError('Salespeople cannot change their username. Contact an admin.', 403);
    }

    const updateData = {};
    if (username && currentUser.role !== 'salesperson') updateData.username = username;
    if (mobile !== undefined) updateData.mobile = mobile;

    const user = await prisma.user.update({
        where: { id: req.user.id },
        data: updateData,
        select: {
            id: true,
            username: true,
            mobile: true,
            role: true,
            is_super_admin: true
        }
    }).catch(error => {
        if (error.code === 'P2002') throw new AppError('Username already exists', 400);
        throw error;
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.PROFILE_UPDATED,
        tableName: 'users',
        recordId: req.user.id,
        oldValues: { username: currentUser.username },
        newValues: { username: user.username, mobile: user.mobile },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.PROFILE_UPDATED, {
        userId: req.user.id,
        username: user.username,
        mobile: user.mobile
    });

    res.status(200).json(user);
});

// Change password
const changePassword = asyncHandler(async (req, res) => {
    const data = validate(schemas.changePassword, req, res);
    if (!data) return;
    const { currentPassword, newPassword } = data;

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) throw new AppError('User not found', 404);

    const isValidPassword = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isValidPassword) {
        throw new AppError('Current password is incorrect', 400);
    }

    const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await prisma.user.update({
        where: { id: req.user.id },
        data: { password_hash: hashedPassword }
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.PASSWORD_CHANGED,
        tableName: 'users',
        recordId: req.user.id,
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.PASSWORD_CHANGED, { userId: req.user.id });

    res.status(200).json({ message: 'Password changed successfully' });
});

// Get app settings
const getAppSettings = asyncHandler(async (req, res) => {
    const settings = await prisma.appSettings.findMany();

    const settingsObj = {};
    settings.forEach(setting => {
        try {
            settingsObj[setting.setting_key] = JSON.parse(setting.setting_value);
        } catch {
            settingsObj[setting.setting_key] = setting.setting_value;
        }
    });

    res.status(200).json(settingsObj);
});

// Update app settings
const updateAppSettings = asyncHandler(async (req, res) => {
    const settings = validate(schemas.updateAppSettings, req, res);
    if (!settings) return;

    const updates = [];
    for (const [key, value] of Object.entries(settings)) {
        const settingValue = typeof value === 'object' ? JSON.stringify(value) : String(value);

        updates.push(
            prisma.appSettings.upsert({
                where: { setting_key: key },
                update: { setting_value: settingValue, updated_by: req.user.id },
                create: { setting_key: key, setting_value: settingValue, updated_by: req.user.id }
            })
        );
    }

    await prisma.$transaction(updates, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.SETTINGS_UPDATED,
        tableName: 'app_settings',
        newValues: { keys_updated: Object.keys(settings) },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.SETTINGS_UPDATED, {
        keysUpdated: Object.keys(settings),
        actorId: req.user.id
    });

    res.status(200).json({ message: 'Settings updated successfully' });
});

module.exports = {
    getProfile,
    updateProfile,
    changePassword,
    getAppSettings,
    updateAppSettings
};
