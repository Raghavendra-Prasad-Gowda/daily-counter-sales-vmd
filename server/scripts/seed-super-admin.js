const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const prisma = new PrismaClient();

/**
 * Seed script to ensure super admin exists
 * This script creates or updates a super admin user based on environment variables
 * Run this on server startup or manually to ensure super admin access
 */
async function seedSuperAdmin() {
    try {
        // Get super admin credentials from environment variables
        const SUPER_ADMIN_USERNAME = process.env.SUPER_ADMIN_USERNAME || 'raghavendraprasadr';
        const SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD;
        const SUPER_ADMIN_EMAIL = process.env.SUPER_ADMIN_EMAIL || 'raghavendraprasadr@example.com';

        if (!SUPER_ADMIN_PASSWORD) {
            console.error('❌ ERROR: SUPER_ADMIN_PASSWORD environment variable is not set!');
            console.log('   Please set SUPER_ADMIN_PASSWORD in your .env file');
            console.log('   Example: SUPER_ADMIN_PASSWORD=your_secure_password');
            process.exit(1);
        }

        console.log('🔐 Seeding Super Admin...');
        console.log(`   Username: ${SUPER_ADMIN_USERNAME}`);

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
            console.log('✅ Super admin user updated successfully');
            console.log('   Password has been updated to match environment variable');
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
            console.log('✅ Super admin user created successfully');
        }

        // Verify the super admin exists
        const superAdmin = await prisma.user.findUnique({
            where: { username: SUPER_ADMIN_USERNAME },
            select: {
                id: true,
                username: true,
                email: true,
                role: true,
                is_super_admin: true,
                is_active: true
            }
        });

        console.log('\n👑 Super Admin Details:');
        console.table([superAdmin]);

        console.log('\n🎉 Super admin seeding completed successfully!');
        console.log(`   You can now login with username: ${SUPER_ADMIN_USERNAME}`);

    } catch (error) {
        console.error('❌ Error seeding super admin:', error);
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
