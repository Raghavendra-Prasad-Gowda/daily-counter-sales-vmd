/**
 * AggregatedInventory page tests — shift status, grand totals, categories, pending state.
 * Fixture mirrors the server's full-day scenario (milk: sold 42 × ₹50, profit ₹10 each).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: AggregatedInventory } = await import('./AggregatedInventory');

const shifts = (finalized = true) => [
  { shift_id: 1, shift_name: 'Morning', is_finalized: finalized, finalized_at: '2026-04-03T05:30:00Z', finalized_by: 'ravi', user_names: ['ravi'] },
  { shift_id: 2, shift_name: 'Midday', is_finalized: finalized, finalized_at: null, finalized_by: 'sam', user_names: ['sam', 'tina'] },
  { shift_id: 3, shift_name: 'Evening', is_finalized: finalized, finalized_at: null, finalized_by: null, user_names: [] },
];

const milk = {
  product_id: 1, product_name: 'Toned', unit: 'pkt', category: 'Milk', category_order: 1,
  day_opening: 10, total_intake: 34, total_route_return: 1, final_night_stock: 3,
  total_sold: 42, selling_price: 50, total_sales: 2100, total_profit: 420,
  shifts: [{ sold_qty: 25 }, { sold_qty: 10 }, { sold_qty: 7 }],
};
const curd = {
  product_id: 2, product_name: 'Set Curd', unit: 'cup', category: 'Curd', category_order: 2,
  day_opening: 4, total_intake: 10, total_route_return: 0, final_night_stock: 0,
  total_sold: 14, selling_price: 30, total_sales: 420, total_profit: 140,
  shifts: [{ sold_qty: 12 }, { sold_qty: 1 }, { sold_qty: 1 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-03T06:00:00Z'));
  api.get.mockImplementation(() => resolved({ shifts: shifts(), products: [milk, curd] }));
});
afterEach(() => vi.useRealTimers());

const mount = () => render(<AggregatedInventory />);
const rowOf = (name) => screen.getByText(name).closest('tr');

describe('AggregatedInventory — loading', () => {
  it('requests the aggregate for today (India) and caps the date picker', async () => {
    const { container } = mount();
    await screen.findByText('TOTALS');
    expect(api.get).toHaveBeenCalledWith('/api/inventory/daily/2026-04-03/aggregate');
    expect(container.querySelector('input[type="date"]')).toHaveAttribute('max', '2026-04-03');
  });

  it('reloads for a newly selected date', async () => {
    const { container } = mount();
    await screen.findByText('TOTALS');
    fireEvent.change(container.querySelector('input[type="date"]'), { target: { value: '2026-04-01' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/inventory/daily/2026-04-01/aggregate'));
  });

  it('shows the server message on error and no tables', async () => {
    api.get.mockImplementation(() => rejected('Invalid date format. Use YYYY-MM-DD'));
    mount();
    expect(await screen.findByText('Invalid date format. Use YYYY-MM-DD')).toBeInTheDocument();
    expect(screen.queryByText('TOTALS')).not.toBeInTheDocument();
  });

  it('falls back to a generic error', async () => {
    api.get.mockRejectedValue({});
    mount();
    expect(await screen.findByText('Failed to load aggregated inventory.')).toBeInTheDocument();
  });

  it('shows an empty state when there is no data', async () => {
    api.get.mockImplementation(() => resolved({ shifts: [], products: [] }));
    mount();
    expect(await screen.findByText('No inventory data for this date.')).toBeInTheDocument();
  });
});

describe('AggregatedInventory — shift status and grand total', () => {
  it('shows every shift with its users and finalization state', async () => {
    mount();
    await screen.findByText('TOTALS');
    expect(screen.getAllByText('Morning').length).toBeGreaterThan(0);
    expect(screen.getAllByText('sam, tina').length).toBeGreaterThan(0); // status bar + grand-total card
    expect(screen.getByText(/Finalized at/)).toBeInTheDocument(); // Morning has a timestamp
    expect(screen.getByText('Finalized by sam')).toBeInTheDocument(); // no timestamp → who
    expect(screen.getByText('Finalized by system')).toBeInTheDocument(); // neither
  });

  it('flags unfinalized shifts as pending', async () => {
    api.get.mockImplementation(() => resolved({ shifts: shifts(false), products: [milk] }));
    mount();
    await screen.findByText('TOTALS');
    expect(screen.getAllByText('Pending finalization')).toHaveLength(3);
  });

  it('computes per-shift sales from sold quantity × price, and the day totals', async () => {
    mount();
    await screen.findByText('Day Grand Total');
    const card = screen.getByText('Day Grand Total').parentElement;
    // Morning: 25×50 + 12×30 = 1610 · Midday: 10×50 + 1×30 = 530 · Evening: 7×50 + 1×30 = 380
    expect(within(card).getByText('₹1,610.00')).toBeInTheDocument();
    expect(within(card).getByText('₹530.00')).toBeInTheDocument();
    expect(within(card).getByText('₹380.00')).toBeInTheDocument();
    expect(within(card).getByText('₹2,520.00')).toBeInTheDocument(); // total sales
    expect(within(card).getByText('₹560.00')).toBeInTheDocument();   // total profit
  });
});

describe('AggregatedInventory — product table', () => {
  it('opens the first category and collapses the rest', async () => {
    mount();
    await screen.findByText('TOTALS');
    expect(screen.getByText('Toned')).toBeInTheDocument();
    // the collapse state is initialised in an effect after the first data render
    await waitFor(() => expect(screen.queryByText('Set Curd')).not.toBeInTheDocument());
    expect(screen.getAllByText('1 items', { exact: false })).toHaveLength(2); // one badge per category
  });

  it('shows received (opening + intake + route return), sold, remaining, price, sales and profit', async () => {
    mount();
    await screen.findByText('TOTALS');
    const cells = within(rowOf('Toned')).getAllByRole('cell').map((c) => c.textContent);
    expect(cells[1]).toBe('45.00'); // 10 + 34 + 1
    expect(cells[2]).toBe('42.00');
    expect(cells[3]).toBe('3.00');
    expect(cells[4]).toBe('50.00');
    expect(cells[5]).toBe('₹2,100.00');
    expect(cells[6]).toBe('₹420.00');
    // received − remaining = sold
    expect(Number(cells[1]) - Number(cells[3])).toBe(Number(cells[2]));
  });

  it('shows category subtotals in the header row', async () => {
    mount();
    await screen.findByText('TOTALS');
    expect(screen.getByText('Sales: ₹2,100.00')).toBeInTheDocument();
    expect(screen.getByText('Profit: ₹420.00')).toBeInTheDocument();
  });

  it('expand all / collapse all and per-category toggles', async () => {
    mount();
    await screen.findByText('TOTALS');
    fireEvent.click(screen.getByRole('button', { name: /expand all/i }));
    expect(screen.getByText('Set Curd')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /collapse all/i }));
    expect(screen.queryByText('Toned')).not.toBeInTheDocument();
    expect(screen.queryByText('Set Curd')).not.toBeInTheDocument();
    // open just Curd via its header toggle
    fireEvent.click(within(screen.getByText('Curd').closest('tr')).getByRole('button'));
    expect(screen.getByText('Set Curd')).toBeInTheDocument();
    expect(screen.queryByText('Toned')).not.toBeInTheDocument();
  });

  it('categories after the first start collapsed from the very first render (no brief expanded flash)', async () => {
    // Regression: the collapse state used to be set in an effect after the products rendered, so the
    // first paint showed every category open and an early Expand / Collapse click could be undone.
    let curdEverShown = false;
    const observer = new MutationObserver(() => {
      if (document.body.textContent.includes('Set Curd')) curdEverShown = true;
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    mount();
    await screen.findByText('TOTALS');
    await new Promise((r) => setTimeout(r, 0)); // let observer callbacks run
    observer.disconnect();
    expect(screen.getByText('Toned')).toBeInTheDocument(); // first category open
    expect(curdEverShown).toBe(false);                     // Curd never rendered before a click
  });

  it('the TOTALS row sums every product, including collapsed ones', async () => {
    mount();
    await screen.findByText('TOTALS');
    const cells = within(screen.getByText('TOTALS').closest('tr')).getAllByRole('cell').map((c) => c.textContent);
    expect(cells[1]).toBe('59.00'); // (10+34+1) + (4+10+0)
    expect(cells[2]).toBe('56.00'); // 42 + 14
    expect(cells[3]).toBe('3.00');
    expect(cells[5]).toBe('₹2,520.00');
    expect(cells[6]).toBe('₹560.00');
  });

  it('shows Pending for remaining stock until every shift is finalized', async () => {
    api.get.mockImplementation(() => resolved({ shifts: shifts(false), products: [milk] }));
    mount();
    await screen.findByText('TOTALS');
    expect(within(rowOf('Toned')).getByText('Pending')).toBeInTheDocument();
    expect(within(screen.getByText('TOTALS').closest('tr')).getByText('Pending')).toBeInTheDocument();
  });

  it('shows — for a missing value and highlights negative sold quantity', async () => {
    const odd = { ...milk, total_sold: -3, day_opening: null, selling_price: undefined };
    api.get.mockImplementation(() => resolved({ shifts: shifts(), products: [odd] }));
    mount();
    await screen.findByText('TOTALS');
    const cells = within(rowOf('Toned')).getAllByRole('cell');
    expect(cells[2]).toHaveClass('text-red-600');
    expect(cells[4].textContent).toBe('—');
  });

  it('groups products with no category under "Uncategorised"', async () => {
    api.get.mockImplementation(() => resolved({ shifts: shifts(), products: [{ ...milk, category: undefined, category_order: undefined }] }));
    mount();
    expect(await screen.findByText('Uncategorised')).toBeInTheDocument();
  });
});
