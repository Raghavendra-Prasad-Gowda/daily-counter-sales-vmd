const calculateInventoryStats = (item, sellingPrice = 0, purchasePrice = 0) => {
    const openingStock = parseFloat(item.opening_stock || 0);
    const stock5am = parseFloat(item.stock_5am || 0);
    const stock12pm = parseFloat(item.stock_12pm || 0);
    const stock3pm = parseFloat(item.stock_3pm || 0);
    const routeReturn = parseFloat(item.route_return || 0);
    const nightStock = parseFloat(item.night_stock || 0);

    // Total Flow: Everything that was in the shop (Starting + Received)
    const totalFlow = openingStock + stock5am + stock12pm + stock3pm + routeReturn;

    // Quantity Sold: Total Flow minus what is left at night
    const soldQty = totalFlow - nightStock;

    const totalSales = soldQty * sellingPrice;
    const totalProfit = soldQty * (sellingPrice - purchasePrice);

    return {
        totalFlow,
        soldQty,
        totalSales,
        totalProfit
    };
};

module.exports = {
    calculateInventoryStats
};
