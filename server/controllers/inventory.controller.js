const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const { autoLockDate } = require('../services/autoLockService');
const AppError = require('../utils/AppError');
const { getRatesMapForDate } = require('../utils/ratesHelper');
const { schemas, validate, parseDateParam } = require('../utils/validate');
const { SYSTEM_USER_ID, DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');
const { getIndiaDate } = require('../services/customerLedgerService');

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
 * Only midday shift (display_order > 1 and NOT the last shift) has route returns.
 * Evening (last) shift has no route returns.
 */
const shiftHasRouteReturn = (shift) => shift ? (shift.display_order > 1 && !shift.is_last_shift) : false;

/**
 * Returns the opening stock map for a given shift on a given date.
 *   First shift  → use system row (propagated from previous day)
 *   Later shifts → use previous shift's users' summed night_stock
 */
const computeOpeningStockMap = async (targetDate, shift) => {
    const openingStockMap = {};

    if (!shift || shift.display_order === 1) {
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
        const prevShift = await prisma.shift.findFirst({
            where: { display_order: shift.display_order - 1 }
        });
        if (prevShift) {
            // Only use previous shift's night_stock as opening if that shift has been finalized
            const prevShiftLock = await prisma.shiftLock.findUnique({
                where: { date_shift_id: { date: targetDate, shift_id: prevShift.id } }
            });
            if (prevShiftLock?.is_locked) {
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
    }
    return openingStockMap;
};

// ---------------------------------------------------------------------------
// GET /api/inventory/daily/:date  — shift-aware salesperson view
// ---------------------------------------------------------------------------
const getDailyInventory = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const targetDate = new Date(date);
    if (isNaN(targetDate.getTime())) throw new AppError('Invalid date format. Use YYYY-MM-DD', 400);
    const userId = req.user.id;

    const userRecord = await prisma.user.findUnique({
        where: { id: userId },
        include: { shift: true }
    });
    const shift = userRecord?.shift ?? null;

    const products = await prisma.product.findMany({
        where: { is_active: true },
        include: { category: true }
    });

    const inventory = await prisma.dailyInventory.findMany({
        where: { date: targetDate, created_by: userId, is_system_row: false }
    });
    const inventoryMap = {};
    inventory.forEach(item => { inventoryMap[item.product_id] = item; });

    const ratesMap = await getRatesMapForDate(date);
    const openingStockMap = await computeOpeningStockMap(targetDate, shift);

    const stockField = shift ? shiftStockField(shift.display_order) : 'stock_5am';
    const hasRouteReturn = shiftHasRouteReturn(shift);
    const isLastShift = shift?.is_last_shift ?? false;
    const isMiddayShift = shift ? (shift.display_order === 2) : false;

    const result = products
        .filter(p => !!ratesMap[p.id])
        .map(product => {
            const existing = inventoryMap[product.id];
            const rate = ratesMap[product.id];
            const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
            const openingStock = openingStockMap[product.id] ?? null;

            const stockReceived = existing ? (parseFloat(existing[stockField]) || 0) : '';
            const routeReturn = hasRouteReturn
                ? (existing ? (parseFloat(existing.route_return) || 0) : '')
                : undefined;
            // Midday shift records 3PM stock in stock_3pm column
            const stock3pmReceived = isMiddayShift
                ? (existing ? (parseFloat(existing.stock_3pm) || 0) : '')
                : undefined;
            const nightStock = existing ? (parseFloat(existing.night_stock) || 0) : '';

            const openingVal = parseFloat(openingStock) || 0;
            const receivedVal = parseFloat(stockReceived) || 0;
            const returnVal = hasRouteReturn ? (parseFloat(routeReturn) || 0) : 0;
            const stock3pmVal = isMiddayShift ? (parseFloat(stock3pmReceived) || 0) : 0;
            const nightVal = parseFloat(nightStock) || 0;

            const totalFlow = openingVal + receivedVal + returnVal + stock3pmVal;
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
                stock_3pm_received: stock3pmReceived,
                route_return: routeReturn,
                night_stock: nightStock,
                total_stock: totalFlow,
                remaining: soldQty,
                total_cost: soldQty * sellingPrice,
                selling_price: sellingPrice,
                shift_field: stockField,
                has_route_return: hasRouteReturn,
                is_last_shift: isLastShift
            };
        });

    res.status(200).json(result);
});

