const { PrismaClient } = require('@prisma/client');
const logger = require('../config/logger');
const { calculateInventoryStats } = require('../utils/calculations');
const { getRatesMapForDate } = require('../utils/ratesHelper');
const { schemas, validate } = require('../utils/validate');
const { SYSTEM_USER_ID } = require('../utils/constants');

const prisma = new PrismaClient();

const getDailyInventory = async (req, res) => {
    try {
        const { date } = req.params;
        const targetDate = new Date(date);
        const userId = req.userId;

        // Fetch ALL active products so we always return a full list
        // (even on a fresh date where the user has no saved rows yet)
        const products = await prisma.product.findMany({
            where: { is_active: true },
            include: { category: true }
        });

        // Fetch user's existing inventory rows for this date
        const inventory = await prisma.dailyInventory.findMany({
            where: { date: targetDate, created_by: userId },
            include: { product: true }
        });

        const inventoryMap = {};
        inventory.forEach(item => {
            inventoryMap[item.product_id] = item;
        });

        // Get the most recent rate per product effective on this date
        const ratesMap = await getRatesMapForDate(date);

        // Fetch opening_stock: aggregate from the system row for each product
        const openingStockRows = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: targetDate, created_by: SYSTEM_USER_ID },
            _max: { opening_stock: true }
        });
        const openingStockMap = {};
        openingStockRows.forEach(row => {
            if (row._max.opening_stock !== null) {
                openingStockMap[row.product_id] = parseFloat(row._max.opening_stock);
            }
        });

        // Build result for ALL active products that have a rate on this date
        const inventoryWithCalculations = products
            .filter(product => !!ratesMap[product.id])
            .map(product => {
                const existing = inventoryMap[product.id];
                const rate = ratesMap[product.id];
                const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
                const openingStock = openingStockMap[product.id] ?? null;

                const itemData = existing
                    ? { ...existing, opening_stock: openingStock }
                    : {
                        product_id: product.id,
                        product: { id: product.id, name: product.name, unit: product.unit, category: product.category },
                        date: targetDate,
                        created_by: userId,
                        stock_5am: '',
                        stock_12pm: '',
                        stock_3pm: '',
                        route_return: '',
                        night_stock: '',
                        opening_stock: openingStock
                    };

                const stats = calculateInventoryStats(itemData, sellingPrice);
                return {
                    ...itemData,
                    opening_stock: openingStock,
                    total_stock: stats.totalFlow,
                    remaining: stats.soldQty, // DB column name; represents quantity sold
                    total_cost: stats.totalSales,
                    selling_price: sellingPrice
                };
            });

        res.status(200).json(inventoryWithCalculations);
    } catch (error) {
        logger.error('Error in getDailyInventory:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

const upsertInventory = async (req, res) => {
    try {
        const data = validate(schemas.upsertInventory, req, res);
        if (!data) return;

        const { date, items } = data;
        const userId = req.userId;
        const userRole = req.userRole;
        const inventoryDate = new Date(date);

        // Check if inventory is locked (only for non-admins)
        if (userRole !== 'admin') {
            const lock = await prisma.inventoryLock.findUnique({
                where: { date: inventoryDate }
            });

            if (lock?.is_locked) {
                return res.status(403).json({
                    message: 'This inventory sheet has been locked by admin and cannot be edited.'
                });
            }
        }

        // Fetch opening_stock per product for accurate total/remaining calculation
        const openingStockSaved = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: inventoryDate, created_by: SYSTEM_USER_ID },
            _max: { opening_stock: true }
        });
        const openingStockSavedMap = {};
        openingStockSaved.forEach(row => {
            if (row._max.opening_stock !== null) {
                openingStockSavedMap[parseInt(row.product_id)] = parseFloat(row._max.opening_stock);
            }
        });

        const results = await prisma.$transaction(
            items.map(item => {
                const productId = parseInt(item.product_id);
                const openingStock = openingStockSavedMap[productId] ?? 0;
                const stats = calculateInventoryStats({ ...item, opening_stock: openingStock });
                return prisma.dailyInventory.upsert({
                    where: {
                        product_id_date_created_by: {
                            product_id: productId,
                            date: new Date(date),
                            created_by: userId
                        }
                    },
                    update: {
                        stock_5am: item.stock_5am || 0,
                        stock_12pm: item.stock_12pm || 0,
                        stock_3pm: item.stock_3pm || 0,
                        route_return: item.route_return || 0,
                        night_stock: item.night_stock || 0,
                        total_stock: stats.totalFlow,
                        remaining: stats.soldQty,
                        updated_at: new Date()
                    },
                    create: {
                        product_id: productId,
                        date: new Date(date),
                        stock_5am: item.stock_5am || 0,
                        stock_12pm: item.stock_12pm || 0,
                        stock_3pm: item.stock_3pm || 0,
                        route_return: item.route_return || 0,
                        night_stock: item.night_stock || 0,
                        total_stock: stats.totalFlow,
                        remaining: stats.soldQty,
                        created_by: userId
                    }
                });
            })
        );

        res.status(200).json(results);
    } catch (error) {
        logger.error('Error in upsertInventory:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

const getAggregatedInventory = async (req, res) => {
    try {
        const { date } = req.params;
        const targetDate = new Date(date);

        const products = await prisma.product.findMany({
            where: { is_active: true }
        });

        // Aggregate inventory — exclude system row so only real user entries are summed
        const aggregated = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: targetDate, created_by: { not: SYSTEM_USER_ID } },
            _sum: {
                stock_5am: true,
                stock_12pm: true,
                stock_3pm: true,
                route_return: true,
                night_stock: true,
                total_stock: true,
                remaining: true
            }
        });

        // Fetch opening_stock for that date (system-populated row)
        const openingStockRows = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: targetDate, created_by: SYSTEM_USER_ID },
            _max: { opening_stock: true }
        });
        const openingStockMap = {};
        openingStockRows.forEach(row => {
            if (row._max.opening_stock !== null) {
                openingStockMap[row.product_id] = parseFloat(row._max.opening_stock);
            }
        });

        // Get the most recent rate per product effective on this date
        const ratesMap = await getRatesMapForDate(date);

        const result = products
            .map(product => {
                const agg = aggregated.find(a => a.product_id === product.id);
                const rate = ratesMap[product.id];
                const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;

                const stock5am = agg?._sum?.stock_5am ? parseFloat(agg._sum.stock_5am) : 0;
                const stock12pm = agg?._sum?.stock_12pm ? parseFloat(agg._sum.stock_12pm) : 0;
                const stock3pm = agg?._sum?.stock_3pm ? parseFloat(agg._sum.stock_3pm) : 0;
                const routeReturn = agg?._sum?.route_return ? parseFloat(agg._sum.route_return) : 0;
                const nightStock = agg?._sum?.night_stock ? parseFloat(agg._sum.night_stock) : 0;
                const openingStock = openingStockMap[product.id] ?? 0;

                const aggItem = {
                    opening_stock: openingStock,
                    stock_5am: stock5am,
                    stock_12pm: stock12pm,
                    stock_3pm: stock3pm,
                    route_return: routeReturn,
                    night_stock: nightStock
                };

                const stats = calculateInventoryStats(aggItem, sellingPrice, parseFloat(rate?.purchase_price || 0));

                return {
                    id: product.id,
                    product_id: product.id,
                    name: product.name,
                    unit: product.unit,
                    opening_stock: openingStockMap[product.id] ?? null,
                    stock_5am: stock5am,
                    stock_12pm: stock12pm,
                    stock_3pm: stock3pm,
                    route_return: routeReturn,
                    night_stock: nightStock,
                    total_stock: stats.totalFlow,
                    remaining: stats.soldQty,
                    total_cost: stats.totalSales,
                    total_profit: stats.totalProfit,
                    selling_price: sellingPrice,
                    product: { id: product.id, name: product.name, unit: product.unit },
                    hasRate: !!rate
                };
            })
            .filter(item => item.hasRate);

        res.status(200).json(result);
    } catch (error) {
        logger.error('Error in getAggregatedInventory:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

module.exports = {
    getDailyInventory,
    upsertInventory,
    getAggregatedInventory
};
