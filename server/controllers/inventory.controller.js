const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { calculateInventoryStats } = require('../utils/calculations');
const { getRatesMapForDate } = require('../utils/ratesHelper');
const { schemas, validate } = require('../utils/validate');
const { SYSTEM_USER_ID } = require('../utils/constants');

/**
 * Maps a shift's display_order to the DB stock column it "owns".
 *   1 (Morning / 5 AM)  → stock_5am
 *   2 (Midday  / 12 PM) → stock_12pm
 *   3+ / last shift     → stock_3pm
 */
const shiftStockField = (displayOrder) => {
    if (displayOrder === 1) return 'stock_5am';
    if (displayOrder === 2) return 'stock_12pm';
    return 'stock_3pm';
};

/**
 * Returns the opening stock map for a given shift on a given date.
 *   First shift  → use system row (propagated from previous day)
 *   Later shifts → use previous shift's users' summed night_stock
 */
const computeOpeningStockMap = async (targetDate, shift) => {
    const openingStockMap = {};

    if (!shift || shift.display_order === 1) {
        // First shift: opening comes from the system row (previous day's lock propagation)
        const rows = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: targetDate, is_system_row: true },
            _max: { opening_stock: true }
        });
        rows.forEach(row => {
            if (row._max.opening_stock !== null) {
                openingStockMap[row.product_id] = parseFloat(row._max.opening_stock);
            }
        });
    } else {
        // Later shifts: opening = previous shift's combined night_stock
        const prevShift = await prisma.shift.findFirst({
            where: { display_order: shift.display_order - 1 }
        });
        if (prevShift) {
            const prevUsers = await prisma.user.findMany({
                where: { shift_id: prevShift.id },
                select: { id: true }
            });
            if (prevUsers.length > 0) {
                const prevUserIds = prevUsers.map(u => u.id);
                const nightStocks = await prisma.dailyInventory.groupBy({
                    by: ['product_id'],
                    where: {
                        date: targetDate,
                        created_by: { in: prevUserIds },
                        is_system_row: false
                    },
                    _sum: { night_stock: true }
                });
                nightStocks.forEach(row => {
                    openingStockMap[row.product_id] = row._sum.night_stock
                        ? parseFloat(row._sum.night_stock)
                        : 0;
                });
            }
        }
    }
    return openingStockMap;
};

// ---------------------------------------------------------------------------
// GET /api/inventory/daily/:date  — shift-aware salesperson view
// ---------------------------------------------------------------------------
const getDailyInventory = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const targetDate = new Date(date);
    const userId = req.user.id;

    // Fetch user with shift info
    const userRecord = await prisma.user.findUnique({
        where: { id: userId },
        include: { shift: true }
    });
    const shift = userRecord?.shift ?? null;

    const products = await prisma.product.findMany({
        where: { is_active: true },
        include: { category: true }
    });

    // Existing rows for this user on this date
    const inventory = await prisma.dailyInventory.findMany({
        where: { date: targetDate, created_by: userId, is_system_row: false }
    });
    const inventoryMap = {};
    inventory.forEach(item => { inventoryMap[item.product_id] = item; });

    const ratesMap = await getRatesMapForDate(date);
    const openingStockMap = await computeOpeningStockMap(targetDate, shift);

    const stockField = shift ? shiftStockField(shift.display_order) : 'stock_5am';
    const isLastShift = shift?.is_last_shift ?? false;

    const result = products
        .filter(p => !!ratesMap[p.id])
        .map(product => {
            const existing = inventoryMap[product.id];
            const rate = ratesMap[product.id];
            const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
            const openingStock = openingStockMap[product.id] ?? null;

            const stockReceived = existing ? (parseFloat(existing[stockField]) || 0) : '';
            const routeReturn = isLastShift ? (existing ? (parseFloat(existing.route_return) || 0) : '') : 0;
            const nightStock = existing ? (parseFloat(existing.night_stock) || 0) : '';

            const openingVal = parseFloat(openingStock) || 0;
            const receivedVal = parseFloat(stockReceived) || 0;
            const returnVal = parseFloat(routeReturn) || 0;
            const nightVal = parseFloat(nightStock) || 0;

            const totalFlow = openingVal + receivedVal + returnVal;
            const soldQty = totalFlow - nightVal;

            return {
                product_id: product.id,
                product: {
                    id: product.id,
                    name: product.name,
                    type: product.type,
                    unit: product.unit,
                    category: product.category
                },
                date: targetDate,
                created_by: userId,
                opening_stock: openingStock,
                stock_received: stockReceived,
                route_return: isLastShift ? routeReturn : undefined,
                night_stock: nightStock,
                total_stock: totalFlow,
                remaining: soldQty,
                total_cost: soldQty * sellingPrice,
                selling_price: sellingPrice,
                shift_field: stockField,
                is_last_shift: isLastShift
            };
        });

    res.status(200).json(result);
});

