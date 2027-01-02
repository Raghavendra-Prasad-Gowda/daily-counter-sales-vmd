/** The admin's stock views: one day split by shift, and totals over a date range. */
const prisma = require('../lib/prisma');
const { getRatesMapForDate } = require('../utils/ratesHelper');
const { shiftHasRouteReturn, isMiddayShift, totalsByProduct } = require('./shiftStock');
const { dayOpeningMap, closingStockMap } = require('./openingStockService');

const NOTHING = { intake: 0, intake_3pm: 0, route_return: 0, night_stock: 0 };

const activeProducts = () => prisma.product.findMany({
    where: { is_active: true },
    include: { category: true },
    orderBy: [{ category: { display_order: 'asc' } }, { display_order: 'asc' }]
});

const shiftsInOrder = () => prisma.shift.findMany({ orderBy: { display_order: 'asc' } });

const shiftLocksOn = async (date) => {
    const locks = await prisma.shiftLock.findMany({
        where: { date },
        include: { locker: { select: { username: true } } }
    });
    return Object.fromEntries(locks.map(lock => [lock.shift_id, lock]));
};

const savedRows = async (date, userIds) => (userIds.length === 0 ? [] : prisma.dailyInventory.findMany({
    where: { date, created_by: { in: userIds }, is_system_row: false }
}));

const usersByShift = async (shifts, extraWhere = {}) => {
    const users = await prisma.user.findMany({
        where: { shift_id: { in: shifts.map(s => s.id) }, ...extraWhere },
        select: { id: true, username: true, shift_id: true }
    });
    return users.reduce((acc, u) => {
        if (!acc[u.shift_id]) acc[u.shift_id] = [];
        acc[u.shift_id].push(u);
        return acc;
    }, {});
};

/** One shift's figures for each product. A null `opening` (previous shift not finalized) leaves the totals unknown. */
const shiftProductData = ({ products, shift, shown, openings }) => {
    const midday = isMiddayShift(shift);
    const hasRR = shiftHasRouteReturn(shift);
    const data = {};
    products.forEach(p => {
        const agg = shown[p.id] || NOTHING;
        const opening = openings ? (openings[p.id] ?? 0) : null;
        const rr = hasRR ? agg.route_return : 0;
        const totalFlow = opening !== null ? (opening + agg.intake + (midday ? agg.intake_3pm : 0) + rr) : null;
        data[p.id] = {
            opening,
            intake: agg.intake,
            intake_3pm: midday ? agg.intake_3pm : undefined,
            route_return: hasRR ? agg.route_return : undefined,
            night_stock: agg.night_stock,
            total_flow: totalFlow,
            sold_qty: totalFlow !== null ? (totalFlow - agg.night_stock) : null
        };
    });
    return data;
};

/** What the shift after this one opens with. */
const handOver = ({ products, previous, closing, hasUsers, isFinalized }) => Object.fromEntries(products.map(p => {
    // No users assigned to this shift — carry the chain through unchanged
    if (!hasUsers) return [p.id, previous[p.id]];
    // Shift not yet finalized — next shift's opening is unknown
    if (!isFinalized) return [p.id, null];
    return [p.id, closing[p.id] ? closing[p.id].night_stock : (previous[p.id] ?? 0)];
}));

// Opening is only known once the PREVIOUS shift is finalized. The first shift opens from the system row;
// a previous shift with nobody assigned is passed through.
const isOpeningKnown = (shift, { shifts, chainUsers, locks }) => {
    if (shift.display_order === 1) return true;
    const prevShift = shifts.find(s => s.display_order === shift.display_order - 1);
    const prevHasUsers = prevShift ? (chainUsers[prevShift.id] || []).length > 0 : false;
    return prevHasUsers ? (locks[prevShift.id]?.is_locked ?? false) : true;
};

/**
 * Walks the shifts in order, carrying each one's closing stock to the next.
 * `shownUsers` decides whose intake and sales are shown; `chainUsers` (always everyone) drives the hand-over, so
 * filtering by one person does not break the chain.
 */
const shiftBreakdownsFor = async ({ date, shifts, products, locks, dayOpening, shownUsers, chainUsers, filtered }) => {
    let previous = { ...dayOpening };
    const breakdowns = [];

    for (const shift of shifts) {
        const users = shownUsers[shift.id] || [];
        const userIds = users.map(u => u.id);
        const everyoneIds = (chainUsers[shift.id] || []).map(u => u.id);

        const rows = await savedRows(date, userIds);
        const chainRows = filtered && everyoneIds.length !== userIds.length && everyoneIds.length > 0
            ? await savedRows(date, everyoneIds)
            : rows;

        const openingKnown = isOpeningKnown(shift, { shifts, chainUsers, locks });

        const lockInfo = locks[shift.id];
        breakdowns.push({
            shift_id: shift.id,
            shift_name: shift.name,
            login_time: shift.login_time,
            display_order: shift.display_order,
            is_last_shift: shift.is_last_shift,
            has_route_return: shiftHasRouteReturn(shift),
            is_finalized: lockInfo?.is_locked ?? false,
            finalized_at: lockInfo?.locked_at ?? null,
            finalized_by: lockInfo?.locker?.username ?? null,
            user_names: users.map(u => u.username),
            product_data: shiftProductData({ products, shift, shown: totalsByProduct(rows, shift), openings: openingKnown ? previous : null })
        });

        previous = handOver({
            products,
            previous,
            closing: totalsByProduct(chainRows, shift),
            hasUsers: everyoneIds.length > 0,
            isFinalized: lockInfo?.is_locked ?? false
        });
    }
    return breakdowns;
};

