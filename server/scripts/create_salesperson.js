const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const prisma = new PrismaClient();

async function main() {
    const passwordHash = await bcrypt.hash('sales123', 10);

    const user = await prisma.user.upsert({
        where: { username: 'salesperson' },
        update: {
            password_hash: passwordHash,
            role: 'salesperson'
        },
        create: {
            username: 'salesperson',
            email: 'sales@example.com',
            password_hash: passwordHash,
            role: 'salesperson'
        }
    });

    console.log(`Created/Updated user: ${user.username} with role: ${user.role}`);
}

main()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
