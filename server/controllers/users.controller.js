const bcrypt = require('bcrypt');
const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId } = require('../utils/validate');
const { BCRYPT_ROUNDS } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');

const getAllUsers = asyncHandler(async (req, res) => {
    // Build filter criteria based on user role
    const where = {};

    // If user is NOT a super admin, hide all super admin accounts
    if (!req.user.is_super_admin) {
        where.is_super_admin = false;
    }

    // Exclude the current logged-in user (they can manage their profile in Settings)
    where.NOT = { id: req.user.id };

    const users = await prisma.user.findMany({
        where,
        select: {
            id: true,
            username: true,
            mobile: true,
            role: true,
            shift_id: true,
            shift: { select: { id: true, name: true, login_time: true } },
            is_super_admin: true,
            is_active: true,
            mfa_enabled: true,
            mfa_required: true,
            created_at: true
        },
        orderBy: { id: 'asc' }
    });
    res.status(200).send(users);
});

const updateUser = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'User ID');

    const data = validate(schemas.updateUser, req, res);
    if (!data) return;
    const { username, mobile, role: requestedRole, shift_id, is_active } = data;
    // 'super_admin' is a request-level role: stored as role 'admin' + is_super_admin.
    const promoteToSuperAdmin = requestedRole === 'super_admin';
    const role = promoteToSuperAdmin ? 'admin' : requestedRole;

    // Get the user being updated to check if they're a super admin
    const userToUpdate = await prisma.user.findUnique({
        where: { id },
        select: { is_super_admin: true, role: true, username: true, mobile: true, shift_id: true, is_active: true }
    });

    if (!userToUpdate) throw new AppError('User not found', 404);

    // Regular admins cannot edit super admin accounts
    if (userToUpdate.is_super_admin && !req.user.is_super_admin) {
        throw new AppError('You do not have permission to edit this user', 403);
    }

    // A super admin can be demoted to admin (and only to admin), by another super admin.
    // Not themselves (that could leave no super admin) and not the root super admin (named by
    // ROOT_SUPER_ADMIN_USERNAME), which the startup seed would simply promote again.
    const demoteToAdmin = userToUpdate.is_super_admin && requestedRole === 'admin';
    if (userToUpdate.is_super_admin && requestedRole === 'salesperson') {
        throw new AppError('A super admin can only be changed to Admin. Change them to Admin first, then to Salesperson.', 400);
    }
    if (demoteToAdmin && id === req.user.id) {
        throw new AppError('You cannot demote yourself. Ask another super admin to do it.', 400);
    }
    if (demoteToAdmin && userToUpdate.username === process.env.ROOT_SUPER_ADMIN_USERNAME) {
        throw new AppError('The root super admin account cannot be demoted.', 400);
    }

    // Role update permissions:
    // - Only super admins can set role to 'admin' or 'super_admin'
    // - Regular admins can only set role to 'salesperson'
    if (role === 'admin' && !req.user.is_super_admin) {
        throw new AppError('Only super admins can promote users to admin role', 403);
    }
    if (role && !req.user.is_super_admin && role !== 'salesperson') {
        throw new AppError('You can only assign salesperson role', 403);
    }

    // Check if username already exists (if changing username)
    if (username) {
        const existingUser = await prisma.user.findFirst({
            where: { username, NOT: { id } }
        });
        if (existingUser) throw new AppError('Username already exists', 400);
    }

    // Demoting an admin to salesperson must wipe any MFA state — salespersons
    // have no MFA UI, so a stray flag would be invisible and unfixable.
    const clearMfa = role === 'salesperson' && userToUpdate.role === 'admin'
        ? { mfa_enabled: false, mfa_required: false, mfa_secret: null, mfa_backup_codes: [] }
        : {};

    const updatedUser = await prisma.user.update({
        where: { id },
        data: { username, mobile, role, shift_id: shift_id !== undefined ? shift_id : undefined, is_active, ...(promoteToSuperAdmin ? { is_super_admin: true } : {}), ...(demoteToAdmin ? { is_super_admin: false } : {}), ...clearMfa },
        select: {
            id: true,
            username: true,
            mobile: true,
            role: true,
            shift_id: true,
            shift: { select: { id: true, name: true, login_time: true } },
            is_super_admin: true,
            is_active: true,
            created_at: true,
            updated_at: true
        }
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.USER_UPDATED,
        tableName: 'users',
        recordId: id,
        oldValues: {
            username: userToUpdate.username,
            mobile: userToUpdate.mobile,
            role: userToUpdate.role,
            shift_id: userToUpdate.shift_id,
            is_active: userToUpdate.is_active,
            ...(demoteToAdmin && { is_super_admin: true })
        },
        newValues: {
            username: updatedUser.username,
            mobile: updatedUser.mobile,
            role: updatedUser.role,
            shift_id: updatedUser.shift_id,
            is_active: updatedUser.is_active,
            ...(demoteToAdmin && { is_super_admin: false })
        },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.USER_UPDATED, {
        targetUsername: updatedUser.username,
        actorId: req.user.id,
        oldUsername:  userToUpdate.username,
        newUsername:  updatedUser.username,
        oldRole:      userToUpdate.role,
        newRole:      updatedUser.role,
        oldIsActive:  userToUpdate.is_active,
        newIsActive:  updatedUser.is_active,
        oldShiftId:   userToUpdate.shift_id,
        newShiftId:   updatedUser.shift_id
    });

    res.status(200).send({ message: 'User updated successfully', user: updatedUser });
});