/** One object per priced product, with its per-shift detail and day totals. */
const productRows = ({ products, ratesMap, dayOpening, shiftBreakdowns }) => {
    // Build the result — one object per product with per-shift detail
    return products
        .filter(p => !!ratesMap[p.id])
        .map(product => {
            const rate = ratesMap[product.id];
            const sellingPrice = parseFloat(rate?.selling_price || 0);
            const purchasePrice = parseFloat(rate?.purchase_price || 0);

            // Sum sold across all shifts (use each shift's calculation)
            let totalSold = 0;
            let soldIsPartial = false;
            let totalIntake = 0;
            let totalRouteReturn = 0;
            let finalNightStock = 0;

            const shiftDetails = shiftBreakdowns.map(sb => {
                const pd = sb.product_data[product.id] || {
                    opening: 0, intake: 0, route_return: undefined,
                    night_stock: 0, total_flow: 0, sold_qty: 0
                };
                // Midday's 3 PM intake is stored separately (intake_3pm) but is part of what was received
                totalIntake += pd.intake + (pd.intake_3pm || 0);
                if (pd.route_return !== undefined) totalRouteReturn += pd.route_return;
                if (pd.sold_qty !== null && pd.sold_qty !== undefined) {
                    totalSold += pd.sold_qty;
                } else {
                    soldIsPartial = true;
                }
                if (sb.is_last_shift) finalNightStock = pd.night_stock;

                return {
                    shift_name: sb.shift_name,
                    login_time: sb.login_time,
                    has_route_return: sb.has_route_return,
                    is_finalized: sb.is_finalized,
                    opening: pd.opening,
                    intake: pd.intake,
                    intake_3pm: pd.intake_3pm,
                    route_return: pd.route_return,
                    night_stock: pd.night_stock,
                    total_flow: pd.total_flow,
                    sold_qty: pd.sold_qty
                };
            });

            return {
                product_id: product.id,
                product_name: product.type || product.name,
                product_full_name: product.name,
                unit: product.unit,
                category: product.category?.name || 'Other',
                category_order: product.category?.display_order ?? 999,
                day_opening: dayOpening[product.id] ?? null,
                shifts: shiftDetails,
                total_intake: totalIntake,
                total_route_return: totalRouteReturn,
                final_night_stock: finalNightStock,
                total_sold: soldIsPartial ? null : totalSold,
                selling_price: sellingPrice,
                purchase_price: purchasePrice,
                total_sales: soldIsPartial ? null : totalSold * sellingPrice,
                total_profit: soldIsPartial ? null : totalSold * (sellingPrice - purchasePrice)
            };
        });
};

const shiftMeta = (shiftBreakdowns) => {
    // Attach shift meta (for the status bar in the UI)
    return shiftBreakdowns.map(sb => ({
        shift_id: sb.shift_id,
        shift_name: sb.shift_name,
        login_time: sb.login_time,
        display_order: sb.display_order,
        is_last_shift: sb.is_last_shift,
        has_route_return: sb.has_route_return,
        is_finalized: sb.is_finalized,
        finalized_at: sb.finalized_at,
        finalized_by: sb.finalized_by,
        user_names: sb.user_names
    }));
};

/** `GET /daily/:date/aggregate`: every shift's figures for a date, optionally showing one user's. */
const aggregateDay = async ({ date, targetDate, filterUserId }) => {
    const shifts = await shiftsInOrder();
    const products = await activeProducts();
    const ratesMap = await getRatesMapForDate(date);
    const locks = await shiftLocksOn(targetDate);
    const dayOpening = await dayOpeningMap(targetDate);

    const shownUsers = await usersByShift(shifts, filterUserId ? { id: filterUserId } : {});
    const chainUsers = filterUserId ? await usersByShift(shifts) : shownUsers;

    const shiftBreakdowns = await shiftBreakdownsFor({
        date: targetDate, shifts, products, locks, dayOpening, shownUsers, chainUsers, filtered: Boolean(filterUserId)
    });

    return {
        shifts: shiftMeta(shiftBreakdowns),
        products: productRows({ products, ratesMap, dayOpening, shiftBreakdowns })
    };
};

// This summary reads the previous shift's closing whether or not it was finalized.
const summaryOpenings = async (date, shift, shifts) => {
    if (shift.display_order === 1) return dayOpeningMap(date);
    const prevShift = shifts.find(s => s.display_order === shift.display_order - 1);
    if (!prevShift) return {};
    const prevUsers = await prisma.user.findMany({ where: { shift_id: prevShift.id }, select: { id: true } });
    if (prevUsers.length === 0) return {};
    return closingStockMap(date, prevUsers.map(u => u.id));
};

