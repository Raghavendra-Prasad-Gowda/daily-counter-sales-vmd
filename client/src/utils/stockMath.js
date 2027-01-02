/** The stock sheet's arithmetic, kept free of React so every figure on screen comes from one place. */
const number = (value) => parseFloat(value) || 0;

export const categoryOf = (product) => product.category?.name || 'Other';

/** One product's row. Route returns and 3PM stock only exist on the midday sheet (`hasRouteReturn`). */
export const calculateRow = (data, openingStock, rate, hasRouteReturn) => {
    const totalFlow = number(openingStock) + number(data.stock_received)
        + (hasRouteReturn ? number(data.route_return) + number(data.stock_3pm_received) : 0);
    const soldQty = totalFlow - number(data.night_stock);

    const sellingPrice = rate ? parseFloat(rate.selling_price) : 0;
    // purchase_price is omitted by the API for non-admins — fall back to 0 so totals never become NaN
    const purchasePrice = rate ? number(rate.purchase_price) : 0;

    return { totalFlow, soldQty, totalCost: soldQty * sellingPrice, sellingPrice, totalProfit: soldQty * (sellingPrice - purchasePrice) };
};

/** Grand totals over ALL products, whatever is collapsed on screen. */
export const grandTotals = (products, inventory, openingStocks, rowFor) => {
    const totals = { opening: 0, received: 0, received3pm: 0, routeReturn: 0, flow: 0, nightStock: 0, soldQty: 0, sales: 0, profit: 0 };
    products.forEach((product) => {
        const data = inventory[product.id] || {};
        totals.opening += number(openingStocks[product.id]);
        totals.received += number(data.stock_received);
        totals.received3pm += number(data.stock_3pm_received);
        totals.routeReturn += number(data.route_return);
        totals.nightStock += number(data.night_stock);
        const { totalFlow, soldQty, totalCost, totalProfit } = rowFor(product.id, data);
        totals.flow += totalFlow;
        totals.soldQty += soldQty;
        totals.sales += totalCost;
        totals.profit += totalProfit;
    });
    return totals;
};

const FIELDS = ['stock_received', 'stock_3pm_received', 'route_return', 'night_stock'];

/** What is sent on save: rows with something typed, plus rows already stored so they can be cleared. */
export const buildItems = (products, inventory, storedIds) =>
    products
        .map(product => ({
            product_id: product.id,
            ...Object.fromEntries(FIELDS.map(field => [field, inventory[product.id]?.[field] || ''])),
        }))
        .filter(item => FIELDS.some(field => item[field] !== '') || storedIds.has(item.product_id));

export const hasNegativeValues = (products, inventory) =>
    products.some(p => FIELDS.some(field => parseFloat((inventory[p.id] || {})[field]) < 0));

export const groupByCategory = (products) => products.reduce((acc, product) => {
    const category = categoryOf(product);
    if (!acc[category]) acc[category] = { display_order: product.category?.display_order ?? 999, products: [] };
    acc[category].products.push(product);
    return acc;
}, {});