const resetPassword = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'User ID');

    const data = validate(schemas.resetPassword, req, res);
    if (!data) return;
    const { password } = data;

    // Regular admins must not be able to take over a super admin account by
    // resetting its password (mirrors the protection in updateUser).
    const target = await prisma.user.findUnique({
        where: { id },
        select: { is_super_admin: true }
    });
    if (!target) throw new AppError('User not found', 404);
    if (target.is_super_admin && !req.user.is_super_admin) {
        throw new AppError('You do not have permission to reset this user\'s password', 403);
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    await prisma.user.update({
        where: { id },
        data: { password_hash: passwordHash }
    }).catch(error => {
        if (error.code === 'P2025') throw new AppError('User not found', 404);
        throw error;
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.PASSWORD_RESET,
        tableName: 'users',
        recordId: id,
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.USER_PASSWORD_RESET, {
        targetId: id,
        actorId: req.user.id
    });

    res.status(200).send({ message: 'Password reset successfully' });
});

const deleteUser = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'User ID');

    // Get the user to check if they're a super admin
    const userToDelete = await prisma.user.findUnique({
        where: { id },
        select: {
            username: true,
            is_super_admin: true,
            _count: {
                select: {
                    inventory_entries: true,
                    inventory_locks: true,
                    audit_logs: true
                }
            }
        }
    });

    if (!userToDelete) throw new AppError('User not found', 404);

    // Prevent deleting super admin users
    if (userToDelete.is_super_admin) {
        throw new AppError('Cannot delete super admin users. Please deactivate the account instead.', 403);
    }

    // Check if user has related records — hard delete would break referential integrity
    const hasRelatedRecords =
        userToDelete._count.inventory_entries > 0 ||
        userToDelete._count.inventory_locks > 0 ||
        userToDelete._count.audit_logs > 0;

    if (hasRelatedRecords) {
        throw new AppError(
            `Cannot delete user '${userToDelete.username}' because they have associated records. ` +
            `Please deactivate the account instead.`,
            400
        );
    }

    await prisma.user.delete({ where: { id } });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.USER_DELETED,
        tableName: 'users',
        recordId: id,
        oldValues: { username: userToDelete.username },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.USER_DELETED, {
        targetUsername: userToDelete.username,
        actorId: req.user.id
    });

    res.status(200).send({ message: 'User deleted successfully' });
});

module.exports = {
    getAllUsers,
    updateUser,
    resetPassword,
    deleteUser
};
