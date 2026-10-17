'use strict';

/**
 * Shared domain fixtures for the API specs.
 * Shift layout mirrors production: Morning(1) → Midday(2) → Evening(3, last).
 */

const SHIFTS = {
  morning: { id: 1, name: 'Morning', login_time: '05:00', display_order: 1, is_last_shift: false },
  midday: { id: 2, name: 'Midday', login_time: '12:00', display_order: 2, is_last_shift: false },
  evening: { id: 3, name: 'Evening', login_time: '17:00', display_order: 3, is_last_shift: true },
};

const ALL_SHIFTS = [SHIFTS.morning, SHIFTS.midday, SHIFTS.evening];

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

/** A rate row as returned by prisma.rateSheet.findMany. */
const rate = (product_id, selling = '50', purchase = '40', extra = {}) => ({
  id: product_id * 100,
  product_id,
  selling_price: selling,
  purchase_price: purchase,
  effective_date: new Date('2024-01-01T00:00:00Z'),
  is_current: true,
  ...extra,
});

/** Records every call made to a mock so tests can assert on arguments. */
const recorder = (impl = async () => undefined) => {
  const calls = [];
  const fn = async (...args) => {
    calls.push(args);
    return impl(...args);
  };
  fn.calls = calls;
  return fn;
};

module.exports = { SHIFTS, ALL_SHIFTS, bearer, rate, recorder };
