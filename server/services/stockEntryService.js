/** A salesperson's own stock sheet: reading it, and saving or finalizing it. */
const prisma = require('../lib/prisma');
const AppError = require('../utils/AppError');
const { getRatesMapForDate } = require('../utils/ratesHelper');
const { DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { getIndiaDate } = require('../utils/indiaDate');
const { savedStock, flagStockSave } = require('../utils/riskAlerts');
const { autoLockDate } = require('./autoLockService');
const { shiftStockField, shiftHasRouteReturn, isMiddayShift } = require('./shiftStock');
const { computeOpeningStockMap, propagateOpeningStockFromLastShift } = require('./openingStockService');

const shiftOf = async (userId) => {
    const userRecord = await prisma.user.findUnique({ where: { id: userId }, include: { shift: true } });
    return userRecord?.shift ?? null;
};

/** One product's line. Fields a shift does not record are `undefined`, so they are left out of the response. */
const sheetRow = ({ product, existing, rate, openingStock, shift, date, userId }) => {
    const stockField = shift ? shiftStockField(shift.display_order) : 'stock_5am';
    const hasRouteReturn = shiftHasRouteReturn(shift);
    const midday = isMiddayShift(shift);
    const saved = (field) => (existing ? (parseFloat(existing[field]) || 0) : '');

    const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
    const stockReceived = saved(stockField);
    const routeReturn = hasRouteReturn ? saved('route_return') : undefined;
    const stock3pmReceived = midday ? saved('stock_3pm') : undefined;
    const nightStock = saved('night_stock');

    const totalFlow = [openingStock, stockReceived, routeReturn, stock3pmReceived]
        .reduce((sum, value) => sum + (parseFloat(value) || 0), 0);
    const soldQty = totalFlow - (parseFloat(nightStock) || 0);

    return {
        product_id: product.id,
        product: {
            id: product.id,
            name: product.name,
            type: product.type,
            unit: product.unit,
            category: product.category
        },
        date,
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
        is_last_shift: shift?.is_last_shift ?? false
    };
};

/** Every priced product for the user's shift on a date, with whatever they have saved. */
const loadStockSheet = async ({ userId, date, targetDate }) => {
    const shift = await shiftOf(userId);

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

    return products
        .filter(p => !!ratesMap[p.id])
        .map(product => sheetRow({
            product,
            existing: inventoryMap[product.id],
            rate: ratesMap[product.id],
            openingStock: openingStockMap[product.id] ?? null,
            shift,
            date: targetDate,
            userId
        }));
};

const previousShiftLocked = async (date, shift) => {
    const prevShift = await prisma.shift.findFirst({ where: { display_order: shift.display_order - 1 } });
    if (!prevShift) return true;
    const lock = await prisma.shiftLock.findUnique({
        where: { date_shift_id: { date, shift_id: prevShift.id } }
    });
    return Boolean(lock?.is_locked);
};

/** What stops a salesperson (never an admin) from writing this sheet. */
const assertSalespersonMayWrite = async ({ date, inventoryDate, shift }) => {
    // Salespersons can never record stock for a future date
    if (date > getIndiaDate()) {
        throw new AppError('You cannot enter inventory for a future date.', 400);
    }
    await autoLockDate(date); // a past day is closed even if nothing has looked at it yet
    // The whole-day lock applies to every salesperson, whether or not their own shift is open
    const dayLock = await prisma.inventoryLock.findUnique({ where: { date: inventoryDate } });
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
};

// Refuse unknown products up front: otherwise the foreign key fails inside the transaction and the
// caller sees the misleading "Cannot delete: this record has associated data".
const assertKnownProducts = async (items) => {
    const requestedIds = [...new Set(items.map(item => parseInt(item.product_id, 10)))];
    const knownProducts = await prisma.product.findMany({ where: { id: { in: requestedIds } }, select: { id: true } });
    const knownIds = new Set(knownProducts.map(p => p.id));
    const unknownIds = requestedIds.filter(id => !knownIds.has(id));
    if (unknownIds.length > 0) throw new AppError(`Unknown product: ${unknownIds.join(', ')}`, 400);
};

/** The stored figures for one submitted line, worked out from its opening stock. */
const storedFigures = (item, openingStock, shift) => {
    const midday = isMiddayShift(shift);
    const stockReceived = parseFloat(item.stock_received) || 0;
    // Only the midday shift records route returns and 3 PM stock
    const routeReturn = shiftHasRouteReturn(shift) ? (parseFloat(item.route_return) || 0) : 0;
    const stock3pmReceived = midday ? (parseFloat(item.stock_3pm_received) || 0) : 0;
    const nightStock = parseFloat(item.night_stock) || 0;

    const totalFlow = openingStock + stockReceived + routeReturn + stock3pmReceived;

    const stockFields = { stock_5am: 0, stock_12pm: 0, stock_3pm: 0 };
    stockFields[shift ? shiftStockField(shift.display_order) : 'stock_5am'] = stockReceived;
    if (midday) stockFields.stock_3pm = stock3pmReceived;

    return { ...stockFields, route_return: routeReturn, night_stock: nightStock, total_stock: totalFlow, remaining: totalFlow - nightStock };
};

const upsertRow = (tx, { item, openingStockMap, shift, inventoryDate, userId }) => {
    const productId = parseInt(item.product_id, 10);
    const figures = storedFigures(item, openingStockMap[productId] ?? 0, shift);
    return tx.dailyInventory.upsert({
        where: {
            product_id_date_created_by_is_system_row: {
                product_id: productId,
                date: inventoryDate,
                created_by: userId,
                is_system_row: false
            }
        },
        update: { ...figures, shift_id: shift?.id ?? null, updated_at: new Date() },
        create: {
            product_id: productId,
            date: inventoryDate,
            ...figures,
            created_by: userId,
            is_system_row: false,
            shift_id: shift?.id ?? null
        }
    });
};

/** Finalizing locks the shift's stock and its customer credit. */
const lockShift = (tx, { date, shiftId, userId }) => {
    const locked = { is_locked: true, credit_locked: true, locked_by: userId, locked_at: new Date() };
    return tx.shiftLock.upsert({
        where: { date_shift_id: { date, shift_id: shiftId } },
        update: { ...locked, updated_at: new Date() },
        create: { date, shift_id: shiftId, ...locked }
    });
};

/**
 * Saves the user's lines for a date. With `finalize`, a salesperson's shift is locked in the same
 * transaction, and the last shift's closing stock becomes the next day's opening.
 */
const saveStockSheet = async ({ user, ip, date, items, finalize }) => {
    const userId = user.id;
    const isSalesperson = user.role !== 'admin';
    const inventoryDate = new Date(date);
    const shift = await shiftOf(userId);

    if (isSalesperson) await assertSalespersonMayWrite({ date, inventoryDate, shift });
    const finalizingShift = isSalesperson && Boolean(shift) && finalize;

    // The previous shift must be finalized first
    if (finalizingShift && shift.display_order > 1 && !(await previousShiftLocked(inventoryDate, shift))) {
        throw new AppError('Previous shift must be finalized before you can finalize your shift.', 400);
    }

    await assertKnownProducts(items);

    const openingStockMap = await computeOpeningStockMap(inventoryDate, shift);
    const before = await savedStock(inventoryDate, userId);

    const results = await prisma.$transaction(async (tx) => {
        const savedRows = await Promise.all(items.map(item => upsertRow(tx, { item, openingStockMap, shift, inventoryDate, userId })));
        if (finalizingShift) await lockShift(tx, { date: inventoryDate, shiftId: shift.id, userId });
        return savedRows;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    void flagStockSave({ before, after: results, date, finalize, userId, role: user.role, shift: shift?.name });

    // Propagate next-day opening stock AFTER the transaction commits.
    // This is intentionally outside the transaction: propagateOpeningStockFromLastShift
    // runs multiple sequential queries which can exceed Prisma's default 5s tx timeout.
    // The function uses only upserts (idempotent), so it is safe to re-run if needed.
    const isLastShift = shift?.is_last_shift ?? false;
    if (isSalesperson && isLastShift && finalize) {
        await propagateOpeningStockFromLastShift(inventoryDate);
    }

    // Audit log — written only on actual finalization (not on regular saves)
    if (finalizingShift) {
        await createAuditLog({
            userId,
            action: AUDIT_ACTIONS.SHIFT_FINALIZED,
            tableName: 'shift_locks',
            recordId: shift.id,
            newValues: {
                date,
                shift_name: shift.name,
                is_last_shift: isLastShift,
                products_saved: results.length
            },
            ipAddress: ip
        });
    }

    return { saved: results.length, finalized: finalize };
};

module.exports = { loadStockSheet, saveStockSheet };
