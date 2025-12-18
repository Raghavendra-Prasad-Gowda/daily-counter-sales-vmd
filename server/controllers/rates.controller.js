const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const getRates = async (req, res) => {
    try {
        const { date } = req.query;

        if (date) {
            // Fetch rates effective on the specified date
            // Set target date to end of day to include rates created today
            const targetDate = new Date(date);
            targetDate.setHours(23, 59, 59, 999);

            const allRates = await prisma.rateSheet.findMany({
                where: {
                    effective_date: {
                        lte: targetDate
                    }
                },
                include: {
                    product: {
                        include: {
                            category: true
                        }
                    }
                },
                orderBy: [
                    { effective_date: 'desc' },
                    { is_current: 'desc' }, // Prioritize current rates
                    { id: 'desc' }
                ]
            });

            // Group rates by product_id and take the most recent one for each product
            const ratesMap = {};

            // Sort in memory to handle date normalization efficiently
            allRates.sort((a, b) => {
                // Normalize dates to midnight to compare only the calendar date
                const dateA = new Date(a.effective_date);
                dateA.setHours(0, 0, 0, 0);
                const dateB = new Date(b.effective_date);
                dateB.setHours(0, 0, 0, 0);

                if (dateA.getTime() !== dateB.getTime()) {
                    return dateB.getTime() - dateA.getTime(); // Descending date
                }
                if (a.is_current !== b.is_current) {
                    return b.is_current ? 1 : -1; // Current rate first
                }
                return b.id - a.id; // Descending ID (created later wins on same day)
            });

            allRates.forEach(rate => {
                if (!ratesMap[rate.product_id]) {
                    ratesMap[rate.product_id] = rate;
                }
            });

            return res.status(200).json(Object.values(ratesMap));
        }

        // Default: return current rates
        const rates = await prisma.rateSheet.findMany({
            where: { is_current: true },
            include: {
                product: {
                    include: {
                        category: true
                    }
                }
            },
            orderBy: { product: { name: 'asc' } }
        });

        // Calculate profit on the fly
        const ratesWithProfit = rates.map(rate => {
            const profit = parseFloat(rate.selling_price) - parseFloat(rate.purchase_price);

            // For admins, return all fields
            if (req.userRole === 'admin' || req.isSuperAdmin) {
                return {
                    ...rate,
                    profit
                };
            }

            // For non-admins, exclude sensitive info
            const { purchase_price, ...safeRate } = rate;
            return safeRate;
        });

        res.status(200).json(ratesWithProfit);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const createRate = async (req, res) => {
    try {
        const { product_id, purchase_price, selling_price, effective_date } = req.body;
        const isSuperAdmin = req.isSuperAdmin;

        // Validate effective date - only super admin can backdate
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const effectiveDate = new Date(effective_date);
        effectiveDate.setHours(0, 0, 0, 0);

        if (effectiveDate < today && !isSuperAdmin) {
            return res.status(403).json({
                message: "Only super administrators can set effective dates in the past"
            });
        }

        // Deactivate current rate for this product
        await prisma.rateSheet.updateMany({
            where: { product_id: parseInt(product_id), is_current: true },
            data: { is_current: false }
        });

        const rate = await prisma.rateSheet.create({
            data: {
                product_id: parseInt(product_id),
                purchase_price,
                selling_price,
                effective_date: effectiveDate, // Use normalized date
                is_current: true
            }
        });

        res.status(201).json(rate);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const updateRate = async (req, res) => {
    try {
        const { id } = req.params;
        const { purchase_price, selling_price, effective_date, is_current } = req.body;
        const isSuperAdmin = req.isSuperAdmin;

        // Get the existing rate to check if effective_date is changing
        const existingRate = await prisma.rateSheet.findUnique({
            where: { id: parseInt(id) }
        });

        if (!existingRate) {
            return res.status(404).json({ message: 'Rate not found' });
        }

        // If effective_date is changing, create a new rate instead of updating
        const newEffectiveDate = effective_date ? new Date(effective_date) : existingRate.effective_date;
        const isEffectiveDateChanging = newEffectiveDate.getTime() !== existingRate.effective_date.getTime();

        if (isEffectiveDateChanging) {
            // Validate effective date - only super admin can backdate
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const effectiveDate = new Date(newEffectiveDate);
            effectiveDate.setHours(0, 0, 0, 0);

            if (effectiveDate < today && !isSuperAdmin) {
                return res.status(403).json({
                    message: "Only super administrators can set effective dates in the past"
                });
            }

            // Deactivate current rate for this product
            await prisma.rateSheet.updateMany({
                where: { product_id: existingRate.product_id, is_current: true },
                data: { is_current: false }
            });

            // Create new rate with new effective date
            const newRate = await prisma.rateSheet.create({
                data: {
                    product_id: existingRate.product_id,
                    purchase_price,
                    selling_price,
                    effective_date: effectiveDate, // Use normalized date
                    is_current: true
                }
            });

            return res.status(200).json(newRate);
        }

        // If only price is changing (same effective_date), update the existing rate
        const rate = await prisma.rateSheet.update({
            where: { id: parseInt(id) },
            data: {
                purchase_price,
                selling_price,
                is_current
            }
        });

        res.status(200).json(rate);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const deleteRate = async (req, res) => {
    try {
        const { id } = req.params;
        const rate = await prisma.rateSheet.update({
            where: { id: parseInt(id) },
            data: { is_current: false }
        });
        res.status(200).json({ message: 'Rate removed from current sheet' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getRates,
    createRate,
    updateRate,
    deleteRate
};
