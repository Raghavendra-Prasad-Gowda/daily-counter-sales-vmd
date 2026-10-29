const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const logger = require('../config/logger');
const { BCRYPT_ROUNDS } = require('../utils/constants');
const prisma = new PrismaClient();

/**
 * Creates or updates one env-configured account with the given privileges and
 * the password from its environment variable (idempotent).
 */
async function upsertAccount({ username, password, isSuperAdmin, label }) {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const data = { password_hash: passwordHash, role: 'admin', is_super_admin: isSuperAdmin, is_active: true };

    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) {
        await prisma.user.update({ where: { username }, data });
        logger.info(`✅ ${label} user updated (password synced to environment variable)`);
    } else {
        await prisma.user.create({ data: { username, ...data } });
        logger.info(`✅ ${label} user created`);
    }
}

/**
 * Seed script to ensure the env-configured accounts exist on startup:
 *   ROOT_SUPER_ADMIN_USERNAME / ROOT_SUPER_ADMIN_PASSWORD → super admin
 *   SUPER_ADMIN_USERNAME / SUPER_ADMIN_PASSWORD           → plain admin
 *     (legacy variable names, kept so existing deployments keep their login;
 *      this account is admin only and is demoted if it was a super admin)
 *
 * The super admin is seeded FIRST so the system is never left without one.
 */
async function seedSuperAdmin() {
    try {
        const {
            ROOT_SUPER_ADMIN_USERNAME, ROOT_SUPER_ADMIN_PASSWORD,
            SUPER_ADMIN_USERNAME, SUPER_ADMIN_PASSWORD
        } = process.env;

        const missing = [
            'ROOT_SUPER_ADMIN_USERNAME', 'ROOT_SUPER_ADMIN_PASSWORD',
            'SUPER_ADMIN_USERNAME', 'SUPER_ADMIN_PASSWORD'
        ].filter((name) => !process.env[name]);
        if (missing.length) {
            logger.error(`❌ ERROR: missing environment variable(s): ${missing.join(', ')}`);
            logger.info('   Set them in your .env file (see CLAUDE.md §10)');
            process.exit(1);
        }

        if (ROOT_SUPER_ADMIN_USERNAME === SUPER_ADMIN_USERNAME) {
            logger.error('❌ ERROR: ROOT_SUPER_ADMIN_USERNAME and SUPER_ADMIN_USERNAME must be different accounts');
            process.exit(1);
        }

        logger.info('🔐 Seeding Super Admin and Admin...');

        await upsertAccount({
            username: ROOT_SUPER_ADMIN_USERNAME,
            password: ROOT_SUPER_ADMIN_PASSWORD,
            isSuperAdmin: true,
            label: 'Super admin'
        });
        await upsertAccount({
            username: SUPER_ADMIN_USERNAME,
            password: SUPER_ADMIN_PASSWORD,
            isSuperAdmin: false,
            label: 'Admin'
        });

        logger.info('🎉 Super admin and admin seeding completed successfully!');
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