// ---------------------------------------------------------------------------
// POST /api/inventory/daily  — shift-aware save with auto-lock
// ---------------------------------------------------------------------------
const upsertInventory = asyncHandler(async (req, res) => {
    const data = validate(schemas.upsertInventory, req, res);
    if (!data) return;

    const { date, items } = data;
    const userId = req.user.id;
    const inventoryDate = new Date(date);

    // Fetch user's shift
    const userRecord = await prisma.user.findUnique({
        where: { id: userId },
        include: { shift: true }
    });
    const shift = userRecord?.shift ?? null;

    if (req.user.role !== 'admin') {
        // Check shift-level lock (not day lock)
        if (shift) {
            const shiftLock = await prisma.shiftLock.findUnique({
                where: { date_shift_id: { date: inventoryDate, shift_id: shift.id } }
            });
            if (shiftLock?.is_locked) {
                throw new AppError('Your shift has been submitted and locked. Contact admin to unlock.', 403);
            }
        } else {
            // No shift assigned – fall back to day-level lock check
            const lock = await prisma.inventoryLock.findUnique({
                where: { date: inventoryDate }
            });
            if (lock?.is_locked) {
                throw new AppError('This inventory sheet has been locked by admin and cannot be edited.', 403);
            }
        }
    }

    const stockField = shift ? shiftStockField(shift.display_order) : 'stock_5am';
    const isLastShift = shift?.is_last_shift ?? false;

    // Get opening stock for total/remaining calculation
    const openingStockMap = await computeOpeningStockMap(inventoryDate, shift);

    const results = await prisma.$transaction(async (tx) => {
        const upserts = items.map(item => {
            const productId = parseInt(item.product_id);
            const openingStock = openingStockMap[productId] ?? 0;

            const stockReceived = parseFloat(item.stock_received) || 0;
            const routeReturn = isLastShift ? (parseFloat(item.route_return) || 0) : 0;
            const nightStock = parseFloat(item.night_stock) || 0;

            const totalFlow = openingStock + stockReceived + routeReturn;
            const soldQty = totalFlow - nightStock;

            // Build the stock field update object — only set the user's shift column
            const stockFields = {
                stock_5am: 0,
                stock_12pm: 0,
                stock_3pm: 0
            };
            stockFields[stockField] = stockReceived;

            return tx.dailyInventory.upsert({
                where: {
                    product_id_date_created_by_is_system_row: {
                        product_id: productId,
                        date: inventoryDate,
                        created_by: userId,
                        is_system_row: false
                    }
                },
                update: {
                    ...stockFields,
                    route_return: routeReturn,
                    night_stock: nightStock,
                    total_stock: totalFlow,
                    remaining: soldQty,
                    shift_id: shift?.id ?? null,
                    updated_at: new Date()
                },
                create: {
                    product_id: productId,
                    date: inventoryDate,
                    ...stockFields,
                    route_return: routeReturn,
                    night_stock: nightStock,
                    total_stock: totalFlow,
                    remaining: soldQty,
                    created_by: userId,
                    is_system_row: false,
                    shift_id: shift?.id ?? null
                }
            });
        });

        const savedRows = await Promise.all(upserts);

        // Auto-lock this shift after save (salesperson only)
        if (req.user.role !== 'admin' && shift) {
            await tx.shiftLock.upsert({
                where: { date_shift_id: { date: inventoryDate, shift_id: shift.id } },
                update: {
                    is_locked: true,
                    locked_by: userId,
                    locked_at: new Date(),
                    updated_at: new Date()
                },
                create: {
                    date: inventoryDate,
                    shift_id: shift.id,
                    is_locked: true,
                    locked_by: userId,
                    locked_at: new Date()
                }
            });
        }

        return savedRows;
    });

    // If last shift and not admin: propagate opening stock to next day
    if (req.user.role !== 'admin' && isLastShift) {
        await propagateOpeningStockFromLastShift(inventoryDate);
    }

    res.status(200).json(results);
});

