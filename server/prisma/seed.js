require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const logger = require('../config/logger');

const prisma = new PrismaClient();

async function main() {
    // Create Admin User
    const adminPassword = process.env.ADMIN_PASSWORD; // Fallback for dev only
    const passwordHash = await bcrypt.hash(adminPassword, 10);
    const admin = await prisma.user.upsert({
        where: { username: 'admin' },
        update: {},
        create: {
            username: 'admin',
            mobile: '1234567890',
            password_hash: passwordHash,
            role: 'admin'
        }
    });
    logger.info('Created admin user (password hash hidden)');

    // Create Products
    const productsData = [
        { name: 'Nandini HM', category: 'Nandini', type: 'HM', unit: 'Liters' },
        { name: 'Nandini RED', category: 'Nandini', type: 'RED', unit: 'Liters' },
        { name: 'Jersey M', category: 'Jersey', type: 'M', unit: 'Liters' },
        { name: 'Ghee 500', category: 'Ghee', type: '500', unit: 'Grams' }
    ];

    for (const p of productsData) {
        // Find or create category
        const category = await prisma.category.upsert({
            where: { name: p.category },
            update: {},
            create: { name: p.category }
        });

        const product = await prisma.product.create({
            data: {
                name: p.name,
                type: p.type,
                unit: p.unit,
                category: {
                    connect: { id: category.id }
                }
            }
        });
        logger.info(`Created product: ${product.name}`);

        // Create Initial Rate
        let purchasePrice = 0;
        let sellingPrice = 0;

        if (p.name === 'Nandini HM') { purchasePrice = 36.1; sellingPrice = 37; }
        if (p.name === 'Nandini RED') { purchasePrice = 41.1; sellingPrice = 42; }
        if (p.name === 'Jersey M') { purchasePrice = 38; sellingPrice = 39; }
        if (p.name === 'Ghee 500') { purchasePrice = 235; sellingPrice = 240; }

        await prisma.rateSheet.create({
            data: {
                product_id: product.id,
                purchase_price: purchasePrice,
                selling_price: sellingPrice,
                effective_date: new Date(),
                is_current: true
            }
        });
    }
}

main()
    .catch((e) => {
        logger.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
