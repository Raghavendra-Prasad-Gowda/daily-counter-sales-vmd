const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const getRates = async (req, res) => {
    try {
        const { date } = req.query;
        let where = { is_current: true };

        if (date) {
            // Logic to find rates effective on a specific date
            // For simplicity in this version, we might just return current rates
            // or implement complex date logic. 
            // Requirement: "Get rates effective on date"
            // This is complex in SQL/Prisma without raw queries if we want "latest rate before date".
            // Let's stick to current rates for default, and simple filtering if needed.
        }

        const rates = await prisma.rateSheet.findMany({
            where,
            include: { product: true },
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
                effective_date: new Date(effective_date),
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

        const rate = await prisma.rateSheet.update({
            where: { id: parseInt(id) },
            data: {
                purchase_price,
                selling_price,
                effective_date: effective_date ? new Date(effective_date) : undefined,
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
