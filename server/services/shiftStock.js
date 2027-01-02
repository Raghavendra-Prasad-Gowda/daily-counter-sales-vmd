/** Which figures each shift records. Shifts are told apart by `display_order` and `is_last_shift`, never by id. */

/**
 * The stock column a shift "owns".
 *   1 (Morning / 5 AM)  → stock_5am
 *   2 (Midday  / 12 PM) → stock_12pm
 *   3+ / last shift     → stock_3pm
 */
const shiftStockField = (displayOrder) => {
    if (displayOrder === 1) return 'stock_5am';
    if (displayOrder === 2) return 'stock_12pm';
    return 'stock_3pm';
};

/** Only the midday shift (after the first, before the last) has route returns. */
const shiftHasRouteReturn = (shift) => shift ? (shift.display_order > 1 && !shift.is_last_shift) : false;

/** The midday shift also records the 3 PM stock received, in the same row. */
const isMiddayShift = (shift) => shift?.display_order === 2;

/** Sums one shift's saved rows per product. */
const totalsByProduct = (rows, shift) => {
    const totals = {};
    const stockField = shiftStockField(shift.display_order);
    const midday = isMiddayShift(shift);
    rows.forEach(row => {
        const pid = row.product_id;
        if (!totals[pid]) totals[pid] = { intake: 0, intake_3pm: 0, route_return: 0, night_stock: 0 };
        totals[pid].intake += parseFloat(row[stockField]) || 0;
        if (midday) totals[pid].intake_3pm += parseFloat(row.stock_3pm) || 0;
        totals[pid].route_return += parseFloat(row.route_return) || 0;
        totals[pid].night_stock += parseFloat(row.night_stock) || 0;
    });
    return totals;
};

module.exports = { shiftStockField, shiftHasRouteReturn, isMiddayShift, totalsByProduct };
