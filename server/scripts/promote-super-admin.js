const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function promoteSuperAdmin() {
    try {
        // Update the admin user to be a super admin
        const result = await prisma.user.updateMany({
            where: {
                role: 'admin'
            },
            data: {
                is_super_admin: true
            }
        });

        console.log(`✅ Promoted ${result.count} admin user(s) to super admin`);

        // Display all admins
        const admins = await prisma.user.findMany({
            where: {
                role: 'admin'
            },
            select: {
                id: true,
                username: true,
                email: true,
                role: true,
                is_super_admin: true
            }
        });

        console.log('\nCurrent admin users:');
        console.table(admins);
    } catch (error) {
        console.error('Error promoting super admin:', error);
    } finally {
        await prisma.$disconnect();
    }
}

promoteSuperAdmin();
