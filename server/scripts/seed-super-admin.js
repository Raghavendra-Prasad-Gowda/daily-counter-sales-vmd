const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const logger = require('../config/logger');
const prisma = new PrismaClient();

/**
 * Seed script to ensure super admin exists
 * This script creates or updates a super admin user based on environment variables
 * Run this on server startup or manually to ensure super admin access
 */
async function seedSuperAdmin() {
    try {
        // Get super admin credentials from environment variables
        const SUPER_ADMIN_USERNAME = process.env.SUPER_ADMIN_USERNAME;
        const SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD;
        const SUPER_ADMIN_EMAIL = process.env.SUPER_ADMIN_EMAIL;

        if (!SUPER_ADMIN_PASSWORD) {
            logger.error('❌ ERROR: SUPER_ADMIN_PASSWORD environment variable is not set!');
            logger.info('   Please set SUPER_ADMIN_PASSWORD in your .env file');
            logger.info('   Example: SUPER_ADMIN_PASSWORD=your_secure_password');
            process.exit(1);
        }

        logger.info('🔐 Seeding Super Admin...');
        logger.info('   Username: [HIDDEN]');

        // Check if user already exists
        const existingUser = await prisma.user.findUnique({
            where: { username: SUPER_ADMIN_USERNAME }
        });

        const passwordHash = await bcrypt.hash(SUPER_ADMIN_PASSWORD, 10);

        if (existingUser) {
            // Update existing user to ensure they are super admin with current password
            await prisma.user.update({
                where: { username: SUPER_ADMIN_USERNAME },
                data: {
                    password_hash: passwordHash,
                    email: SUPER_ADMIN_EMAIL,
                    role: 'admin',
                    is_super_admin: true,
                    is_active: true
                }
            });
            logger.info('✅ Super admin user updated successfully');
            logger.info('   Password has been updated to match environment variable');
        } else {
            // Create new super admin user
            await prisma.user.create({
                data: {
                    username: SUPER_ADMIN_USERNAME,
                    password_hash: passwordHash,
                    email: SUPER_ADMIN_EMAIL,
                    role: 'admin',
                    is_super_admin: true,
                    is_active: true
                }
            });
            logger.info('✅ Super admin user created successfully');
        }

        // Verify the super admin exists
        const superAdmin = await prisma.user.findUnique({
            where: { username: SUPER_ADMIN_USERNAME },
            select: {
                id: true,
                // username: true, // Hidden for logs
                // email: true,    // Hidden for logs
                role: true,
                is_super_admin: true,
                is_active: true
            }
        });

        logger.info('\n👑 Super Admin Details:');
        console.table([superAdmin]);

        logger.info('\n🎉 Super admin seeding completed successfully!');
        logger.info('   You can now login with the configured super admin credentials.');

    } catch (error) {
        logger.error('❌ Error seeding super admin:', error);
        process.exit(1);
    } finally {
        await prisma.$disconnect();
    }
}

// Run if called directly
if (require.main === module) {
    seedSuperAdmin();
}

module.exports = { seedSuperAdmin };
