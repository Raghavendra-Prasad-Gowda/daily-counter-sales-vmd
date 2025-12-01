const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const prisma = new PrismaClient();

async function main() {
    const passwordHash = await bcrypt.hash('manager123', 10);
    const user = await prisma.user.update({
        where: { username: 'manager' },
        data: { password_hash: passwordHash }
    });
    console.log(`Updated password for user: ${user.username}`);
}

main()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
