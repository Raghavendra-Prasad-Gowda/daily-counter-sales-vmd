/** Figures on the Sales Breakdown screen. A shift's numbers sit at `product.shifts[shiftIdx]`. */
const number = (value) => parseFloat(value) || 0;

/** Quantity sold, sales and profit of one product in one shift. */
export const soldIn = (product, shiftIdx) => {
    const qty = number(product.shifts?.[shiftIdx]?.sold_qty);
    const price = number(product.selling_price);
    return { qty, sales: qty * price, profit: qty * (price - number(product.purchase_price)) };
};

/** Sales and profit of some products in one shift. */
export const salesIn = (products, shiftIdx) => products.reduce((totals, product) => {
    const { sales, profit } = soldIn(product, shiftIdx);
    return { sales: totals.sales + sales, profit: totals.profit + profit };
}, { sales: 0, profit: 0 });

/** One shift's footer row. */
export const shiftTotals = (products, shiftIdx) => {
    const totals = { opening: 0, intake: 0, intake3pm: 0, routeReturn: 0, flow: 0, nightStock: 0, soldQty: 0 };
    products.forEach((product) => {
        const figures = product.shifts?.[shiftIdx];
        totals.opening += number(figures?.opening);
        totals.intake += number(figures?.intake);
        totals.intake3pm += number(figures?.intake_3pm);
        totals.routeReturn += number(figures?.route_return);
        totals.flow += number(figures?.total_flow);
        totals.nightStock += number(figures?.night_stock);
        totals.soldQty += soldIn(product, shiftIdx).qty;
    });
    return totals;
};

/** `[name, { products, order }]` in category display order. */
export const byCategory = (products) => {
    const acc = {};
    products.forEach(p => {
        const cat = p.category || 'Uncategorised';
        if (!acc[cat]) acc[cat] = { products: [], order: p.category_order ?? 999 };
        acc[cat].products.push(p);
    });
    return Object.entries(acc).sort((a, b) => a[1].order - b[1].order);
};