/**
 * Propagates last shift's night_stock → next day's system-row opening_stock.
 * Called after the last shift saves, and also by the day-lock mechanism.
 */
const propagateOpeningStockFromLastShift = async (lockDate, tx = prisma) => {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

    // Find last shift
    const lastShift = await tx.shift.findFirst({ where: { is_last_shift: true } });

    let whereClause = { date: lockDate, is_system_row: false };
    if (lastShift) {
        const lastShiftUsers = await tx.user.findMany({
            where: { shift_id: lastShift.id },
            select: { id: true }
        });
        if (lastShiftUsers.length > 0) {
            whereClause.created_by = { in: lastShiftUsers.map(u => u.id) };
        }
    }

    const aggregatedData = await tx.dailyInventory.groupBy({
        by: ['product_id'],
        where: whereClause,
        _sum: { night_stock: true }
    });

    const aggregatedMap = {};
    aggregatedData.forEach(row => {
        aggregatedMap[row.product_id] = row._sum.night_stock ? parseFloat(row._sum.night_stock) : 0;
    });

    const products = await tx.product.findMany({ where: { is_active: true } });

    await Promise.all(
        products.map(product => {
            const openingStock = aggregatedMap[product.id] ?? 0;
            return tx.dailyInventory.upsert({
                where: {
                    product_id_date_created_by_is_system_row: {
                        product_id: product.id,
                        date: nextDay,
                        created_by: SYSTEM_USER_ID,
                        is_system_row: true
                    }
                },
                update: { opening_stock: openingStock, updated_at: new Date() },
                create: {
                    product_id: product.id,
                    date: nextDay,
                    opening_stock: openingStock,
                    stock_5am: 0,
                    stock_12pm: 0,
                    stock_3pm: 0,
                    route_return: 0,
                    night_stock: 0,
                    total_stock: 0,
                    remaining: 0,
                    created_by: SYSTEM_USER_ID,
                    is_system_row: true
                }
            });
        })
    );
};

// ---------------------------------------------------------------------------
// GET /api/inventory/daily/:date/aggregate — admin aggregated view
// Uses last shift's night_stock for correct sold-qty calculation
// ---------------------------------------------------------------------------
const getAggregatedInventory = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const targetDate = new Date(date);

    const products = await prisma.product.findMany({ where: { is_active: true } });

    // Sum non-system rows (all users, all shifts)
    const aggregated = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: targetDate, is_system_row: false },
        _sum: {
            stock_5am: true,
            stock_12pm: true,
            stock_3pm: true,
            route_return: true
        }
    });

    // For night_stock: use only the last shift's users' data
    const lastShift = await prisma.shift.findFirst({ where: { is_last_shift: true } });
    let lastShiftNightStockRows = [];
    if (lastShift) {
        const lastShiftUsers = await prisma.user.findMany({
            where: { shift_id: lastShift.id },
            select: { id: true }
        });
        if (lastShiftUsers.length > 0) {
            lastShiftNightStockRows = await prisma.dailyInventory.groupBy({
                by: ['product_id'],
                where: {
                    date: targetDate,
                    created_by: { in: lastShiftUsers.map(u => u.id) },
                    is_system_row: false
                },
                _sum: { night_stock: true }
            });
        }
    } else {
        // Fallback: no shift setup — sum all night_stocks
        lastShiftNightStockRows = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: targetDate, is_system_row: false },
            _sum: { night_stock: true }
        });
    }
    const lastShiftNightStockMap = {};
    lastShiftNightStockRows.forEach(row => {
        lastShiftNightStockMap[row.product_id] = row._sum.night_stock
            ? parseFloat(row._sum.night_stock)
            : 0;
    });

    // Opening stock from system row
    const openingStockRows = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: targetDate, is_system_row: true },
        _max: { opening_stock: true }
    });
    const openingStockMap = {};
    openingStockRows.forEach(row => {
        if (row._max.opening_stock !== null) {
            openingStockMap[row.product_id] = parseFloat(row._max.opening_stock);
        }
    });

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
            const nightStock = lastShiftNightStockMap[product.id] ?? 0;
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
});

