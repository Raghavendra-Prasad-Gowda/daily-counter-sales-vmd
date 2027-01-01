const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { calculateInventoryStats } = require('../utils/calculations');
const { getRatesMapForDate } = require('../utils/ratesHelper');
const { isRealCalendarDate } = require('../utils/validate');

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
    if (isNaN(d.getTime()) || !isRealCalendarDate(value)) {
        throw new AppError(`${name} is not a valid date`, 400);
    }
};

/**
 * Validates a fromDate/toDate range and returns { fromMs, toMs, days }.
 * Throws AppError 400 if dates are invalid, inverted, or exceed MAX_REPORT_DAYS.
 */
const validateDateRange = (fromDate, toDate) => {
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

    return { fromMs, toMs, days };
};

/**
 * Shared logic to fetch report data for any date range (1 day or many days).
 * filterUserId: optional — when set by admin, restricts data to that salesperson.
 */
const fetchReportData = async ({ fromDate, toDate, userId, userRole, isSuperAdmin, filterUserId }) => {
    const startDate = new Date(fromDate);
    const endDate = new Date(toDate);
    const toDateStr = endDate.toISOString().split('T')[0];

    // When an admin views all shifts together we must only count the LAST shift's
    // night_stock as the end-of-day remainder. Earlier shifts' night_stock values are
    // hand-offs to the next shift and must not be subtracted from total flow.
    // We resolve last-shift rows via created_by (always set) rather than shift_id
    // (optional and may be null in older rows).
    let lastShiftUserIds = null; // null → no filtering; Set → filter to these user IDs
    if (userRole === 'admin' && !filterUserId) {
        const lastShift = await prisma.shift.findFirst({ where: { is_last_shift: true } });
        if (lastShift) {
            const lastShiftUsers = await prisma.user.findMany({
                where: { shift_id: lastShift.id },
                select: { id: true }
            });
            if (lastShiftUsers.length > 0) {
                lastShiftUserIds = new Set(lastShiftUsers.map(u => u.id));
            }
        }
    }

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

    // One person's report: the shop's day-opening is only the first shift's opening. Later shifts start from
    // the previous shift's hand-over, so use the figures worked out when each row was saved.
    const singleUser = userRole !== 'admin' || Boolean(filterUserId);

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
                night_stock: 0,
                saved_sold: 0,
                saved_opening: null
            };
        }

        const hasSaved = singleUser && item.total_stock != null && item.remaining != null;
        if (hasSaved) {
            aggregated[id].saved_sold += parseFloat(item.remaining);
            if (itemDateStr === startDate.toISOString().split('T')[0]) {
                const received = [item.stock_5am, item.stock_12pm, item.stock_3pm, item.route_return]
                    .reduce((sum, v) => sum + parseFloat(v || 0), 0);
                aggregated[id].saved_opening = parseFloat(item.total_stock) - received;
            }
        } else {
            aggregated[id].unsaved = true;
        }

        aggregated[id].stock_5am += parseFloat(item.stock_5am || 0);
        aggregated[id].stock_12pm += parseFloat(item.stock_12pm || 0);
        aggregated[id].stock_3pm += parseFloat(item.stock_3pm || 0);
        aggregated[id].route_return += parseFloat(item.route_return || 0);

        // Only capture night stock from the LAST day of the range.
        // When viewing all shifts (admin, no user filter), also restrict to the last
        // shift's users — intermediate shifts' night_stock values are hand-offs and
        // must not be subtracted from the total flow.
        if (itemDateStr === toDateStr) {
            if (!lastShiftUserIds || lastShiftUserIds.has(item.created_by)) {
                aggregated[id].night_stock += parseFloat(item.night_stock || 0);
            }
        }
    });

    // 5. Final calculation
    let totalRevenue = 0;
    let totalProfit = 0;

    const items = Object.values(aggregated).map(({ saved_sold, saved_opening, unsaved, ...item }) => {
        const rate = ratesMap[item.id];
        const sellingPrice = parseFloat(rate?.selling_price || 0);
        const purchasePrice = parseFloat(rate?.purchase_price || 0);
        const useSaved = singleUser && !unsaved;
        const dayOpening = openingStockMap[item.id] ?? null;
        // A saved 0 with no system row stays "not recorded" rather than a made-up 0
        const openingStock = !useSaved ? dayOpening : (saved_opening === 0 && dayOpening === null ? null : saved_opening);

        const stats = calculateInventoryStats({ ...item, opening_stock: openingStock ?? 0 }, sellingPrice, purchasePrice);
        if (useSaved) {
            stats.soldQty = saved_sold;
            stats.totalSales = saved_sold * sellingPrice;
            stats.totalProfit = saved_sold * (sellingPrice - purchasePrice);
        }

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
    const { days } = validateDateRange(fromDate, toDate);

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

/**
 * Salesperson report: per-user aggregated sales for a date range.
 * Admin only. Returns each salesperson's sold quantities, revenue, profit.
 */
const fetchSalespersonReportData = async ({ fromDate, toDate }) => {
    const startDate = new Date(fromDate);
    const endDate = new Date(toDate);

    // Fetch all non-system inventory entries, include user + shift + product info
    const inventory = await prisma.dailyInventory.findMany({
        where: {
            date: { gte: startDate, lte: endDate },
            is_system_row: false,
            product: { is_active: true }
        },
        include: {
            product: { include: { category: true } },
            user: { include: { shift: true } }
        }
    });

    // Get rates effective on end date
    const ratesMap = await getRatesMapForDate(toDate);

    // Aggregate by user, then by product
    const userMap = {};
    inventory.forEach(item => {
        const userId = item.created_by;
        const productId = item.product_id;

        if (!userMap[userId]) {
            userMap[userId] = {
                userId,
                username: item.user?.username || `User ${userId}`,
                shift: item.user?.shift?.name || null,
                products: {}
            };
        }

        const userEntry = userMap[userId];
        if (!userEntry.products[productId]) {
            userEntry.products[productId] = {
                productId,
                productName: item.product.name,
                productType: item.product.type || '',
                unit: item.product.unit || '',
                category: item.product.category?.name || 'Uncategorized',
                category_display_order: item.product.category?.display_order ?? 999,
                product_display_order: item.product.display_order ?? 999,
                // Use pre-computed values stored at save time (opening_stock already
                // factored in): 'remaining' = soldQty, 'total_stock' = totalFlow
                sold_qty_sum: 0,
                total_flow_sum: 0
            };
        }

        const p = userEntry.products[productId];
        // item.remaining = soldQty (opening + received - night), computed correctly at save
        p.sold_qty_sum += parseFloat(item.remaining || 0);
        p.total_flow_sum += parseFloat(item.total_stock || 0);
    });

    // Calculate stats per user per product
    const salespersons = Object.values(userMap).map(user => {
        let totalSales = 0;
        let totalProfit = 0;

        const products = Object.values(user.products).map(p => {
            const rate = ratesMap[p.productId];
            const sellingPrice = parseFloat(rate?.selling_price || 0);
            const purchasePrice = parseFloat(rate?.purchase_price || 0);

            const soldQty = p.sold_qty_sum;
            const itemTotalSales = soldQty * sellingPrice;
            const itemTotalProfit = soldQty * (sellingPrice - purchasePrice);

            totalSales += itemTotalSales;
            totalProfit += itemTotalProfit;

            return {
                productName: p.productType || p.productName,
                unit: p.unit,
                category: p.category,
                category_display_order: p.category_display_order,
                product_display_order: p.product_display_order,
                sold_qty: soldQty,
                price: sellingPrice,
                total_sales: itemTotalSales,
                total_profit: itemTotalProfit
            };
        }).filter(p => p.sold_qty !== 0 || p.total_sales !== 0)
          .sort((a, b) => {
              if (a.category_display_order !== b.category_display_order) return a.category_display_order - b.category_display_order;
              return a.product_display_order - b.product_display_order;
          });

        return {
            userId: user.userId,
            username: user.username,
            shift: user.shift,
            products,
            totalSales,
            totalProfit
        };
    }).sort((a, b) => a.username.localeCompare(b.username));

    const grandTotalSales = salespersons.reduce((s, u) => s + u.totalSales, 0);
    const grandTotalProfit = salespersons.reduce((s, u) => s + u.totalProfit, 0);

    return { salespersons, grandTotalSales, grandTotalProfit };
};

const getSalespersonReport = asyncHandler(async (req, res) => {
    const { fromDate, toDate } = req.params;
    const { days } = validateDateRange(fromDate, toDate);

    const data = await fetchSalespersonReportData({ fromDate, toDate });
    res.status(200).json({ fromDate, toDate, days, ...data });
});

module.exports = {
    fetchReportData,
    getDailyReport, getDateRangeReport, getSalespersonReport };
