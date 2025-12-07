const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const getDailyReport = async (req, res) => {
    try {
        const { date } = req.params;
        const targetDate = new Date(date);

        const inventory = await prisma.dailyInventory.findMany({
            where: { date: targetDate },
            include: { product: true }
        });

        const rates = await prisma.rateSheet.findMany({
            where: { is_current: true }
        });

        let totalDailyAmount = 0;
        let totalDailyProfit = 0;

        const reportData = inventory.map(item => {
            const rate = rates.find(r => r.product_id === item.product_id);
            const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
            const purchasePrice = rate ? parseFloat(rate.purchase_price) : 0;

            const totalStock = parseFloat(item.stock_5am) + parseFloat(item.stock_12pm) + parseFloat(item.stock_3pm) - parseFloat(item.route_return);
            const remaining = totalStock - parseFloat(item.night_stock);

            const totalSales = remaining * sellingPrice;
            const totalProfit = remaining * (sellingPrice - purchasePrice);

            totalDailyAmount += totalSales;
            totalDailyProfit += totalProfit;

            return {
                productName: item.product.name,
                category: item.product.category,
                stock_5am: item.stock_5am,
                stock_12pm: item.stock_12pm,
                stock_3pm: item.stock_3pm,
                route_return: item.route_return,
                total_stock: totalStock,
                night_stock: item.night_stock,
                remaining: remaining,
                selling_price: sellingPrice,
                purchase_price: purchasePrice,
                total_sales: totalSales,
                total_profit: totalProfit
            };
        });

        // Find top selling product
        let topProduct = null;
        if (reportData.length > 0) {
            topProduct = reportData.reduce((prev, current) =>
                (prev.total_sales > current.total_sales) ? prev : current
            );
        }

        res.status(200).json({
            date: date,
            totalAmount: totalDailyAmount,
            totalProfit: totalDailyProfit,
            topProduct: topProduct ? { name: topProduct.productName, amount: topProduct.total_sales } : null,
            items: reportData
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getDailyReport
};
