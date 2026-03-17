const { PrismaClient } = require('@prisma/client');
const logger = require('../config/logger');
const { calculateInventoryStats } = require('../utils/calculations');
const { getRatesMapForDate } = require('../utils/ratesHelper');
const { SYSTEM_USER_ID } = require('../utils/constants');

const prisma = new PrismaClient();

/**
 * Shared logic to fetch report data for any date range (1 day or many days).
 */
const fetchReportData = async ({ fromDate, toDate, userId, userRole, isSuperAdmin }) => {
    const startDate = new Date(fromDate);
    const endDate = new Date(toDate);
    const toDateStr = endDate.toISOString().split('T')[0];

    // 1. Fetch all inventory entries (excluding system rows)
    const whereClause = {
        date: { gte: startDate, lte: endDate },
        created_by: { not: SYSTEM_USER_ID }
    };
    if (userRole !== 'admin') {
        whereClause.created_by = userId;
    }

    const inventory = await prisma.dailyInventory.findMany({
        where: whereClause,
        include: { product: { include: { category: true } } }
    });

    // 2. Fetch initial opening stock (from the first day of range)
    const openingStockRows = await prisma.dailyInventory.findMany({
        where: { date: startDate, created_by: SYSTEM_USER_ID },
        select: { product_id: true, opening_stock: true }
    });
    const openingStockMap = {};
    openingStockRows.forEach(row => {
        openingStockMap[row.product_id] = row.opening_stock !== null ? parseFloat(row.opening_stock) : null;
    });

    // 3. Fetch rates effective on the end date (use shared utility)
    const ratesMap = await getRatesMapForDate(toDate);

    // 4. Aggregate across the date range
    const aggregated = {};
    inventory.forEach(item => {
        const id = item.product_id;
        const itemDateStr = new Date(item.date).toISOString().split('T')[0];

        if (!aggregated[id]) {
            aggregated[id] = {
                productName: item.product.name,
                productType: item.product.type || '',
                category: item.product.category?.name || 'Uncategorized',
                category_display_order: item.product.category?.display_order ?? 999,
                product_display_order: item.product.display_order ?? 999,
                unit: item.product.unit || '',
                id: item.product.id,
                stock_5am: 0,
                stock_12pm: 0,
                stock_3pm: 0,
                route_return: 0,
                night_stock: 0
            };
        }

        aggregated[id].stock_5am += parseFloat(item.stock_5am || 0);
        aggregated[id].stock_12pm += parseFloat(item.stock_12pm || 0);
        aggregated[id].stock_3pm += parseFloat(item.stock_3pm || 0);
        aggregated[id].route_return += parseFloat(item.route_return || 0);

        // Only capture night stock from the LAST day of the range
        if (itemDateStr === toDateStr) {
            aggregated[id].night_stock += parseFloat(item.night_stock || 0);
        }
    });

    // 5. Final calculation
    let totalRevenue = 0;
    let totalProfit = 0;

    const items = Object.values(aggregated).map(item => {
        const rate = ratesMap[item.id];
        const sellingPrice = parseFloat(rate?.selling_price || 0);
        const purchasePrice = parseFloat(rate?.purchase_price || 0);
        const openingStock = openingStockMap[item.id] ?? null;

        const stats = calculateInventoryStats({ ...item, opening_stock: openingStock ?? 0 }, sellingPrice, purchasePrice);

        totalRevenue += stats.totalSales;
        totalProfit += stats.totalProfit;

        const result = {
            ...item,
            opening_stock: openingStock,
            total_flow: stats.totalFlow,
            sold_qty: stats.soldQty,
            price: sellingPrice,
            total_sales: stats.totalSales
        };

        if (userRole === 'admin' || isSuperAdmin) {
            result.purchase_price = purchasePrice;
            result.total_profit = stats.totalProfit;
        }

        return result;
    });

    items.sort((a, b) => {
        if (a.category_display_order !== b.category_display_order) {
            return a.category_display_order - b.category_display_order;
        }
        return a.product_display_order - b.product_display_order;
    });

    return {
        items,
        totalAmount: totalRevenue,
        totalProfit: (userRole === 'admin' || isSuperAdmin) ? totalProfit : undefined,
        topProduct: items.length > 0
            ? items.reduce((prev, curr) => (prev.total_sales > curr.total_sales) ? prev : curr).productName
            : null
    };
};

const getDailyReport = async (req, res) => {
    try {
        const { date } = req.params;
        const data = await fetchReportData({
            fromDate: date,
            toDate: date,
            userId: req.userId,
            userRole: req.userRole,
            isSuperAdmin: req.isSuperAdmin
        });
        res.status(200).json({ date, ...data });
    } catch (error) {
        logger.error('Error in getDailyReport:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

const getDateRangeReport = async (req, res) => {
    try {
        const { fromDate, toDate } = req.params;
        const data = await fetchReportData({
            fromDate,
            toDate,
            userId: req.userId,
            userRole: req.userRole,
            isSuperAdmin: req.isSuperAdmin
        });

        const days = Math.round((new Date(toDate) - new Date(fromDate)) / (1000 * 60 * 60 * 24)) + 1;
        res.status(200).json({ fromDate, toDate, days, ...data });
    } catch (error) {
        logger.error('Error in getDateRangeReport:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

module.exports = { getDailyReport, getDateRangeReport };