const summaryItems = ({ products, ratesMap, shift, openingStockMap, totals }) => {
    const hasRR = shiftHasRouteReturn(shift);
    const midday = isMiddayShift(shift);
    return products
        .filter(p => !!ratesMap[p.id])
        .map(p => {
            const agg = totals[p.id] || NOTHING;
            const opening = openingStockMap[p.id] ?? null;
            const rr = hasRR ? agg.route_return : 0;
            const stock3pm = midday ? agg.intake_3pm : 0;
            const totalFlow = (parseFloat(opening) || 0) + agg.intake + stock3pm + rr;
            const soldQty = totalFlow - agg.night_stock;
            const sellingPrice = parseFloat(ratesMap[p.id]?.selling_price) || 0;
            return {
                product_id: p.id,
                product_name: p.name,
                product_type: p.type,
                unit: p.unit,
                category: p.category?.name,
                opening_stock: opening,
                stock_received: agg.intake,
                stock_3pm: midday ? agg.intake_3pm : undefined,
                route_return: hasRR ? agg.route_return : undefined,
                night_stock: agg.night_stock,
                total_stock: totalFlow,
                sold_qty: soldQty,
                total_sales: soldQty * sellingPrice,
                selling_price: sellingPrice
            };
        });
};

/** `GET /daily/:date/shifts-summary`: each shift's sheet added up, keyed by shift name. */
const summariseShifts = async ({ date, targetDate }) => {
    const shifts = await shiftsInOrder();
    const products = await prisma.product.findMany({
        where: { is_active: true },
        include: { category: true }
    });
    const ratesMap = await getRatesMapForDate(date);
    const locks = await shiftLocksOn(targetDate);

    const summaryByShift = {};
    for (const shift of shifts) {
        const users = await prisma.user.findMany({
            where: { shift_id: shift.id },
            select: { id: true, username: true }
        });
        const openingStockMap = await summaryOpenings(targetDate, shift, shifts);
        const inventoryRows = await savedRows(targetDate, users.map(u => u.id));
        const lockInfo = locks[shift.id];

        summaryByShift[shift.name] = {
            shift_id: shift.id,
            shift_name: shift.name,
            login_time: shift.login_time,
            display_order: shift.display_order,
            is_last_shift: shift.is_last_shift,
            has_route_return: shiftHasRouteReturn(shift),
            is_locked: lockInfo?.is_locked ?? false,
            locked_at: lockInfo?.locked_at ?? null,
            locked_by_username: lockInfo?.locker?.username ?? null,
            users: users.map(u => u.username),
            items: summaryItems({ products, ratesMap, shift, openingStockMap, totals: totalsByProduct(inventoryRows, shift) })
        };
    }
    return summaryByShift;
};

/** `GET /range/aggregate`: one aggregation query across the range, priced at the end date's rates. */
const aggregateRange = async ({ start, end, endDate, filterUserId }) => {
    const products = await prisma.product.findMany({
        where: { is_active: true },
        include: { category: true },
        orderBy: [{ category: { display_order: 'asc' } }, { display_order: 'asc' }]
    });

    // Use rates as of the endDate (most recent applicable pricing)
    const ratesMap = await getRatesMapForDate(endDate);

    // One aggregated query across the full date range
    const aggregated = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: {
            date: { gte: start, lte: end },
            is_system_row: false,
            ...(filterUserId && { created_by: filterUserId })
        },
        _sum: {
            stock_5am:    true,
            stock_12pm:   true,
            stock_3pm:    true,
            route_return: true,
            remaining:    true   // DB field "remaining" stores sold_qty
        }
    });

    const aggByProduct = {};
    aggregated.forEach(row => {
        aggByProduct[row.product_id] = {
            total_intake:
                (parseFloat(row._sum.stock_5am)  || 0) +
                (parseFloat(row._sum.stock_12pm) || 0) +
                (parseFloat(row._sum.stock_3pm)  || 0),
            total_route_return: parseFloat(row._sum.route_return) || 0,
            total_sold:         parseFloat(row._sum.remaining)    || 0
        };
    });

    return products
        .filter(p => !!ratesMap[p.id])
        .map(product => {
            const rate         = ratesMap[product.id];
            const sellingPrice = parseFloat(rate?.selling_price  || 0);
            const purchasePrice= parseFloat(rate?.purchase_price || 0);
            const agg          = aggByProduct[product.id] || { total_intake: 0, total_route_return: 0, total_sold: 0 };

            return {
                product_id:        product.id,
                product_name:      product.type || product.name,
                product_full_name: product.name,
                unit:              product.unit,
                category:          product.category?.name || 'Other',
                category_order:    product.category?.display_order ?? 999,
                total_intake:      agg.total_intake,
                total_route_return:agg.total_route_return,
                total_sold:        agg.total_sold,
                selling_price:     sellingPrice,
                purchase_price:    purchasePrice,
                total_sales:       agg.total_sold * sellingPrice,
                total_profit:      agg.total_sold * (sellingPrice - purchasePrice)
            };
        });
};

module.exports = { aggregateDay, summariseShifts, aggregateRange };
