const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { calculateInventoryStats } = require('../utils/calculations');
const { getRatesMapForDate } = require('../utils/ratesHelper');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REPORT_DAYS = 366;

/**
 * Validates a date parameter string.
 * Throws AppError 400 if format is not YYYY-MM-DD or date is not calendar-valid.
 */
const validateDateParam = (value, name) => {
    if (!DATE_REGEX.test(value)) {
        throw new AppError(`${name} must be in YYYY-MM-DD format`, 400);
    }
    const d = new Date(value);
    if (isNaN(d.getTime())) {
        throw new AppError(`${name} is not a valid date`, 400);
    }
};

/**
 * Shared logic to fetch report data for any date range (1 day or many days).
 * filterUserId: optional — when set by admin, restricts data to that salesperson.
 */
const fetchReportData = async ({ fromDate, toDate, userId, userRole, isSuperAdmin, filterUserId }) => {
    const startDate = new Date(fromDate);
    const endDate = new Date(toDate);
    const toDateStr = endDate.toISOString().split('T')[0];

    // 1. Fetch all inventory entries (excluding system rows; only active products)
    const whereClause = {
        date: { gte: startDate, lte: endDate },
        is_system_row: false,
        product: { is_active: true }
    };
    if (userRole !== 'admin') {
        // Salesperson sees only their own data
        whereClause.created_by = userId;
    } else if (filterUserId) {
        // Admin filtered by a specific salesperson
        whereClause.created_by = filterUserId;
    }

    const inventory = await prisma.dailyInventory.findMany({
        where: whereClause,
        include: { product: { include: { category: true } } }
    });

    // 2. Fetch initial opening stock (from the first day of range)
    const openingStockRows = await prisma.dailyInventory.findMany({
        where: { date: startDate, is_system_row: true },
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

const getDailyReport = asyncHandler(async (req, res) => {
    const { date } = req.params;
    validateDateParam(date, 'date');
    const filterUserId = req.user.role === 'admin' && req.query.userId
        ? parseInt(req.query.userId, 10)
        : null;
    const data = await fetchReportData({
        fromDate: date,
        toDate: date,
        userId: req.user.id,
        userRole: req.user.role,
        isSuperAdmin: req.user.is_super_admin,
        filterUserId
    });
    res.status(200).json({ date, ...data });
});

const getDateRangeReport = asyncHandler(async (req, res) => {
    const { fromDate, toDate } = req.params;

    validateDateParam(fromDate, 'fromDate');
    validateDateParam(toDate, 'toDate');

    const fromMs = new Date(fromDate).getTime();
    const toMs = new Date(toDate).getTime();

    if (fromMs > toMs) {
        throw new AppError('fromDate must be before or equal to toDate', 400);
    }

    const days = Math.round((toMs - fromMs) / 86400000) + 1;
    if (days > MAX_REPORT_DAYS) {
        throw new AppError(`Date range cannot exceed ${MAX_REPORT_DAYS} days`, 400);
    }

    const filterUserId = req.user.role === 'admin' && req.query.userId
        ? parseInt(req.query.userId, 10)
        : null;

    const data = await fetchReportData({
        fromDate,
        toDate,
        userId: req.user.id,
        userRole: req.user.role,
        isSuperAdmin: req.user.is_super_admin,
        filterUserId
    });

    res.status(200).json({ fromDate, toDate, days, ...data });
});

module.exports = { getDailyReport, getDateRangeReport };
