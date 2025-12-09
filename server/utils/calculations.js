const calculateInventoryStats = (item, sellingPrice = 0, purchasePrice = 0) => {
    const stock5am = parseFloat(item.stock_5am || 0);
    const stock12pm = parseFloat(item.stock_12pm || 0);
    const stock3pm = parseFloat(item.stock_3pm || 0);
    const routeReturn = parseFloat(item.route_return || 0);
    const nightStock = parseFloat(item.night_stock || 0);

    // Formula: Total = 5AM + 12PM + 3PM + RETURNS
    const totalStock = stock5am + stock12pm + stock3pm + routeReturn;

    // Formula: Remaining = Total - Night Stock (This represents Sold quantity)
    const remaining = totalStock - nightStock;

    const totalSales = remaining * sellingPrice;
    const totalProfit = remaining * (sellingPrice - purchasePrice);

    return {
        totalStock,
        remaining,
        totalSales,
        totalProfit
    };
};

module.exports = {
    calculateInventoryStats
};
