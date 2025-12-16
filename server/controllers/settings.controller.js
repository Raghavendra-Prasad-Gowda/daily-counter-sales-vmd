const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const prisma = new PrismaClient();

// Get current user profile
const getProfile = async (req, res) => {
    try {
        const userId = req.user.id;
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                username: true,
                mobile: true,
                role: true,
                is_super_admin: true,
                created_at: true
            }
        });

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        res.status(200).json(user);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// Update user profile
const updateProfile = async (req, res) => {
    try {
        const userId = req.user.id;
        const { username, mobile } = req.body;

        // Get current user details to check role
        const currentUser = await prisma.user.findUnique({
            where: { id: userId },
            select: { role: true, username: true }
        });

        if (!currentUser) {
            return res.status(404).json({ message: 'User not found' });
        }

        // Salesperson users cannot change their username
        if (currentUser.role === 'salesperson' && username && username !== currentUser.username) {
            return res.status(403).json({ message: 'Salespeople cannot change their username. Contact an admin.' });
        }

        const updateData = {};
        // Only allow username update for non-salesperson users
        if (username && currentUser.role !== 'salesperson') {
            updateData.username = username;
        }
        if (mobile !== undefined) updateData.mobile = mobile;

        const user = await prisma.user.update({
            where: { id: userId },
            data: updateData,
            select: {
                id: true,
                username: true,
                mobile: true,
                role: true,
                is_super_admin: true
            }
        });

        res.status(200).json(user);
    } catch (error) {
        if (error.code === 'P2002') {
            res.status(400).json({ message: 'Username already exists' });
        } else {
            res.status(500).json({ message: error.message });
        }
    }
};

// Change password
const changePassword = async (req, res) => {
    try {
        const userId = req.user.id;
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({ message: 'Current and new password are required' });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({ message: 'New password must be at least 6 characters' });
        }

        // Get user with password
        const user = await prisma.user.findUnique({
            where: { id: userId }
        });

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        // Verify current password
        const isValidPassword = await bcrypt.compare(currentPassword, user.password_hash);
        if (!isValidPassword) {
            return res.status(400).json({ message: 'Current password is incorrect' });
        }

        // Hash new password
        const hashedPassword = await bcrypt.hash(newPassword, 10);

        // Update password
        await prisma.user.update({
            where: { id: userId },
            data: { password_hash: hashedPassword }
        });

        res.status(200).json({ message: 'Password changed successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// Get app settings
const getAppSettings = async (req, res) => {
    try {
        const settings = await prisma.appSettings.findMany();

        // Convert to key-value object
        const settingsObj = {};
        settings.forEach(setting => {
            try {
                // Try to parse JSON values
                settingsObj[setting.setting_key] = JSON.parse(setting.setting_value);
            } catch {
                // If not JSON, use raw value
                settingsObj[setting.setting_key] = setting.setting_value;
            }
        });

        res.status(200).json(settingsObj);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// Update app settings
const updateAppSettings = async (req, res) => {
    try {
        const userId = req.user.id;
        const settings = req.body; // e.g., { inventory_layout: {...} }

        const updates = [];

        for (const [key, value] of Object.entries(settings)) {
            const settingValue = typeof value === 'object' ? JSON.stringify(value) : String(value);

            updates.push(
                prisma.appSettings.upsert({
                    where: { setting_key: key },
                    update: {
                        setting_value: settingValue,
                        updated_by: userId
                    },
                    create: {
                        setting_key: key,
                        setting_value: settingValue,
                        updated_by: userId
                    }
                })
            );
        }

        await prisma.$transaction(updates);

        res.status(200).json({ message: 'Settings updated successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getProfile,
    updateProfile,
    changePassword,
    getAppSettings,
    updateAppSettings
};
