import { describe, it, expect } from 'vitest';
import { toPayloadProducts, formFromEntry, amountOwed, excessAmount, pickableProducts } from './ledgerEntry';

describe('ledgerEntry', () => {
  it('leaves a blank quantity out of the payload', () => {
    expect(toPayloadProducts([{ id: 1, quantity: '' }, { id: 2, quantity: '1.5' }])).toEqual([{ product_id: 1 }, { product_id: 2, quantity: 1.5 }]);
  });

  it('fills the form from a saved entry', () => {
    expect(formFromEntry({ amount: 40, entry_date: '2026-01-01', products: [{ id: 3, quantity: null }] }))
      .toEqual({ amount: '40', entry_date: '2026-01-01', payment_mode: 'CASH', note: '', products: [{ id: 3, quantity: '' }] });
  });

  it('counts the edited payment as still owed, never below zero', () => {
    expect(amountOwed(100, null)).toBe(100);
    expect(amountOwed(-50, null)).toBe(0);
    expect(amountOwed(-50, { amount: 80 })).toBe(30);
  });

  it('reports only what is over the amount owed', () => {
    expect(excessAmount('120.10', 100, null)).toBe(20.1);
    expect(excessAmount('90', 100, null)).toBe(0);
    expect(excessAmount('', 100, null)).toBe(0);
    expect(excessAmount('500', 100, { amount: 500 })).toBe(0);
  });

  it('keeps an edited entry\'s switched-off product selectable', () => {
    expect(pickableProducts([{ id: 1 }], { products: [{ id: 1 }, { id: 2 }] })).toEqual([{ id: 1 }, { id: 2 }]);
  });
});
