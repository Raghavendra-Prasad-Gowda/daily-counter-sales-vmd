const { PrismaClient } = require('@prisma/client');
const readline = require('readline');
const prisma = new PrismaClient();

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

function question(query) {
    return new Promise(resolve => rl.question(query, resolve));
}

async function manageSuperAdmin() {
    try {
        console.log('🛡️  Super Admin Management Tool\n');

        // Show current users
        const users = await prisma.user.findMany({
            select: {
                id: true,
                username: true,
                role: true,
                is_super_admin: true
            },
            orderBy: { id: 'asc' }
        });

        console.log('Current Users:');
        console.table(users);

        console.log('\nWhat would you like to do?');
        console.log('1. Promote user to Super Admin');
        console.log('2. Demote Super Admin to Regular Admin');
        console.log('3. List all Super Admins');
        console.log('4. Exit');

        const choice = await question('\nEnter your choice (1-4): ');

        switch (choice.trim()) {
            case '1':
                await promoteToSuperAdmin(users);
                break;
            case '2':
                await demoteFromSuperAdmin(users);
                break;
            case '3':
                await listSuperAdmins();
                break;
            case '4':
                console.log('Goodbye! 👋');
                break;
            default:
                console.log('Invalid choice!');
        }

    } catch (error) {
        console.error('Error:', error);
    } finally {
        rl.close();
        await prisma.$disconnect();
    }
}

async function promoteToSuperAdmin(users) {
    const username = await question('\nEnter username to promote: ');

    const user = users.find(u => u.username === username.trim());

    if (!user) {
        console.log('❌ User not found!');
        return;
    }

    if (user.is_super_admin) {
        console.log('ℹ️  User is already a Super Admin!');
        return;
    }

    // Update user to admin and super admin
    await prisma.user.update({
        where: { id: user.id },
        data: {
            role: 'admin',
            is_super_admin: true
        }
    });

    console.log(`✅ Successfully promoted ${username} to Super Admin!`);
}

async function demoteFromSuperAdmin(users) {
    const superAdmins = users.filter(u => u.is_super_admin);

    if (superAdmins.length === 0) {
        console.log('❌ No Super Admins found!');
        return;
    }

    if (superAdmins.length === 1) {
        console.log('⚠️  WARNING: Only one Super Admin exists!');
        console.log('   Demoting will leave no Super Admins in the system.');
        const confirm = await question('   Continue? (yes/no): ');
        if (confirm.trim().toLowerCase() !== 'yes') {
            console.log('Cancelled.');
            return;
        }
    }

    const username = await question('\nEnter username to demote: ');

    const user = superAdmins.find(u => u.username === username.trim());

    if (!user) {
        console.log('❌ Super Admin not found!');
        return;
    }

    // Demote to regular admin
    await prisma.user.update({
        where: { id: user.id },
        data: {
            is_super_admin: false
        }
    });

    console.log(`✅ Successfully demoted ${username} to Regular Admin!`);
    console.log('   (User still has admin role, just not super admin privileges)');
}

async function listSuperAdmins() {
    const superAdmins = await prisma.user.findMany({
        where: {
            is_super_admin: true
        },
        select: {
            id: true,
            username: true,
            email: true,
            role: true,
            is_active: true,
            created_at: true
        }
    });

    if (superAdmins.length === 0) {
        console.log('\n❌ No Super Admins found!');
        console.log('   This is a critical issue. You should promote at least one admin.');
    } else {
        console.log(`\n👑 Found ${superAdmins.length} Super Admin(s):\n`);
        console.table(superAdmins);
    }
}

// Run the tool
manageSuperAdmin();
