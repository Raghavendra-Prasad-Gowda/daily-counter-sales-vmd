/** Report rows by category, in display order. Products that neither sold nor earned are left out. */
const moved = (row) => (parseFloat(row.sold_qty) || 0) !== 0 || (parseFloat(row.total_sales) || 0) !== 0;

const byCategory = (rows) => {
    const map = {};
    rows.filter(moved).forEach(row => {
        const cat = row.category || 'Uncategorised';
        if (!map[cat]) map[cat] = { order: row.category_display_order ?? 999, rows: [] };
        map[cat].rows.push(row);
    });
    return Object.entries(map).sort((a, b) => a[1].order - b[1].order);
};

/** Counter report: `[{ name, items }]`, items in product display order. */
export const groupCounterItems = (items) => byCategory(items || []).map(([name, { rows }]) => ({
    name,
    items: rows.sort((a, b) => (a.product_display_order ?? 999) - (b.product_display_order ?? 999)),
}));

/** Salesperson report: `[{ name, products }]`, products in the order the server sent them. */
export const groupSalespersonProducts = (products) =>
    byCategory(products || []).map(([name, { rows }]) => ({ name, products: rows }));
