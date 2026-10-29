const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const logger = require('../config/logger');
const { BCRYPT_ROUNDS } = require('../utils/constants');
const prisma = new PrismaClient();

/**
 * Seed script to ensure the super admin exists.
 * Creates or updates the account named by ROOT_SUPER_ADMIN_USERNAME with the
 * password from ROOT_SUPER_ADMIN_PASSWORD (idempotent). Other admins are
 * created through the API and are never touched here.
 */
async function seedSuperAdmin() {
    try {
        const { ROOT_SUPER_ADMIN_USERNAME, ROOT_SUPER_ADMIN_PASSWORD } = process.env;

        const missing = ['ROOT_SUPER_ADMIN_USERNAME', 'ROOT_SUPER_ADMIN_PASSWORD']
            .filter((name) => !process.env[name]);
        if (missing.length) {
            logger.error(`❌ ERROR: missing environment variable(s): ${missing.join(', ')}`);
            logger.info('   Set them in your .env file (see CLAUDE.md §10)');
            process.exit(1);
        }

        logger.info('🔐 Seeding Super Admin...');

        const passwordHash = await bcrypt.hash(ROOT_SUPER_ADMIN_PASSWORD, BCRYPT_ROUNDS);
        const data = { password_hash: passwordHash, role: 'admin', is_super_admin: true, is_active: true };

        const existing = await prisma.user.findUnique({ where: { username: ROOT_SUPER_ADMIN_USERNAME } });
        if (existing) {
            await prisma.user.update({ where: { username: ROOT_SUPER_ADMIN_USERNAME }, data });
            logger.info('✅ Super admin user updated (password synced to environment variable)');
        } else {
            await prisma.user.create({ data: { username: ROOT_SUPER_ADMIN_USERNAME, ...data } });
            logger.info('✅ Super admin user created successfully');
        }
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