// ---------------------------------------------------------------------------
// POST /api/inventory/daily  — shift-aware save (finalize=false) or finalize (finalize=true)
// ---------------------------------------------------------------------------
const upsertInventory = asyncHandler(async (req, res) => {
    const data = validate(schemas.upsertInventory, req, res);
    if (!data) return;

    const { date, items, finalize = false } = data;
    const userId = req.user.id;
    const inventoryDate = new Date(date);

    const userRecord = await prisma.user.findUnique({
        where: { id: userId },
        include: { shift: true }
    });
    const shift = userRecord?.shift ?? null;

    if (req.user.role !== 'admin') {
        // Salespersons can never record stock for a future date
        if (date > getIndiaDate()) {
            throw new AppError('You cannot enter inventory for a future date.', 400);
        }
        await autoLockDate(date); // a past day is closed even if nothing has looked at it yet
        // The whole-day lock applies to every salesperson, whether or not their own shift is open
        const dayLock = await prisma.inventoryLock.findUnique({
            where: { date: inventoryDate }
        });
        if (dayLock?.is_locked) {
            throw new AppError('This inventory sheet has been locked by admin and cannot be edited.', 403);
        }
        if (shift) {
            const shiftLock = await prisma.shiftLock.findUnique({
                where: { date_shift_id: { date: inventoryDate, shift_id: shift.id } }
            });
            if (shiftLock?.is_locked) {
                throw new AppError('Your shift has been finalized and locked. Contact admin to unlock.', 403);
            }
        }
    }

    // Prevent finalization if the previous shift hasn't been finalized yet
    if (req.user.role !== 'admin' && shift && finalize && shift.display_order > 1) {
        const prevShift = await prisma.shift.findFirst({
            where: { display_order: shift.display_order - 1 }
        });
        if (prevShift) {
            const prevShiftLock = await prisma.shiftLock.findUnique({
                where: { date_shift_id: { date: inventoryDate, shift_id: prevShift.id } }
            });
            if (!prevShiftLock?.is_locked) {
                throw new AppError('Previous shift must be finalized before you can finalize your shift.', 400);
            }
        }
    }

    const stockField = shift ? shiftStockField(shift.display_order) : 'stock_5am';
    const hasRouteReturn = shiftHasRouteReturn(shift);
    const isLastShift = shift?.is_last_shift ?? false;
    // Midday shift (display_order === 2) also records 3PM stock in the same row
    const isMiddayShift = shift ? (shift.display_order === 2) : false;

    // Refuse unknown products up front: otherwise the foreign key fails inside the transaction and the
    // caller sees the misleading "Cannot delete: this record has associated data".
    const requestedIds = [...new Set(items.map(item => parseInt(item.product_id, 10)))];
    const knownProducts = await prisma.product.findMany({ where: { id: { in: requestedIds } }, select: { id: true } });
    const knownIds = new Set(knownProducts.map(p => p.id));
    const unknownIds = requestedIds.filter(id => !knownIds.has(id));
    if (unknownIds.length > 0) throw new AppError(`Unknown product: ${unknownIds.join(', ')}`, 400);

    const openingStockMap = await computeOpeningStockMap(inventoryDate, shift);

    const results = await prisma.$transaction(async (tx) => {
        const upserts = items.map(item => {
            const productId = parseInt(item.product_id, 10);
            const openingStock = openingStockMap[productId] ?? 0;

            const stockReceived = parseFloat(item.stock_received) || 0;
            // Only record route_return for midday shift
            const routeReturn = hasRouteReturn ? (parseFloat(item.route_return) || 0) : 0;
            // Midday person also records 3PM stock received
            const stock3pmReceived = isMiddayShift ? (parseFloat(item.stock_3pm_received) || 0) : 0;
            const nightStock = parseFloat(item.night_stock) || 0;

            const totalFlow = openingStock + stockReceived + routeReturn + stock3pmReceived;
            const soldQty = totalFlow - nightStock;

            const stockFields = { stock_5am: 0, stock_12pm: 0, stock_3pm: 0 };
            stockFields[stockField] = stockReceived;
            if (isMiddayShift) {
                stockFields.stock_3pm = stock3pmReceived;
            }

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

        // Lock this shift atomically with the inventory save
        if (req.user.role !== 'admin' && shift && finalize) {
            await tx.shiftLock.upsert({
                where: { date_shift_id: { date: inventoryDate, shift_id: shift.id } },
                update: {
                    is_locked: true,
                    credit_locked: true,
                    locked_by: userId,
                    locked_at: new Date(),
                    updated_at: new Date()
                },
                create: {
                    date: inventoryDate,
                    shift_id: shift.id,
                    is_locked: true,
                    credit_locked: true,
                    locked_by: userId,
                    locked_at: new Date()
                }
            });
        }

        return savedRows;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    // Propagate next-day opening stock AFTER the transaction commits.
    // This is intentionally outside the transaction: propagateOpeningStockFromLastShift
    // runs multiple sequential queries which can exceed Prisma's default 5s tx timeout.
    // The function uses only upserts (idempotent), so it is safe to re-run if needed.
    if (req.user.role !== 'admin' && isLastShift && finalize) {
        await propagateOpeningStockFromLastShift(inventoryDate);
    }

    // Audit log — written only on actual finalization (not on regular saves)
    if (req.user.role !== 'admin' && shift && finalize) {
        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.SHIFT_FINALIZED,
            tableName: 'shift_locks',
            recordId: shift.id,
            newValues: {
                date,
                shift_name: shift.name,
                is_last_shift: isLastShift,
                products_saved: results.length
            },
            ipAddress: req.ip
        });

        if (isLastShift) {
            void notifySlack(SLACK_EVENTS.LAST_SHIFT_FINALIZED, {
                date,
                shiftName: shift.name,
                userId: req.user.id
            });
        } else {
            void notifySlack(SLACK_EVENTS.SHIFT_FINALIZED, {
                date,
                shiftName: shift.name,
                userId: req.user.id,
                productsCount: results.length
            });
        }
    }

    res.status(200).json({ saved: results.length, finalized: finalize });
});

/**
 * Propagates last shift's night_stock → next day's system-row opening_stock.
 * Called after the last shift finalizes, and also by the day-lock mechanism.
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

    const lockDateStr = lockDate instanceof Date
        ? lockDate.toISOString().split('T')[0]
        : String(lockDate).split('T')[0];
    void notifySlack(SLACK_EVENTS.OPENING_STOCK_PROPAGATED, {
        date: lockDateStr,
        productCount: products.length
    });
};

// ---------------------------------------------------------------------------
// GET /api/inventory/daily/:date/aggregate — per-shift breakdown for admin
// ---------------------------------------------------------------------------
const getAggregatedInventory = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const { userId } = req.query;
    const filterUserId = userId ? parseInt(userId, 10) : null;

    // Non-admin users may not view another user's data via the userId query param
    if (filterUserId && req.user.role !== 'admin' && !req.user.is_super_admin && filterUserId !== req.user.id) {
        throw new AppError('Unauthorized: cannot view another user\'s inventory', 403);
    }

    const targetDate = new Date(date);
    if (isNaN(targetDate.getTime())) throw new AppError('Invalid date format. Use YYYY-MM-DD', 400);

    const shifts = await prisma.shift.findMany({ orderBy: { display_order: 'asc' } });
    const products = await prisma.product.findMany({
        where: { is_active: true },
        include: { category: true },
        orderBy: [{ category: { display_order: 'asc' } }, { display_order: 'asc' }]
    });
    const ratesMap = await getRatesMapForDate(date);

    // Shift finalization status for this date
    const shiftLocks = await prisma.shiftLock.findMany({
        where: { date: targetDate },
        include: { locker: { select: { username: true } } }
    });
    const shiftLockMap = {};
    shiftLocks.forEach(sl => { shiftLockMap[sl.shift_id] = sl; });

    // Day opening (from system row)
    const openingRows = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: targetDate, is_system_row: true },
        _max: { opening_stock: true }
    });
    const dayOpeningMap = {};
    openingRows.forEach(row => {
        if (row._max.opening_stock !== null) {
            dayOpeningMap[row.product_id] = parseFloat(row._max.opening_stock);
        }
    });

    // Build per-shift data for each product
    // prevNightStock tracks what the next shift sees as their opening
    let prevNightStockByProduct = { ...dayOpeningMap };

    const shiftBreakdowns = []; // ordered array of shift data

    // Batch-load display users (filtered when userId param is set) for showing intake/sold
    const allShiftUsers = await prisma.user.findMany({
        where: {
            shift_id: { in: shifts.map(s => s.id) },
            ...(filterUserId ? { id: filterUserId } : {})
        },
        select: { id: true, username: true, shift_id: true }
    });
    const usersByShiftId = allShiftUsers.reduce((acc, u) => {
        if (!acc[u.shift_id]) acc[u.shift_id] = [];
        acc[u.shift_id].push(u);
        return acc;
    }, {});

    // When filtering by a specific user, also load ALL shift users for the opening stock
    // chain computation. Without this, shifts where the filtered user is absent appear to
    // have no users, causing the chain to carry the day-opening forward unchanged instead
    // of using the real night_stock from the actual shift users.
    let chainUsersByShiftId = usersByShiftId;
    if (filterUserId) {
        const chainUsers = await prisma.user.findMany({
            where: { shift_id: { in: shifts.map(s => s.id) } },
            select: { id: true, shift_id: true }
        });
        chainUsersByShiftId = chainUsers.reduce((acc, u) => {
            if (!acc[u.shift_id]) acc[u.shift_id] = [];
            acc[u.shift_id].push(u);
            return acc;
        }, {});
    }

    for (const shift of shifts) {
        const users = usersByShiftId[shift.id] || [];
        const userIds = users.map(u => u.id);
        const chainUsers = chainUsersByShiftId[shift.id] || [];
        const chainUserIds = chainUsers.map(u => u.id);
        const stockField = shiftStockField(shift.display_order);
        const hasRR = shiftHasRouteReturn(shift);

        // Fetch rows for the filtered user (used for display: intake, sold qty)
        let rows = [];
        if (userIds.length > 0) {
            rows = await prisma.dailyInventory.findMany({
                where: { date: targetDate, created_by: { in: userIds }, is_system_row: false }
            });
        }

        // When a userId filter is active and this shift has more users than the filtered
        // set, fetch all shift users' rows for the opening stock chain computation.
        let chainRows = rows;
        if (filterUserId && chainUserIds.length !== userIds.length && chainUserIds.length > 0) {
            chainRows = await prisma.dailyInventory.findMany({
                where: { date: targetDate, created_by: { in: chainUserIds }, is_system_row: false }
            });
        }

        // Aggregate per product for this shift (display: filtered user only)
        const isMidday = shift.display_order === 2;
        const byProduct = {};
        rows.forEach(row => {
            const pid = row.product_id;
            if (!byProduct[pid]) byProduct[pid] = { intake: 0, intake_3pm: 0, route_return: 0, night_stock: 0 };
            byProduct[pid].intake += parseFloat(row[stockField]) || 0;
            // Midday shift stores 3PM stock separately so admin can see 12PM and 3PM split
            if (isMidday) {
                byProduct[pid].intake_3pm += parseFloat(row.stock_3pm) || 0;
            }
            byProduct[pid].route_return += parseFloat(row.route_return) || 0;
            byProduct[pid].night_stock += parseFloat(row.night_stock) || 0;
        });

        // Aggregate night_stock from ALL shift users for opening stock chain propagation
        const chainByProduct = {};
        chainRows.forEach(row => {
            const pid = row.product_id;
            if (!chainByProduct[pid]) chainByProduct[pid] = { night_stock: 0 };
            chainByProduct[pid].night_stock += parseFloat(row.night_stock) || 0;
        });

        // Opening stock for this shift is only known once the PREVIOUS shift is finalized.
        // For the first shift, opening comes from the system row (always available).
        // For later shifts, show null (pending) until the previous shift locks.
        // Use chainUsersByShiftId so the check reflects actual shift assignments, not the filter.
        const prevShiftForOpening = shift.display_order > 1
            ? shifts.find(s => s.display_order === shift.display_order - 1)
            : null;
        const prevShiftHasUsers = prevShiftForOpening
            ? ((chainUsersByShiftId[prevShiftForOpening.id] || []).length > 0)
            : false;
        const prevShiftIsFinalized = shift.display_order === 1 ||
            (prevShiftHasUsers
                ? (shiftLockMap[prevShiftForOpening?.id]?.is_locked ?? false)
                : true); // No users in prev shift → treat as pass-through

        // Compute per-product sold qty and opening for this shift
        const productData = {};
        products.forEach(p => {
            const agg = byProduct[p.id] || { intake: 0, intake_3pm: 0, route_return: 0, night_stock: 0 };
            // opening is null when previous shift hasn't finalized yet (shows as — in UI)
            const opening = prevShiftIsFinalized ? (prevNightStockByProduct[p.id] ?? 0) : null;
            const rr = hasRR ? agg.route_return : 0;
            const openingVal = opening !== null ? opening : 0;
            const totalIntake = agg.intake + (isMidday ? agg.intake_3pm : 0);
            const totalFlow = opening !== null ? (openingVal + totalIntake + rr) : null;
            const sold = totalFlow !== null ? (totalFlow - agg.night_stock) : null;

            productData[p.id] = {
                opening,
                intake: agg.intake,
                intake_3pm: isMidday ? agg.intake_3pm : undefined,
                route_return: hasRR ? agg.route_return : undefined,
                night_stock: agg.night_stock,
                total_flow: totalFlow,
                sold_qty: sold
            };
        });

        const lockInfo = shiftLockMap[shift.id];
        shiftBreakdowns.push({
            shift_id: shift.id,
            shift_name: shift.name,
            login_time: shift.login_time,
            display_order: shift.display_order,
            is_last_shift: shift.is_last_shift,
            has_route_return: hasRR,
            is_finalized: lockInfo?.is_locked ?? false,
            finalized_at: lockInfo?.locked_at ?? null,
            finalized_by: lockInfo?.locker?.username ?? null,
            user_names: users.map(u => u.username),
            product_data: productData
        });

        // Propagate this shift's night_stock as the next shift's opening — BUT only
        // if this shift is finalized. If not finalized, set null so the next shift
        // correctly shows its opening as pending too.
        // Use chainUserIds / chainByProduct so filtering by one user doesn't break the chain.
        const isThisShiftFinalized = lockInfo?.is_locked ?? false;
        const thisShiftHasUsers = chainUserIds.length > 0;
        const newPrev = {};
        products.forEach(p => {
            if (!thisShiftHasUsers) {
                // No users assigned to this shift — carry the chain through unchanged
                newPrev[p.id] = prevNightStockByProduct[p.id];
            } else if (isThisShiftFinalized) {
                newPrev[p.id] = chainByProduct[p.id]
                    ? chainByProduct[p.id].night_stock
                    : (prevNightStockByProduct[p.id] ?? 0);
            } else {
                // Shift not yet finalized — next shift's opening is unknown
                newPrev[p.id] = null;
            }
        });
        prevNightStockByProduct = newPrev;
    }

    // Build the result — one object per product with per-shift detail
    const result = products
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
                day_opening: dayOpeningMap[product.id] ?? null,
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

    // Attach shift meta (for the status bar in the UI)
    const shiftMeta = shiftBreakdowns.map(sb => ({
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

    res.status(200).json({ shifts: shiftMeta, products: result });
});

// ---------------------------------------------------------------------------
// GET /api/inventory/daily/:date/shifts-summary — per-shift breakdown for admin
// ---------------------------------------------------------------------------
const getShiftsSummary = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const targetDate = parseDateParam(date);

    const shifts = await prisma.shift.findMany({ orderBy: { display_order: 'asc' } });
    const products = await prisma.product.findMany({
        where: { is_active: true },
        include: { category: true }
    });
    const ratesMap = await getRatesMapForDate(date);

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
        const isMiddayShift = shift.display_order === 2;
        // Only midday shift (display_order > 1 AND NOT last shift) receives route returns
        const hasRR = shift.display_order > 1 && !shift.is_last_shift;
        const userIds = users.map(u => u.id);
        let inventoryRows = [];
        if (userIds.length > 0) {
            inventoryRows = await prisma.dailyInventory.findMany({
                where: { date: targetDate, created_by: { in: userIds }, is_system_row: false }
            });
        }

        const shiftAggMap = {};
        inventoryRows.forEach(row => {
            const pid = row.product_id;
            if (!shiftAggMap[pid]) {
                shiftAggMap[pid] = { stock_received: 0, stock_3pm: 0, route_return: 0, night_stock: 0 };
            }
            shiftAggMap[pid].stock_received += parseFloat(row[stockField]) || 0;
            // Midday shift also records a separate 3 PM intake in stock_3pm
            if (isMiddayShift) {
                shiftAggMap[pid].stock_3pm += parseFloat(row.stock_3pm) || 0;
            }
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
            has_route_return: hasRR,
            is_locked: lockInfo?.is_locked ?? false,
            locked_at: lockInfo?.locked_at ?? null,
            locked_by_username: lockInfo?.locker?.username ?? null,
            users: users.map(u => u.username),
            items: products
                .filter(p => !!ratesMap[p.id])
                .map(p => {
                    const agg = shiftAggMap[p.id] || { stock_received: 0, stock_3pm: 0, route_return: 0, night_stock: 0 };
                    const opening = openingStockMap[p.id] ?? null;
                    const openingVal = parseFloat(opening) || 0;
                    const rr = hasRR ? agg.route_return : 0;
                    const stock3pm = isMiddayShift ? agg.stock_3pm : 0;
                    const totalFlow = openingVal + agg.stock_received + stock3pm + rr;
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
                        stock_3pm: isMiddayShift ? agg.stock_3pm : undefined,
                        route_return: hasRR ? agg.route_return : undefined,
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

// ---------------------------------------------------------------------------
// GET /api/inventory/range/aggregate
//   ?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD[&userId=N]
//   Single DB aggregation query across a date range — no per-day loop.
// ---------------------------------------------------------------------------
const getRangeAggregatedInventory = asyncHandler(async (req, res) => {
    const { startDate, endDate, userId } = req.query;
    if (!startDate || !endDate) throw new AppError('startDate and endDate are required', 400);

    const start = parseDateParam(startDate, 'startDate');
    const end   = parseDateParam(endDate, 'endDate');
    if (start > end) throw new AppError('startDate must be before or equal to endDate', 400);

    const filterUserId = userId ? parseInt(userId, 10) : null;

    // Non-admin users may not view another user's data via the userId query param
    if (filterUserId && req.user.role !== 'admin' && !req.user.is_super_admin && filterUserId !== req.user.id) {
        throw new AppError('Unauthorized: cannot view another user\'s inventory', 403);
    }

    const products = await prisma.product.findMany({
        where: { is_active: true },
        include: { category: true },
        orderBy: [{ category: { display_order: 'asc' } }, { display_order: 'asc' }]
    });

    // Use rates as of the endDate (most recent applicable pricing)
    const ratesMap = await getRatesMapForDate(endDate);

    // Build the user-filter clause
    let userWhere = {};
    if (filterUserId) {
        // Confirm the user exists; if filtering by name from the UI we already have the id
        userWhere = { created_by: filterUserId };
    }

    // One aggregated query across the full date range
    const aggregated = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: {
            date: { gte: start, lte: end },
            is_system_row: false,
            ...userWhere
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

    const result = products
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

    res.status(200).json({ products: result });
});

module.exports = {
    getDailyInventory,
    upsertInventory,
    getAggregatedInventory,
    getShiftsSummary,
    getRangeAggregatedInventory,
    propagateOpeningStockFromLastShift
};
