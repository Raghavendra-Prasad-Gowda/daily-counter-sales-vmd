/** The figures behind the Counter Sales and Salesperson reports. */
const prisma = require('../lib/prisma');
const { calculateInventoryStats } = require('../utils/calculations');
const { getRatesMapForDate } = require('../utils/ratesHelper');

/**
 * When an admin views all shifts together only the LAST shift's night_stock is the end-of-day remainder; earlier
 * shifts' values are hand-offs. Rows are matched by created_by (always set) rather than shift_id (null in older
 * rows). Null means no filtering.
 */
const lastShiftUserIdsOrNull = async () => {
    const lastShift = await prisma.shift.findFirst({ where: { is_last_shift: true } });
    if (!lastShift) return null;
    const users = await prisma.user.findMany({ where: { shift_id: lastShift.id }, select: { id: true } });
    return users.length > 0 ? new Set(users.map(u => u.id)) : null;
};

const emptyTotals = (product) => ({
    productName: product.name,
    productType: product.type || '',
    category: product.category?.name || 'Uncategorized',
    category_display_order: product.category?.display_order ?? 999,
    product_display_order: product.display_order ?? 999,
    unit: product.unit || '',
    id: product.id,
    stock_5am: 0,
    stock_12pm: 0,
    stock_3pm: 0,
    route_return: 0,
    night_stock: 0,
    saved_sold: 0,
    saved_opening: null
});

const addRow = (totals, item, { singleUser, lastShiftUserIds, firstDay, lastDay }) => {
    const itemDay = new Date(item.date).toISOString().split('T')[0];
    const hasSaved = singleUser && item.total_stock != null && item.remaining != null;
    if (hasSaved) {
        totals.saved_sold += parseFloat(item.remaining);
        if (itemDay === firstDay) {
            const received = [item.stock_5am, item.stock_12pm, item.stock_3pm, item.route_return]
                .reduce((sum, v) => sum + parseFloat(v || 0), 0);
            totals.saved_opening = parseFloat(item.total_stock) - received;
        }
    } else {
        totals.unsaved = true;
    }

    ['stock_5am', 'stock_12pm', 'stock_3pm', 'route_return'].forEach((field) => {
        totals[field] += parseFloat(item[field] || 0);
    });

    // Night stock comes only from the LAST day of the range and, across all shifts, only from the last shift.
    if (itemDay === lastDay && (!lastShiftUserIds || lastShiftUserIds.has(item.created_by))) {
        totals.night_stock += parseFloat(item.night_stock || 0);
    }
};

/** Prices one product's totals at the end date's rate. */
const priceTotals = ({ saved_sold, saved_opening, unsaved, ...item }, { singleUser, rate, dayOpening }) => {
    const sellingPrice = parseFloat(rate?.selling_price || 0);
    const purchasePrice = parseFloat(rate?.purchase_price || 0);
    const useSaved = singleUser && !unsaved;
    // A saved 0 with no system row stays "not recorded" rather than a made-up 0
    const openingStock = !useSaved ? dayOpening : (saved_opening === 0 && dayOpening === null ? null : saved_opening);

    const stats = calculateInventoryStats({ ...item, opening_stock: openingStock ?? 0 }, sellingPrice, purchasePrice);
    if (useSaved) {
        stats.soldQty = saved_sold;
        stats.totalSales = saved_sold * sellingPrice;
        stats.totalProfit = saved_sold * (sellingPrice - purchasePrice);
    }

    return {
        item: {
            ...item,
            opening_stock: openingStock,
            total_flow: stats.totalFlow,
            sold_qty: stats.soldQty,
            price: sellingPrice,
            total_sales: stats.totalSales
        },
        stats,
        purchasePrice
    };
};

/**
 * Shared logic to fetch report data for any date range (1 day or many days).
 * filterUserId: optional — when set by admin, restricts data to that salesperson.
 */
const fetchReportData = async ({ fromDate, toDate, userId, userRole, isSuperAdmin, filterUserId }) => {
    const startDate = new Date(fromDate);
    const endDate = new Date(toDate);
    const toDateStr = endDate.toISOString().split('T')[0];

    const lastShiftUserIds = userRole === 'admin' && !filterUserId ? await lastShiftUserIdsOrNull() : null;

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
    const context = { singleUser, lastShiftUserIds, firstDay: startDate.toISOString().split('T')[0], lastDay: toDateStr };
    const aggregated = {};
    inventory.forEach(item => {
        const id = item.product_id;
        if (!aggregated[id]) aggregated[id] = emptyTotals(item.product);
        addRow(aggregated[id], item, context);
    });

    // 5. Final calculation
    let totalRevenue = 0;
    let totalProfit = 0;

    const seesProfit = userRole === 'admin' || isSuperAdmin;
    const items = Object.values(aggregated).map((totals) => {
        const { item, stats, purchasePrice } = priceTotals(totals, { singleUser, rate: ratesMap[totals.id], dayOpening: openingStockMap[totals.id] ?? null });
        totalRevenue += stats.totalSales;
        totalProfit += stats.totalProfit;
        if (seesProfit) {
            item.purchase_price = purchasePrice;
            item.total_profit = stats.totalProfit;
        }
        return item;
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
        totalProfit: seesProfit ? totalProfit : undefined,
        topProduct: items.length > 0
            ? items.reduce((prev, curr) => (prev.total_sales > curr.total_sales) ? prev : curr).productName
            : null
    };
};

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

module.exports = { fetchReportData, fetchSalespersonReportData };
