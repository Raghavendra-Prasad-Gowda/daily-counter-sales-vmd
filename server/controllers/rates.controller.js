const { PrismaClient } = require('@prisma/client');
const logger = require('../config/logger');
const { schemas, validate } = require('../utils/validate');

const prisma = new PrismaClient();

const getRates = async (req, res) => {
    try {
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

            if (req.userRole === 'admin' || req.isSuperAdmin) {
                return { ...rate, profit };
            }

            // For non-admins, exclude purchase price
            const { purchase_price, ...safeRate } = rate;
            return safeRate;
        });

        res.status(200).json(ratesWithProfit);
    } catch (error) {
        logger.error('Error in getRates:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

const createRate = async (req, res) => {
    try {
        const data = validate(schemas.createRate, req, res);
        if (!data) return;

        const { product_id, purchase_price, selling_price, effective_date } = data;
        const isSuperAdmin = req.isSuperAdmin;

        // Validate effective date — only super admin can backdate
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const effectiveDate = new Date(effective_date);
        effectiveDate.setHours(0, 0, 0, 0);

        if (effectiveDate < today && !isSuperAdmin) {
            return res.status(403).json({
                message: "Only super administrators can set effective dates in the past"
            });
        }

        // Deactivate existing current rate for this product
        await prisma.rateSheet.updateMany({
            where: { product_id: parseInt(product_id), is_current: true },
            data: { is_current: false }
        });

        const rate = await prisma.rateSheet.create({
            data: {
                product_id: parseInt(product_id),
                purchase_price,
                selling_price,
                effective_date: effectiveDate,
                is_current: true
            }
        });

        res.status(201).json(rate);
    } catch (error) {
        logger.error('Error in createRate:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

const updateRate = async (req, res) => {
    try {
        const data = validate(schemas.updateRate, req, res);
        if (!data) return;

        const { id } = req.params;
        const { purchase_price, selling_price, effective_date, is_current } = data;
        const isSuperAdmin = req.isSuperAdmin;

        const existingRate = await prisma.rateSheet.findUnique({
            where: { id: parseInt(id) }
        });

        if (!existingRate) {
            return res.status(404).json({ message: 'Rate not found' });
        }

        const newEffectiveDate = effective_date ? new Date(effective_date) : existingRate.effective_date;
        const isEffectiveDateChanging = newEffectiveDate.getTime() !== existingRate.effective_date.getTime();

        if (isEffectiveDateChanging) {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const effectiveDate = new Date(newEffectiveDate);
            effectiveDate.setHours(0, 0, 0, 0);

            if (effectiveDate < today && !isSuperAdmin) {
                return res.status(403).json({
                    message: "Only super administrators can set effective dates in the past"
                });
            }

            await prisma.rateSheet.updateMany({
                where: { product_id: existingRate.product_id, is_current: true },
                data: { is_current: false }
            });

            const newRate = await prisma.rateSheet.create({
                data: {
                    product_id: existingRate.product_id,
                    purchase_price,
                    selling_price,
                    effective_date: effectiveDate,
                    is_current: true
                }
            });

            return res.status(200).json(newRate);
        }

        const rate = await prisma.rateSheet.update({
            where: { id: parseInt(id) },
            data: { purchase_price, selling_price, is_current }
        });

        res.status(200).json(rate);
    } catch (error) {
        if (error.code === 'P2025') {
            res.status(404).json({ message: 'Rate not found' });
        } else {
            logger.error('Error in updateRate:', error);
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

const deleteRate = async (req, res) => {
    try {
        const { id } = req.params;
        await prisma.rateSheet.update({
            where: { id: parseInt(id) },
            data: { is_current: false }
        });
        res.status(200).json({ message: 'Rate removed from current sheet' });
    } catch (error) {
        if (error.code === 'P2025') {
            res.status(404).json({ message: 'Rate not found' });
        } else {
            logger.error('Error in deleteRate:', error);
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

module.exports = { getRates, createRate, updateRate, deleteRate };
