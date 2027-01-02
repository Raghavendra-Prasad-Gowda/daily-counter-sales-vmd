const bcrypt = require('bcrypt');
const prisma = require('../lib/prisma');
const logger = require('../config/logger');
const { BCRYPT_ROUNDS } = require('../utils/constants');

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
            // A new password in the environment signs the account out everywhere; a plain restart does not
            const samePassword = await bcrypt.compare(ROOT_SUPER_ADMIN_PASSWORD, existing.password_hash ?? '');
            await prisma.user.update({
                where: { username: ROOT_SUPER_ADMIN_USERNAME },
                data: samePassword ? data : { ...data, token_version: { increment: 1 } }
            });
            logger.info('✅ Super admin user updated (password synced to environment variable)');
        } else {
            await prisma.user.create({ data: { username: ROOT_SUPER_ADMIN_USERNAME, ...data } });
            logger.info('✅ Super admin user created successfully');
        }
    } catch (error) {
        logger.error('❌ Error seeding super admin:', error);
        process.exit(1);
    }
}

// Run if called directly
if (require.main === module) {
    seedSuperAdmin().finally(() => prisma.$disconnect());
}

module.exports = { seedSuperAdmin };
