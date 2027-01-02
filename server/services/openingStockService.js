/** Where a shift's opening stock comes from, and how one day's closing becomes the next day's opening. */
const prisma = require('../lib/prisma');
const { SYSTEM_USER_ID } = require('../utils/constants');

/** The day's opening stock per product, held on the system rows. Products without one are absent. */
const dayOpeningMap = async (date) => {
    const rows = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date, is_system_row: true },
        _max: { opening_stock: true }
    });
    const map = {};
    rows.forEach(row => {
        if (row._max.opening_stock !== null) map[row.product_id] = parseFloat(row._max.opening_stock);
    });
    return map;
};

/** What these people left at the end of the day, summed per product. */
const closingStockMap = async (date, userIds) => {
    const rows = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date, created_by: { in: userIds }, is_system_row: false },
        _sum: { night_stock: true }
    });
    const map = {};
    rows.forEach(row => {
        map[row.product_id] = row._sum.night_stock ? parseFloat(row._sum.night_stock) : 0;
    });
    return map;
};

/**
 * The opening stock map for a shift on a date.
 *   First shift  → the system rows (propagated from the previous day)
 *   Later shifts → the previous shift's summed night_stock, only once that shift is finalized
 */
const computeOpeningStockMap = async (targetDate, shift) => {
    if (!shift || shift.display_order === 1) return dayOpeningMap(targetDate);

    const prevShift = await prisma.shift.findFirst({ where: { display_order: shift.display_order - 1 } });
    if (!prevShift) return {};
    const prevShiftLock = await prisma.shiftLock.findUnique({
        where: { date_shift_id: { date: targetDate, shift_id: prevShift.id } }
    });
    if (!prevShiftLock?.is_locked) return {};
    const prevUsers = await prisma.user.findMany({ where: { shift_id: prevShift.id }, select: { id: true } });
    if (prevUsers.length === 0) return {};
    return closingStockMap(targetDate, prevUsers.map(u => u.id));
};

/**
 * Propagates the last shift's night_stock → next day's system-row opening_stock.
 * Called after the last shift finalizes, and also by the day-lock mechanism. Upserts only, so safe to re-run.
 */
const propagateOpeningStockFromLastShift = async (lockDate, tx = prisma) => {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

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

module.exports = { dayOpeningMap, closingStockMap, computeOpeningStockMap, propagateOpeningStockFromLastShift };