// ---------------------------------------------------------------------------
// GET /api/inventory/daily/:date/shifts-summary — per-shift breakdown for admin
// ---------------------------------------------------------------------------
const getShiftsSummary = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const targetDate = new Date(date);

    const shifts = await prisma.shift.findMany({ orderBy: { display_order: 'asc' } });
    const products = await prisma.product.findMany({
        where: { is_active: true },
        include: { category: true }
    });
    const ratesMap = await getRatesMapForDate(date);

    // Shift locks for this date
    const shiftLocks = await prisma.shiftLock.findMany({
        where: { date: targetDate },
        include: { locker: { select: { username: true } } }
    });
    const shiftLockMap = {};
    shiftLocks.forEach(sl => { shiftLockMap[sl.shift_id] = sl; });

    const summaryByShift = {};

    for (const shift of shifts) {
        const users = await prisma.user.findMany({
            where: { shift_id: shift.id },
            select: { id: true, username: true }
        });

        let openingStockMap = {};
        if (shift.display_order === 1) {
            const rows = await prisma.dailyInventory.groupBy({
                by: ['product_id'],
                where: { date: targetDate, is_system_row: true },
                _max: { opening_stock: true }
            });
            rows.forEach(row => {
                if (row._max.opening_stock !== null) {
                    openingStockMap[row.product_id] = parseFloat(row._max.opening_stock);
                }
            });
        } else {
            const prevShift = shifts.find(s => s.display_order === shift.display_order - 1);
            if (prevShift) {
                const prevUsers = await prisma.user.findMany({
                    where: { shift_id: prevShift.id },
                    select: { id: true }
                });
                if (prevUsers.length > 0) {
                    const nightStocks = await prisma.dailyInventory.groupBy({
                        by: ['product_id'],
                        where: {
                            date: targetDate,
                            created_by: { in: prevUsers.map(u => u.id) },
                            is_system_row: false
                        },
                        _sum: { night_stock: true }
                    });
                    nightStocks.forEach(row => {
                        openingStockMap[row.product_id] = row._sum.night_stock
                            ? parseFloat(row._sum.night_stock)
                            : 0;
                    });
                }
            }
        }

        const stockField = shiftStockField(shift.display_order);
        const userIds = users.map(u => u.id);
        let inventoryRows = [];
        if (userIds.length > 0) {
            inventoryRows = await prisma.dailyInventory.findMany({
                where: { date: targetDate, created_by: { in: userIds }, is_system_row: false }
            });
        }

        // Aggregate per product across all users in this shift
        const shiftAggMap = {};
        inventoryRows.forEach(row => {
            const pid = row.product_id;
            if (!shiftAggMap[pid]) {
                shiftAggMap[pid] = { stock_received: 0, route_return: 0, night_stock: 0 };
            }
            shiftAggMap[pid].stock_received += parseFloat(row[stockField]) || 0;
            shiftAggMap[pid].route_return += parseFloat(row.route_return) || 0;
            shiftAggMap[pid].night_stock += parseFloat(row.night_stock) || 0;
        });

        const lockInfo = shiftLockMap[shift.id];

        summaryByShift[shift.name] = {
            shift_id: shift.id,
            shift_name: shift.name,
            login_time: shift.login_time,
            display_order: shift.display_order,
            is_last_shift: shift.is_last_shift,
            is_locked: lockInfo?.is_locked ?? false,
            locked_at: lockInfo?.locked_at ?? null,
            locked_by_username: lockInfo?.locker?.username ?? null,
            users: users.map(u => u.username),
            items: products
                .filter(p => !!ratesMap[p.id])
                .map(p => {
                    const agg = shiftAggMap[p.id] || { stock_received: 0, route_return: 0, night_stock: 0 };
                    const opening = openingStockMap[p.id] ?? null;
                    const openingVal = parseFloat(opening) || 0;
                    const totalFlow = openingVal + agg.stock_received + (shift.is_last_shift ? agg.route_return : 0);
                    const soldQty = totalFlow - agg.night_stock;
                    const sellingPrice = parseFloat(ratesMap[p.id]?.selling_price) || 0;
                    return {
                        product_id: p.id,
                        product_name: p.name,
                        product_type: p.type,
                        unit: p.unit,
                        category: p.category?.name,
                        opening_stock: opening,
                        stock_received: agg.stock_received,
                        route_return: shift.is_last_shift ? agg.route_return : undefined,
                        night_stock: agg.night_stock,
                        total_stock: totalFlow,
                        sold_qty: soldQty,
                        total_sales: soldQty * sellingPrice,
                        selling_price: sellingPrice
                    };
                })
        };
    }

    res.status(200).json(summaryByShift);
});

module.exports = {
    getDailyInventory,
    upsertInventory,
    getAggregatedInventory,
    getShiftsSummary,
    propagateOpeningStockFromLastShift
};
