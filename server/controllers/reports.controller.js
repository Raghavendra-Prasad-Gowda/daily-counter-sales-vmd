const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { calculateInventoryStats } = require('../utils/calculations');

const getDailyReport = async (req, res) => {
    try {
        const { date } = req.params;
        const targetDate = new Date(date);

        // Build where clause based on user role
        // If not admin, only show their own entries
        const whereClause = {
            date: targetDate
        };

        if (req.userRole !== 'admin') {
            whereClause.created_by = req.userId;
        }

        const inventory = await prisma.dailyInventory.findMany({
            where: whereClause,
            include: {
                product: {
                    include: {
                        category: true
                    }
                }
            }
        });

        // Fetch rates effective on the target date (end of day)
        const rateTargetDate = new Date(date);
        rateTargetDate.setHours(23, 59, 59, 999);

        const allRates = await prisma.rateSheet.findMany({
            where: {
                effective_date: {
                    lte: rateTargetDate
                }
            },
            orderBy: [
                { effective_date: 'desc' },
                { is_current: 'desc' },
                { id: 'desc' }
            ]
        });

        // Group rates by product_id and take the most recent one for each product
        const ratesMap = {};
        allRates.forEach(rate => {
            if (!ratesMap[rate.product_id]) {
                ratesMap[rate.product_id] = rate;
            }
        });

        // Aggregate inventory by product (sum up entries from multiple salespersons)
        const aggregatedInventory = {};
        inventory.forEach(item => {
            const productId = item.product_id;
            if (!aggregatedInventory[productId]) {
                aggregatedInventory[productId] = {
                    product: item.product,
                    stock_5am: 0,
                    stock_12pm: 0,
                    stock_3pm: 0,
                    route_return: 0,
                    night_stock: 0
                };
            }
            aggregatedInventory[productId].stock_5am += parseFloat(item.stock_5am || 0);
            aggregatedInventory[productId].stock_12pm += parseFloat(item.stock_12pm || 0);
            aggregatedInventory[productId].stock_3pm += parseFloat(item.stock_3pm || 0);
            aggregatedInventory[productId].route_return += parseFloat(item.route_return || 0);
            aggregatedInventory[productId].night_stock += parseFloat(item.night_stock || 0);
        });

        let totalDailyAmount = 0;
        let totalDailyProfit = 0;

        const reportData = Object.values(aggregatedInventory).map(item => {
            const rate = ratesMap[item.product.id];
            const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
            const purchasePrice = rate ? parseFloat(rate.purchase_price) : 0;

            const stats = calculateInventoryStats(item, sellingPrice, purchasePrice);

            totalDailyAmount += stats.totalSales;
            totalDailyProfit += stats.totalProfit;

            const itemData = {
                productName: item.product.name,
                category: item.product.category?.name || 'Uncategorized',
                stock_5am: item.stock_5am,
                stock_12pm: item.stock_12pm,
                stock_3pm: item.stock_3pm,
                route_return: item.route_return,
                total_stock: stats.totalStock,
                night_stock: item.night_stock,
                remaining: stats.remaining,
                selling_price: sellingPrice,
                // purchase_price: purchasePrice, // Only for admin
                total_sales: stats.totalSales,
                // total_profit: stats.totalProfit // Only for admin
            };

            if (req.userRole === 'admin' || req.isSuperAdmin) {
                itemData.purchase_price = purchasePrice;
                itemData.total_profit = stats.totalProfit;
            }

            return itemData;
        });

        // Find top selling product
        let topProduct = null;
        if (reportData.length > 0) {
            topProduct = reportData.reduce((prev, current) =>
                (prev.total_sales > current.total_sales) ? prev : current
            );
        }

        const response = {
            date: date,
            totalAmount: totalDailyAmount,
            topProduct: topProduct ? { name: topProduct.productName, amount: topProduct.total_sales } : null,
            items: reportData
        };

        if (req.userRole === 'admin' || req.isSuperAdmin) {
            response.totalProfit = totalDailyProfit;
        }

        res.status(200).json(response);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getDailyReport
};
