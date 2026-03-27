const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId } = require('../utils/validate');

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

        return res.status(200).json(Object.values(ratesMap));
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
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const effectiveDate = new Date(effective_date);
    effectiveDate.setHours(0, 0, 0, 0);

    if (effectiveDate < today && !req.user.is_super_admin) {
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
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const normalized = new Date(newEffectiveDate);
        normalized.setHours(0, 0, 0, 0);

        if (normalized < today && !req.user.is_super_admin) {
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
                    purchase_price,
                    selling_price,
                    effective_date: normalized,
                    is_current: true
                }
            });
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

    res.status(200).json(rate);
});

const deactivateRate = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Rate ID');

    await prisma.rateSheet.update({
        where: { id },
        data: { is_current: false }
    }).catch(error => {
        if (error.code === 'P2025') throw new AppError('Rate not found', 404);
        throw error;
    });

    res.status(200).json({ message: 'Rate removed from current sheet' });
});

module.exports = { getRates, createRate, updateRate, deactivateRate };
