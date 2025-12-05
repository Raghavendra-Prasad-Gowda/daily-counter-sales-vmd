const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function testSuperAdminFeature() {
    try {
        console.log('🔍 Testing Super Admin Feature\n');

        // 1. Check current users
        const users = await prisma.user.findMany({
            select: {
                id: true,
                username: true,
                role: true,
                is_super_admin: true,
                is_active: true
            },
            orderBy: { id: 'asc' }
        });

        console.log('📋 Current Users:');
        console.table(users);

        // 2. Count users by role
        const superAdmins = users.filter(u => u.is_super_admin).length;
        const admins = users.filter(u => u.role === 'admin' && !u.is_super_admin).length;
        const regularUsers = users.filter(u => u.role === 'user').length;

        console.log('\n📊 User Statistics:');
        console.log(`   Super Admins: ${superAdmins}`);
        console.log(`   Regular Admins: ${admins}`);
        console.log(`   Regular Users: ${regularUsers}`);
        console.log(`   Total: ${users.length}`);

        // 3. Verify super admin exists
        if (superAdmins === 0) {
            console.log('\n⚠️  WARNING: No super admin found!');
            console.log('   Run: node scripts/promote-super-admin.js');
        } else {
            console.log('\n✅ Super admin feature is properly configured!');
        }

        // 4. Show super admin users
        const superAdminUsers = users.filter(u => u.is_super_admin);
        if (superAdminUsers.length > 0) {
            console.log('\n👑 Super Admin Users:');
            superAdminUsers.forEach(u => {
                console.log(`   - ${u.username} (ID: ${u.id})`);
            });
        }

    } catch (error) {
        console.error('❌ Error:', error);
    } finally {
        await prisma.$disconnect();
    }
}

testSuperAdminFeature();
