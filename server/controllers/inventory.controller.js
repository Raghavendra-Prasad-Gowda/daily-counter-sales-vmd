const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const logger = require('../config/logger');
const { calculateInventoryStats } = require('../utils/calculations');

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
            where: {
                date: targetDate,
                created_by: userId
            },
            include: { product: true }
        });

        // Build a quick lookup map by product_id
        const inventoryMap = {};
        inventory.forEach(item => {
            inventoryMap[item.product_id] = item;
        });

        // Fetch all rates with effective_date <= targetDate (end of day), ordered by effective_date DESC
        // This allows us to find the most recent rate that was effective on or before the target date
        const rateTargetDate = new Date(date);
        rateTargetDate.setHours(23, 59, 59, 999);

        const allRates = await prisma.rateSheet.findMany({
            where: {
                effective_date: {
                    lte: rateTargetDate
                }
            },
            orderBy: [
                { effective_date: 'desc' },
                { is_current: 'desc' },
                { id: 'desc' }
            ]
        });

        // Group rates by product_id and take the most recent one for each product
        const ratesMap = {};
        allRates.forEach(rate => {
            if (!ratesMap[rate.product_id]) {
                ratesMap[rate.product_id] = rate;
            }
        });

        // Fetch opening_stock: aggregate from the 'system' row (created_by=1) for each product
        const openingStockRows = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: targetDate, created_by: 1 },
            _max: { opening_stock: true }
        });
        const openingStockMap = {};
        openingStockRows.forEach(row => {
            if (row._max.opening_stock !== null) {
                openingStockMap[row.product_id] = parseFloat(row._max.opening_stock);
            }
        });

        // Build result for ALL active products that have a rate on this date.
        // Merge with the user's saved rows (if any).
        const inventoryWithCalculations = products
            .filter(product => !!ratesMap[product.id]) // only products with a rate on this date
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
                    total_stock: stats.totalStock,
                    remaining: stats.remaining,
                    total_cost: stats.totalSales,
                    selling_price: sellingPrice
                };
            });

        res.status(200).json(inventoryWithCalculations);
    } catch (error) {
        logger.error('Error in getDailyInventory:', error);
        res.status(500).json({ message: error.message });
    }
};

const upsertInventory = async (req, res) => {
    try {
        const { date, items } = req.body;
        const userId = req.userId;
        const userRole = req.userRole;
        const inventoryDate = new Date(date);

        // Check if inventory is locked (only for non-admins)
        if (userRole !== 'admin') {
            const lock = await prisma.inventoryLock.findUnique({
                where: { date: inventoryDate }
            });

            // Check if manually locked
            if (lock?.is_locked) {
                return res.status(403).json({
                    message: 'This inventory sheet has been locked by admin and cannot be edited.'
                });
            }

            // Check if past 11:59 PM deadline - DISABLED as per user request to allow admin unlocking
            // const now = new Date();
            // const endOfDay = new Date(inventoryDate);
            // endOfDay.setHours(23, 59, 59, 999);

            // if (now > endOfDay) {
            //     return res.status(403).json({
            //         message: 'This inventory sheet is past the 11:59 PM deadline and cannot be edited.'
            //     });
            // }
        }

        // Fetch opening_stock per product for accurate total/remaining calculation
        const openingStockSaved = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: inventoryDate, created_by: 1 },
            _max: { opening_stock: true }
        });
        const openingStockSavedMap = {};
        openingStockSaved.forEach(row => {
            if (row._max.opening_stock !== null) {
                openingStockSavedMap[row.product_id] = parseFloat(row._max.opening_stock);
            }
        });

        // Batch upsert in a single transaction
        const results = await prisma.$transaction(
            items.map(item => {
                const openingStock = openingStockSavedMap[parseInt(item.product_id)] ?? 0;
                const stats = calculateInventoryStats({ ...item, opening_stock: openingStock });
                return prisma.dailyInventory.upsert({
                    where: {
                        product_id_date_created_by: {
                            product_id: parseInt(item.product_id),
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
                        total_stock: stats.totalStock,
                        remaining: stats.remaining,
                        updated_at: new Date()
                    },
                    create: {
                        product_id: parseInt(item.product_id),
                        date: new Date(date),
                        stock_5am: item.stock_5am || 0,
                        stock_12pm: item.stock_12pm || 0,
                        stock_3pm: item.stock_3pm || 0,
                        route_return: item.route_return || 0,
                        night_stock: item.night_stock || 0,
                        total_stock: stats.totalStock,
                        remaining: stats.remaining,
                        created_by: userId
                    }
                });
            })
        );

        res.status(200).json(results);
    } catch (error) {
        logger.error('Error in upsertInventory:', error);
        res.status(500).json({ message: error.message });
    }
};

const getAggregatedInventory = async (req, res) => {
    try {
        const { date } = req.params;
        const targetDate = new Date(date);

        // Fetch all active products
        const products = await prisma.product.findMany({
            where: { is_active: true }
        });

        // Aggregate inventory data — exclude system row (created_by = 1) so only real
        // user entries are summed. The system row holds opening_stock and has zeros
        // for all stock fields, but explicitly excluding it makes this bulletproof.
        const aggregated = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: targetDate, created_by: { not: 1 } },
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

        // Fetch opening_stock for that date (system-populated row, created_by=1)
        const openingStockRows = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: targetDate, created_by: 1 },
            _max: { opening_stock: true }
        });
        const openingStockMap = {};
        openingStockRows.forEach(row => {
            if (row._max.opening_stock !== null) {
                openingStockMap[row.product_id] = parseFloat(row._max.opening_stock);
            }
        });

        // Fetch rates for cost calculation - get rates effective on the target date (end of day)
        const rateTargetDate = new Date(date);
        rateTargetDate.setHours(23, 59, 59, 999);

        const allRates = await prisma.rateSheet.findMany({
            where: {
                effective_date: {
                    lte: rateTargetDate
                }
            },
            orderBy: [
                { effective_date: 'desc' },
                { is_current: 'desc' },
                { id: 'desc' }
            ]
        });

        // Group rates by product_id and take the most recent one for each product
        const ratesMap = {};
        allRates.forEach(rate => {
            if (!ratesMap[rate.product_id]) {
                ratesMap[rate.product_id] = rate;
            }
        });

        // Combine data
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
                    product_id: product.id,  // Add this for InventoryForm compatibility
                    name: product.name,
                    unit: product.unit,
                    opening_stock: openingStockMap[product.id] ?? null,
                    stock_5am: stock5am,
                    stock_12pm: stock12pm,
                    stock_3pm: stock3pm,
                    route_return: routeReturn,
                    night_stock: nightStock,
                    total_stock: stats.totalStock,
                    remaining: stats.remaining,
                    total_cost: stats.totalSales,
                    total_profit: stats.totalProfit,
                    selling_price: sellingPrice,
                    product: {  // Add nested product for compatibility
                        id: product.id,
                        name: product.name,
                        unit: product.unit
                    },
                    hasRate: !!rate  // Track if rate exists for filtering
                };
            })
            // Filter out products that didn't exist on this date
            // (no inventory data AND no rate effective on target date)
            .filter(item => item.hasRate);

        res.status(200).json(result);
    } catch (error) {
        logger.error('Error in getAggregatedInventory:', error);
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getDailyInventory,
    upsertInventory,
    getAggregatedInventory
};
