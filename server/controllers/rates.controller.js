const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId } = require('../utils/validate');
const { DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');

// "Past" is judged against today's date in India, not the server's clock (UTC on Render):
// between 00:00 and 05:30 IST the UTC date is still yesterday, which let an admin backdate.
// Rate dates are calendar days stored at UTC midnight, so their ISO date is the day itself.
const indiaToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const isBeforeIndiaToday = (date) => new Date(date).toISOString().slice(0, 10) < indiaToday();

const getRates = asyncHandler(async (req, res) => {
    const { date } = req.query;

    if (date) {
        // Fetch rates effective on the specified date
        const targetDate = new Date(date);
        targetDate.setHours(23, 59, 59, 999);

        const allRates = await prisma.rateSheet.findMany({
            where: { effective_date: { lte: targetDate } },
            include: {
                product: { include: { category: true } }
            },
            orderBy: [
                { effective_date: 'desc' },
                { is_current: 'desc' },
                { id: 'desc' }
            ]
        });

        // Sort in memory to normalize effective_date to calendar day
        allRates.sort((a, b) => {
            const dateA = new Date(a.effective_date);
            dateA.setHours(0, 0, 0, 0);
            const dateB = new Date(b.effective_date);
            dateB.setHours(0, 0, 0, 0);

            if (dateA.getTime() !== dateB.getTime()) return dateB.getTime() - dateA.getTime();
            if (a.is_current !== b.is_current) return b.is_current ? 1 : -1;
            return b.id - a.id;
        });

        // Deduplicate: keep the most recent rate per product
        const ratesMap = {};
        allRates.forEach(rate => {
            if (!ratesMap[rate.product_id]) ratesMap[rate.product_id] = rate;
        });

        // Purchase price is admin-only — strip it for everyone else (same rule as the default branch)
        const datedRates = Object.values(ratesMap).map(rate => {
            if (req.user.role === 'admin') return rate;
            const { purchase_price, ...safeRate } = rate;
            return safeRate;
        });

        return res.status(200).json(datedRates);
    }

    // Default: return current rates
    const rates = await prisma.rateSheet.findMany({
        where: { is_current: true },
        include: {
            product: { include: { category: true } }
        },
        orderBy: { product: { name: 'asc' } }
    });

    const ratesWithProfit = rates.map(rate => {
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
    const rate = await prisma.$transaction(async (tx) => {
        await tx.rateSheet.updateMany({
            where: { product_id: productId, is_current: true },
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
        newValues: {
            product_id: rate.product_id,
            selling_price: rate.selling_price.toString(),
            purchase_price: rate.purchase_price.toString(),
            effective_date: rate.effective_date
        },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.RATE_CREATED, {
        productId: productId,
        productName: product.name,
        sellingPrice: rate.selling_price.toString(),
        purchasePrice: rate.purchase_price.toString(),
        effectiveDate: rate.effective_date instanceof Date ? rate.effective_date.toISOString().split('T')[0] : rate.effective_date,
        actorId: req.user.id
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
                where: { product_id: existingRate.product_id, is_current: true },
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

        void notifySlack(SLACK_EVENTS.RATE_UPDATED, {
            productId: existingRate.product_id,
            sellingPrice: newRate.selling_price.toString(),
            purchasePrice: newRate.purchase_price.toString(),
            effectiveDate: newRate.effective_date instanceof Date ? newRate.effective_date.toISOString().split('T')[0] : newRate.effective_date,
            actorId: req.user.id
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

    void notifySlack(SLACK_EVENTS.RATE_UPDATED, {
        productId: existingRate.product_id,
        sellingPrice: rate.selling_price.toString(),
        purchasePrice: rate.purchase_price.toString(),
        actorId: req.user.id
    });

    res.status(200).json(rate);
});

const deactivateRate = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Rate ID');

    const deactivated = await prisma.rateSheet.update({
        where: { id },
        data: { is_current: false }
    }).catch(error => {
        if (error.code === 'P2025') throw new AppError('Rate not found', 404);
        throw error;
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.RATE_DEACTIVATED,
        tableName: 'rate_sheet',
        recordId: id,
        oldValues: { is_current: true },
        newValues: { is_current: false, product_id: deactivated.product_id },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.RATE_DEACTIVATED, {
        productId: deactivated.product_id,
        actorId: req.user.id
    });

    res.status(200).json({ message: 'Rate removed from current sheet' });
});

module.exports = { getRates, createRate, updateRate, deactivateRate };
