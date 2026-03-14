const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { calculateInventoryStats } = require('../utils/calculations');

const getDailyReport = async (req, res) => {
    try {
        const { date } = req.params;
        const targetDate = new Date(date);

        // Build where clause based on user role.
        // Always exclude the system row (created_by = 1) — it only holds opening_stock
        // and should never be summed as a real stock entry.
        const whereClause = {
            date: targetDate,
            created_by: { not: 1 }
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

        // Fetch opening stock for this date from the system row (created_by = 1)
        // so we can include it in Total Stock calculation for the daily report.
        const openingStockRows = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: targetDate, created_by: 1 },
            _max: { opening_stock: true }
        });
        const openingStockMap = {};
        openingStockRows.forEach(row => {
            if (row._max.opening_stock !== null) {
                openingStockMap[row.product_id] = parseFloat(row._max.opening_stock);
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

            // Inject opening_stock so Total Stock = Opening + 5AM + 12PM + 3PM + Returns
            const stats = calculateInventoryStats(
                { ...item, opening_stock: openingStockMap[item.product.id] ?? 0 },
                sellingPrice,
                purchasePrice
            );

            totalDailyAmount += stats.totalSales;
            totalDailyProfit += stats.totalProfit;

            const itemData = {
                productName: item.product.name,
                productType: item.product.type || '',
                category: item.product.category?.name || 'Uncategorized',
                category_display_order: item.product.category?.display_order ?? 999,
                product_display_order: item.product.display_order ?? 999,
                unit: item.product.unit || '',
                opening_stock: openingStockMap[item.product.id] ?? null,
                stock_5am: item.stock_5am,
                stock_12pm: item.stock_12pm,
                stock_3pm: item.stock_3pm,
                route_return: item.route_return,
                total_stock: stats.totalStock,
                night_stock: item.night_stock,
                remaining: stats.remaining,
                selling_price: sellingPrice,
                total_sales: stats.totalSales,
            };

            if (req.userRole === 'admin' || req.isSuperAdmin) {
                itemData.purchase_price = purchasePrice;
                itemData.total_profit = stats.totalProfit;
            }

            return itemData;
        });

        // Sort by category display_order, then product display_order (same as Daily Counter Sales)
        reportData.sort((a, b) => {
            if (a.category_display_order !== b.category_display_order) {
                return a.category_display_order - b.category_display_order;
            }
            return a.product_display_order - b.product_display_order;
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

const getDateRangeReport = async (req, res) => {
    try {
        const { fromDate, toDate } = req.params;
        const startDate = new Date(fromDate);
        const endDate = new Date(toDate);

        // Build where clause based on user role.
        // Always exclude the system row (created_by = 1) — it only holds opening_stock
        // and should never be summed as a real stock entry.
        const whereClause = {
            date: {
                gte: startDate,
                lte: endDate
            },
            created_by: { not: 1 }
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

        // Fetch rates effective on the end date (use most recent rates)
        const rateTargetDate = new Date(toDate);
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

        // Group rates by product_id and take the most recent one
        const ratesMap = {};
        allRates.forEach(rate => {
            if (!ratesMap[rate.product_id]) {
                ratesMap[rate.product_id] = rate;
            }
        });

        // Aggregate inventory across days in the range
        // IMPORTANT: For a range report:
        // - We sum all additions (5am, 12pm, 3pm, route_return) across the whole range.
        // - We only take the night_stock from the LAST day of the range.
        // - We will fetch the opening_stock from the FIRST day of the range.
        const aggregatedInventory = {};
        inventory.forEach(item => {
            const productId = item.product_id;
            const itemDate = new Date(item.date).toISOString().split('T')[0];
            const rangeEndDateStr = new Date(toDate).toISOString().split('T')[0];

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
            
            // Only add night_stock if this entry is on the last day of the range
            if (itemDate === rangeEndDateStr) {
                aggregatedInventory[productId].night_stock += parseFloat(item.night_stock || 0);
            }
        });

        // Fetch opening stock for the FIRST date from the system row (created_by = 1)
        const openingStockRows = await prisma.dailyInventory.groupBy({
            by: ['product_id'],
            where: { date: startDate, created_by: 1 },
            _max: { opening_stock: true }
        });
        const openingStockMap = {};
        openingStockRows.forEach(row => {
            if (row._max.opening_stock !== null) {
                openingStockMap[row.product_id] = parseFloat(row._max.opening_stock);
            }
        });

        let totalAmount = 0;
        let totalProfit = 0;

        const reportData = Object.values(aggregatedInventory).map(item => {
            const rate = ratesMap[item.product.id];
            const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
            const purchasePrice = rate ? parseFloat(rate.purchase_price) : 0;

            const stats = calculateInventoryStats(
                { ...item, opening_stock: openingStockMap[item.product.id] ?? 0 },
                sellingPrice,
                purchasePrice
            );

            totalAmount += stats.totalSales;
            totalProfit += stats.totalProfit;

            const itemData = {
                productName: item.product.name,
                productType: item.product.type || '',
                category: item.product.category?.name || 'Uncategorized',
                category_display_order: item.product.category?.display_order ?? 999,
                product_display_order: item.product.display_order ?? 999,
                unit: item.product.unit || '',
                opening_stock: openingStockMap[item.product.id] ?? null,
                stock_5am: item.stock_5am,
                stock_12pm: item.stock_12pm,
                stock_3pm: item.stock_3pm,
                route_return: item.route_return,
                total_stock: stats.totalStock,
                night_stock: item.night_stock,
                remaining: stats.remaining,
                selling_price: sellingPrice,
                total_sales: stats.totalSales,
            };

            if (req.userRole === 'admin' || req.isSuperAdmin) {
                itemData.purchase_price = purchasePrice;
                itemData.total_profit = stats.totalProfit;
            }

            return itemData;
        });

        // Sort by category display_order, then product display_order (same as Daily Counter Sales)
        reportData.sort((a, b) => {
            if (a.category_display_order !== b.category_display_order) {
                return a.category_display_order - b.category_display_order;
            }
            return a.product_display_order - b.product_display_order;
        });

        // Find top selling product
        let topProduct = null;
        if (reportData.length > 0) {
            topProduct = reportData.reduce((prev, current) =>
                (prev.total_sales > current.total_sales) ? prev : current
            );
        }

        // Calculate number of days in range
        const daysDiff = Math.round((endDate - startDate) / (1000 * 60 * 60 * 24)) + 1;

        const response = {
            fromDate,
            toDate,
            days: daysDiff,
            totalAmount,
            topProduct: topProduct ? { name: topProduct.productName, amount: topProduct.total_sales } : null,
            items: reportData
        };

        if (req.userRole === 'admin' || req.isSuperAdmin) {
            response.totalProfit = totalProfit;
        }

        res.status(200).json(response);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getDailyReport,
    getDateRangeReport
};
