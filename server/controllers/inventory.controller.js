const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const logger = require('../config/logger');
const { calculateInventoryStats } = require('../utils/calculations');

const getDailyInventory = async (req, res) => {
    try {
        const { date } = req.params;
        const targetDate = new Date(date);
        const userId = req.userId;

        const inventory = await prisma.dailyInventory.findMany({
            where: {
                date: targetDate,
                created_by: userId
            },
            include: { product: true }
        });

        // We also need to fetch rates to calculate Total Cost
        const rates = await prisma.rateSheet.findMany({
            where: { is_current: true }
        });

        const inventoryWithCalculations = inventory.map(item => {
            const rate = rates.find(r => r.product_id === item.product_id);
            const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;

            const stats = calculateInventoryStats(item, sellingPrice);
            return {
                ...item,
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

        const results = [];

        for (const item of items) {
            const stats = calculateInventoryStats(item);

            const entry = await prisma.dailyInventory.upsert({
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

            results.push(entry);
        }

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

        // Aggregate inventory data
        const aggregated = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: targetDate },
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

        // Fetch rates for cost calculation
        const rates = await prisma.rateSheet.findMany({
            where: { is_current: true }
        });

        // Combine data
        const result = products.map(product => {
            const agg = aggregated.find(a => a.product_id === product.id);
            const rate = rates.find(r => r.product_id === product.id);
            const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;

            const stock5am = agg?._sum?.stock_5am ? parseFloat(agg._sum.stock_5am) : 0;
            const stock12pm = agg?._sum?.stock_12pm ? parseFloat(agg._sum.stock_12pm) : 0;
            const stock3pm = agg?._sum?.stock_3pm ? parseFloat(agg._sum.stock_3pm) : 0;
            const routeReturn = agg?._sum?.route_return ? parseFloat(agg._sum.route_return) : 0;
            const nightStock = agg?._sum?.night_stock ? parseFloat(agg._sum.night_stock) : 0;

            const aggItem = {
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
                stock_5am: stock5am,
                stock_12pm: stock12pm,
                stock_3pm: stock3pm,
                route_return: routeReturn,
                night_stock: nightStock,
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
                }
            };
        });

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
