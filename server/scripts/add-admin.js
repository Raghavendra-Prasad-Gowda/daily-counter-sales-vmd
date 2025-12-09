const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const prisma = new PrismaClient();

async function addAdmin() {
    try {
        const username = 'nagaraju';
        const password = 'Tester@1234';
        const role = 'admin';

        // Check if user already exists
        const existingUser = await prisma.user.findUnique({
            where: { username }
        });

        if (existingUser) {
            console.log(`❌ User '${username}' already exists`);
            await prisma.$disconnect();
            return;
        }

        // Hash password
        const passwordHash = await bcrypt.hash(password, 10);

        // Create admin user
        const user = await prisma.user.create({
            data: {
                username,
                password_hash: passwordHash,
                role,
                is_super_admin: false,
                is_active: true
            }
        });

        console.log('✅ Admin user created successfully!');
        console.log({
            id: user.id,
            username: user.username,
            role: user.role,
            is_super_admin: user.is_super_admin,
            is_active: user.is_active
        });

        await prisma.$disconnect();
    } catch (error) {
        console.error('❌ Error creating admin user:', error);
        await prisma.$disconnect();
        process.exit(1);
    }
}

addAdmin();
