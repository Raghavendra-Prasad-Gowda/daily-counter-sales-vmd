const prisma = require('../lib/prisma');
const { getIndiaDate } = require('../utils/indiaDate');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { getRatesMapForDate, isScheduled, startOfTomorrow, toRateSheet } = require('../utils/ratesHelper');
const { schemas, validate, parseId, parseDateParam } = require('../utils/validate');
const { DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');

// "Past" is judged against today's date in India, not the server's clock (UTC on Render):
// between 00:00 and 05:30 IST the UTC date is still yesterday, which let an admin backdate.
// Rate dates are calendar days stored at UTC midnight, so their ISO date is the day itself.
const isBeforeIndiaToday = (date) => new Date(date).toISOString().slice(0, 10) < getIndiaDate();

// A new price replaces only its own kind: today's (or a past one) leaves scheduled prices waiting, and a
// scheduled one leaves today's price in force until its day.
const replacedBy = (effectiveDate) => (isScheduled(effectiveDate) ? { gte: startOfTomorrow() } : { lt: startOfTomorrow() });

const getRates = asyncHandler(async (req, res) => {
    const { date } = req.query;

    if (date !== undefined && date !== '') {
        // The rate sheet as it stood on that date: one row per product, with the product and its category
        parseDateParam(date);
        const ratesMap = await getRatesMapForDate(date, { include: { product: { include: { category: true } } } });

        // Purchase price is admin-only — strip it for everyone else (same rule as the default branch)
        const datedRates = Object.values(ratesMap).map(rate => {
            if (req.user.role === 'admin') return rate;
            const { purchase_price, ...safeRate } = rate;
            return safeRate;
        });

        return res.status(200).json(datedRates);
    }

    // Default: today's rate for each product, plus any scheduled for later
    const rows = await prisma.rateSheet.findMany({
        where: { is_current: true },
        include: {
            product: { include: { category: true } }
        },
        orderBy: { product: { name: 'asc' } }
    });

    const ratesWithProfit = toRateSheet(rows).map(rate => {
        const profit = parseFloat(rate.selling_price) - parseFloat(rate.purchase_price);

        if (req.user.role === 'admin') {
            return { ...rate, profit };
        }

        // For non-admins, exclude purchase price and profit margin
        const { purchase_price, ...safeRate } = rate;
        return safeRate;
    });

    res.status(200).json(ratesWithProfit);
});

const createRate = asyncHandler(async (req, res) => {
    const data = validate(schemas.createRate, req, res);
    if (!data) return;

    const { product_id, purchase_price, selling_price, effective_date } = data;
    const productId = parseInt(product_id, 10);

    // Verify product exists before proceeding
    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw new AppError('Product not found', 404);

    // Validate effective date — only super admin can backdate
    const effectiveDate = new Date(effective_date);
    if (isBeforeIndiaToday(effectiveDate) && !req.user.is_super_admin) {
        throw new AppError('Only super administrators can set effective dates in the past', 403);
    }

    // Both writes are atomic: if the create fails the old rate stays current.
    // The price being replaced, for the audit trail
    let previous;
    const rate = await prisma.$transaction(async (tx) => {
        previous = await tx.rateSheet.findFirst({
            where: { product_id: productId, is_current: true, effective_date: { lt: startOfTomorrow() } },
            orderBy: [{ effective_date: 'desc' }, { id: 'desc' }]
        });
        await tx.rateSheet.updateMany({
            where: { product_id: productId, is_current: true, effective_date: replacedBy(effectiveDate) },
            data: { is_current: false }
        });

        return tx.rateSheet.create({
            data: {
                product_id: productId,
                purchase_price,
                selling_price,
                effective_date: effectiveDate,
                is_current: true
            }
        });
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.RATE_CREATED,
        tableName: 'rate_sheet',
        recordId: rate.id,
        ...(previous && {
            oldValues: {
                selling_price: previous.selling_price.toString(),
                purchase_price: previous.purchase_price.toString()
            }
        }),
        newValues: {
            product_id: rate.product_id,
            selling_price: rate.selling_price.toString(),
            purchase_price: rate.purchase_price.toString(),
            effective_date: rate.effective_date
        },
        ipAddress: req.ip
    });

    res.status(201).json(rate);
});

const updateRate = asyncHandler(async (req, res) => {
    const data = validate(schemas.updateRate, req, res);
    if (!data) return;

    const id = parseId(req.params.id, 'Rate ID');
    const { purchase_price, selling_price, effective_date, is_current } = data;

    const existingRate = await prisma.rateSheet.findUnique({
        where: { id }
    });

    if (!existingRate) throw new AppError('Rate not found', 404);

    const newEffectiveDate = effective_date ? new Date(effective_date) : existingRate.effective_date;
    const isEffectiveDateChanging = newEffectiveDate.getTime() !== existingRate.effective_date.getTime();

    if (isEffectiveDateChanging) {
        if (isBeforeIndiaToday(newEffectiveDate) && !req.user.is_super_admin) {
            throw new AppError('Only super administrators can set effective dates in the past', 403);
        }

        // Changing the effective date creates a new rate entry (immutable history).
        // Both writes are atomic: if the create fails the old rate stays current.
        const newRate = await prisma.$transaction(async (tx) => {
            await tx.rateSheet.updateMany({
                where: {
                    product_id: existingRate.product_id,
                    is_current: true,
                    OR: [{ effective_date: replacedBy(newEffectiveDate) }, { id: existingRate.id }]
                },
                data: { is_current: false }
            });

            return tx.rateSheet.create({
                data: {
                    product_id: existingRate.product_id,
                    // Prices are optional in the request — inherit them when only the date changes
                    purchase_price: purchase_price ?? existingRate.purchase_price,
                    selling_price: selling_price ?? existingRate.selling_price,
                    effective_date: newEffectiveDate,
                    is_current: true
                }
            });
        }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.RATE_UPDATED,
            tableName: 'rate_sheet',
            recordId: newRate.id,
            oldValues: {
                selling_price: existingRate.selling_price.toString(),
                purchase_price: existingRate.purchase_price.toString(),
                effective_date: existingRate.effective_date
            },
            newValues: {
                product_id: existingRate.product_id,
                selling_price: newRate.selling_price.toString(),
                purchase_price: newRate.purchase_price.toString(),
                effective_date: newRate.effective_date
            },
            ipAddress: req.ip
        });

        return res.status(200).json(newRate);
    }

    const rate = await prisma.rateSheet.update({
        where: { id },
        data: { purchase_price, selling_price, is_current }
    }).catch(error => {
        if (error.code === 'P2025') throw new AppError('Rate not found', 404);
        throw error;
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.RATE_UPDATED,
        tableName: 'rate_sheet',
        recordId: rate.id,
        oldValues: {
            selling_price: existingRate.selling_price.toString(),
            purchase_price: existingRate.purchase_price.toString(),
            is_current: existingRate.is_current
        },
        newValues: {
            product_id: existingRate.product_id,
            selling_price: rate.selling_price.toString(),
            purchase_price: rate.purchase_price.toString(),
            is_current: rate.is_current
        },
        ipAddress: req.ip
    });

    res.status(200).json(rate);
});

const deactivateRate = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Rate ID');

    const deactivated = await prisma.$transaction(async (tx) => {
        const rate = await tx.rateSheet.update({
            where: { id },
            data: { is_current: false }
        }).catch(error => {
            if (error.code === 'P2025') throw new AppError('Rate not found', 404);
            throw error;
        });

        // Removing today's price must not bring back the one it took over from when its scheduled day came
        if (!isScheduled(rate.effective_date)) {
            await tx.rateSheet.updateMany({
                where: { product_id: rate.product_id, is_current: true, effective_date: { lte: rate.effective_date } },
                data: { is_current: false }
            });
        }
        return rate;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.RATE_DEACTIVATED,
        tableName: 'rate_sheet',
        recordId: id,
        oldValues: { is_current: true },
        newValues: { is_current: false, product_id: deactivated.product_id },
        ipAddress: req.ip
    });

    res.status(200).json({ message: 'Rate removed from current sheet' });
});

module.exports = { getRates, createRate, updateRate, deactivateRate };
