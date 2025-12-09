const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const logger = require('../config/logger');

const bcrypt = require('bcrypt');

const getAllUsers = async (req, res) => {
    try {
        const users = await prisma.user.findMany({
            select: {
                id: true,
                username: true,
                mobile: true,
                role: true,
                is_super_admin: true,
                is_active: true,
                created_at: true
            },
            orderBy: { id: 'asc' }
        });
        res.status(200).send(users);
    } catch (error) {
        logger.error('Error in getAllUsers:', error);
        res.status(500).send({ message: "Internal server error" });
    }
};

const updateUser = async (req, res) => {
    try {
        const { id } = req.params;
        const { username, mobile, role, is_active } = req.body;

        // Only super admins can promote users to admin role
        if (role === 'admin' && !req.isSuperAdmin) {
            return res.status(403).send({ message: "Only super admins can create or promote admin users" });
        }

        // Check if username already exists (if changing username)
        if (username) {
            const existingUser = await prisma.user.findFirst({
                where: {
                    username,
                    NOT: { id: parseInt(id) }
                }
            });
            if (existingUser) {
                return res.status(400).send({ message: "Username already exists" });
            }
        }

        const updatedUser = await prisma.user.update({
            where: { id: parseInt(id) },
            data: {
                username,
                mobile,
                role,
                is_active
            }
        });

        res.status(200).send({ message: "User updated successfully", user: updatedUser });
    } catch (error) {
        logger.error('Error in updateUser:', error);
        res.status(500).send({ message: "Internal server error" });
    }
};

const resetPassword = async (req, res) => {
    try {
        const { id } = req.params;
        const { password } = req.body;

        if (!password || password.length < 6) {
            return res.status(400).send({ message: "Password must be at least 6 characters long" });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        await prisma.user.update({
            where: { id: parseInt(id) },
            data: { password_hash: passwordHash }
        });

        res.status(200).send({ message: "Password reset successfully" });
    } catch (error) {
        logger.error('Error in resetPassword:', error);
        res.status(500).send({ message: "Internal server error" });
    }
};

const deleteUser = async (req, res) => {
    try {
        const { id } = req.params;

        // Get the user to check if they're a super admin
        const userToDelete = await prisma.user.findUnique({
            where: { id: parseInt(id) },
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

        if (!userToDelete) {
            return res.status(404).send({ message: "User not found" });
        }

        // Prevent deleting super admin users
        if (userToDelete.is_super_admin) {
            return res.status(403).send({
                message: "Cannot delete super admin users. Please deactivate the account instead."
            });
        }

        // Check if user has related records
        const hasRelatedRecords =
            userToDelete._count.inventory_entries > 0 ||
            userToDelete._count.inventory_locks > 0 ||
            userToDelete._count.audit_logs > 0;

        if (hasRelatedRecords) {
            return res.status(400).send({
                message: `Cannot delete user '${userToDelete.username}' because they have associated records (${userToDelete._count.inventory_entries} inventory entries, ${userToDelete._count.inventory_locks} locks, ${userToDelete._count.audit_logs} audit logs). Please deactivate the account instead.`
            });
        }

        // Safe to delete
        await prisma.user.delete({
            where: { id: parseInt(id) }
        });

        res.status(200).send({ message: "User deleted successfully" });
    } catch (error) {
        logger.error('Error in deleteUser:', error);

        // Handle Prisma foreign key constraint errors
        if (error.code === 'P2003') {
            res.status(400).send({
                message: "Cannot delete user because they have associated records. Please deactivate the account instead."
            });
        } else {
            res.status(500).send({ message: "Internal server error" });
        }
    }
};

module.exports = {
    getAllUsers,
    updateUser,
    resetPassword,
    deleteUser
};
