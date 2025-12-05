const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const bcrypt = require('bcrypt');

const getAllUsers = async (req, res) => {
    try {
        const users = await prisma.user.findMany({
            select: {
                id: true,
                username: true,
                email: true,
                role: true,
                is_super_admin: true,
                is_active: true,
                created_at: true
            },
            orderBy: { id: 'asc' }
        });
        res.status(200).send(users);
    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Internal server error" });
    }
};

const updateUser = async (req, res) => {
    try {
        const { id } = req.params;
        const { username, email, role, is_active } = req.body;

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
                email,
                role,
                is_active
            }
        });

        res.status(200).send({ message: "User updated successfully", user: updatedUser });
    } catch (error) {
        console.error(error);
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
        console.error(error);
        res.status(500).send({ message: "Internal server error" });
    }
};

const deleteUser = async (req, res) => {
    try {
        const { id } = req.params;
        await prisma.user.delete({
            where: { id: parseInt(id) }
        });
        res.status(200).send({ message: "User deleted successfully" });
    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Internal server error" });
    }
};

module.exports = {
    getAllUsers,
    updateUser,
    resetPassword,
    deleteUser
};
