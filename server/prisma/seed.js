require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const logger = require('../config/logger');

const prisma = new PrismaClient();

async function main() {
    // ── Admin User ───────────────────────────────────────────────────────────
    const adminPassword = process.env.ADMIN_PASSWORD;
    const passwordHash = await bcrypt.hash(adminPassword, 10);
    await prisma.user.upsert({
        where: { username: 'admin' },
        update: {},
        create: {
            username: 'admin',
            mobile: '1234567890',
            password_hash: passwordHash,
            role: 'admin'
        }
    });
    logger.info('Admin user ready');

    // ── Master Data ───────────────────────────────────────────────────────────
    // Each entry: { category, name, type, unit, purchasePrice, sellingPrice }
    const EFFECTIVE_DATE = new Date('2025-12-18');

    const products = [
        // NANDINI
        { category: 'NANDINI',   name: 'NANDINI HM',       type: 'HM',       unit: 'Liters',  purchasePrice: 47,  sellingPrice: 47  },
        { category: 'NANDINI',   name: 'NANDINI TM',       type: 'TM',       unit: 'Liters',  purchasePrice: 45,  sellingPrice: 45  },
        { category: 'NANDINI',   name: 'NANDINI QM',       type: 'QM',       unit: 'Liters',  purchasePrice: 55,  sellingPrice: 55  },
        { category: 'NANDINI',   name: 'NANDINI HCM',      type: 'HCM',      unit: 'Liters',  purchasePrice: 50,  sellingPrice: 50  },
        { category: 'NANDINI',   name: 'NANDINI NSM 1000', type: 'NSM 1000', unit: 'Liters',  purchasePrice: 50,  sellingPrice: 50  },
        { category: 'NANDINI',   name: 'NANDINI NSM 500',  type: 'NSM 500',  unit: 'Liters',  purchasePrice: 52,  sellingPrice: 52  },
        { category: 'NANDINI',   name: 'NANDINI BC',       type: 'BC',       unit: 'Liters',  purchasePrice: 54,  sellingPrice: 54  },
        { category: 'NANDINI',   name: 'NANDINI SC',       type: 'SC',       unit: 'Liters',  purchasePrice: 62,  sellingPrice: 62  },
        // JERSEY
        { category: 'JERSEY',    name: 'Jersey M',         type: 'M',        unit: 'Liters',  purchasePrice: 48,  sellingPrice: 48  },
        { category: 'JERSEY',    name: 'Jersey FCM',       type: 'FCM',      unit: 'Liters',  purchasePrice: 64,  sellingPrice: 64  },
        { category: 'JERSEY',    name: 'Jersey BC',        type: 'BC',       unit: 'Liters',  purchasePrice: 52,  sellingPrice: 52  },
        { category: 'JERSEY',    name: 'Jersey SC',        type: 'SC',       unit: 'Liters',  purchasePrice: 50,  sellingPrice: 50  },
        // GHEE
        { category: 'GHEE',      name: 'Ghee 1000',        type: '1000',     unit: 'Grams',   purchasePrice: 680, sellingPrice: 680 },
        { category: 'GHEE',      name: 'Ghee 500',         type: '500',      unit: 'Grams',   purchasePrice: 340, sellingPrice: 340 },
        { category: 'GHEE',      name: 'Ghee 200',         type: '200',      unit: 'Grams',   purchasePrice: 155, sellingPrice: 155 },
        { category: 'GHEE',      name: 'Ghee 100',         type: '100',      unit: 'Grams',   purchasePrice: 80,  sellingPrice: 80  },
        { category: 'GHEE',      name: 'Ghee 50',          type: '50',       unit: 'Grams',   purchasePrice: 50,  sellingPrice: 50  },
        // PEDA
        { category: 'PEDA',      name: 'Peda 250',         type: '250',      unit: 'Grams',   purchasePrice: 140, sellingPrice: 140 },
        { category: 'PEDA',      name: 'Peda 100',         type: '100',      unit: 'Grams',   purchasePrice: 60,  sellingPrice: 60  },
        { category: 'PEDA',      name: 'Peda 25',          type: '25',       unit: 'Grams',   purchasePrice: 15,  sellingPrice: 15  },
        // T B
        { category: 'T B',       name: 'T B 500',          type: '500',      unit: 'Grams',   purchasePrice: 290, sellingPrice: 290 },
        { category: 'T B',       name: 'T B 200',          type: '200',      unit: 'Grams',   purchasePrice: 115, sellingPrice: 115 },
        { category: 'T B',       name: 'T B 100',          type: '100',      unit: 'Grams',   purchasePrice: 60,  sellingPrice: 60  },
        { category: 'T B',       name: 'T B 10',           type: '10',       unit: 'Grams',   purchasePrice: 8,   sellingPrice: 8   },
        // GLM
        { category: 'GLM',       name: 'GLM Box',          type: 'Box',      unit: 'Pieces',  purchasePrice: 600, sellingPrice: 600 },
        // FINO
        { category: 'FINO',      name: 'FINO Box',         type: 'BOX',      unit: 'Pieces',  purchasePrice: 380, sellingPrice: 380 },
        // OTHERS 1
        { category: 'OTHERS 1',  name: 'Others 1 GLM',     type: 'GLM',      unit: 'Pieces',  purchasePrice: 30,  sellingPrice: 30  },
        { category: 'OTHERS 1',  name: 'Others 1 FINO',    type: 'FINO',     unit: 'Pieces',  purchasePrice: 13,  sellingPrice: 13  },
        { category: 'OTHERS 1',  name: 'Others 1 MM',      type: 'MM',       unit: 'Packets', purchasePrice: 10,  sellingPrice: 10  },
        { category: 'OTHERS 1',  name: 'Others 1 LASSI',   type: 'LASSI',    unit: 'Packets', purchasePrice: 14,  sellingPrice: 14  },
        // PANEER
        { category: 'PANEER',    name: 'Paneer 1000',      type: '1000',     unit: 'Grams',   purchasePrice: 385, sellingPrice: 385 },
        { category: 'PANEER',    name: 'Paneer 200',       type: '200',      unit: 'Grams',   purchasePrice: 90,  sellingPrice: 90  },
        // OTHERS 2
        { category: 'OTHERS 2',  name: 'Others 2 SMP',      type: 'SMP',      unit: 'Pieces',  purchasePrice: 200, sellingPrice: 200 },
        { category: 'OTHERS 2',  name: 'Others 2 SFM',      type: 'SFM',      unit: 'Pieces',  purchasePrice: 25,  sellingPrice: 25  },
        { category: 'OTHERS 2',  name: 'Others 2 Cookies',  type: 'COOKIES',  unit: 'Packets', purchasePrice: 300, sellingPrice: 300 },
        { category: 'OTHERS 2',  name: 'Others 2 Biscuits', type: 'BISCUITS', unit: 'Packets', purchasePrice: 35,  sellingPrice: 35  },
        { category: 'OTHERS 2',  name: 'Others 2 Water',    type: 'WATER',    unit: 'Pieces',  purchasePrice: 20,  sellingPrice: 20  },
        { category: 'OTHERS 2',  name: 'Others 2 BP',       type: 'BP',       unit: 'Pieces',  purchasePrice: 110, sellingPrice: 110 },
        { category: 'OTHERS 2',  name: 'Others 2 Buns',     type: 'BUNS',     unit: 'Packets', purchasePrice: 30,  sellingPrice: 30  },
        { category: 'OTHERS 2',  name: 'Others 2 Bread',    type: 'BREAD',    unit: 'Packets', purchasePrice: 20,  sellingPrice: 20  },
        { category: 'OTHERS 2',  name: 'Others 2 Rusk',     type: 'RUSK',     unit: 'Packets', purchasePrice: 20,  sellingPrice: 20  },
    ];

    let displayOrder = {};
    for (const [i, p] of products.entries()) {
        // Upsert category
        const category = await prisma.category.upsert({
            where: { name: p.category },
            update: {},
            create: {
                name: p.category,
                description: p.category + ' Products',
                is_active: true,
                display_order: Object.keys(displayOrder).includes(p.category)
                    ? undefined
                    : Object.keys(displayOrder).length + 1
            }
        });

        if (!displayOrder[p.category]) displayOrder[p.category] = 0;
        displayOrder[p.category]++;

        // Upsert product
        const product = await prisma.product.upsert({
            where: { name: p.name },
            update: {},
            create: {
                name: p.name,
                type: p.type,
                unit: p.unit,
                is_active: true,
                display_order: displayOrder[p.category],
                category: { connect: { id: category.id } }
            }
        });

        // Seed initial rate only if no rate exists for this product
        const existingRate = await prisma.rateSheet.findFirst({
            where: { product_id: product.id }
        });

        if (!existingRate) {
            await prisma.rateSheet.create({
                data: {
                    product_id: product.id,
                    purchase_price: p.purchasePrice,
                    selling_price: p.sellingPrice,
                    effective_date: EFFECTIVE_DATE,
                    is_current: true
                }
            });
            logger.info(`Seeded: ${p.name} @ ₹${p.sellingPrice}`);
        } else {
            logger.info(`Skipped rate for: ${p.name} (already exists)`);
        }
    }

    logger.info(`Done — ${products.length} products seeded`);
}

main()
    .catch((e) => {
        logger.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
