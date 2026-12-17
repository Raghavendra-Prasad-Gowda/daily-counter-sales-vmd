/**
 * Reports page tests — counter sales report, salesperson report, date ranges, print.
 * The page renders a print-only copy of each table, so on-screen assertions are
 * scoped to the `.no-print` region.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: Reports } = await import('./Reports');

const item = (over) => ({
  productName: 'Toned Milk 500ml', productType: 'Toned', category: 'Milk', category_display_order: 1, product_display_order: 1,
  unit: 'pkt', total_flow: 45, sold_qty: 42, night_stock: 3, price: 50, total_sales: 2100, total_profit: 420, ...over,
});
const counterReport = (over = {}) => ({
  date: '2026-04-02', totalAmount: 2520, totalProfit: 560, topProduct: 'Toned Milk 500ml', days: 1,
  items: [
    item(),
    item({ productName: 'Set Curd', productType: '', category: 'Curd', category_display_order: 2, unit: 'cup', total_flow: 14, sold_qty: 14, night_stock: 0, price: 30, total_sales: 420, total_profit: 140 }),
    item({ productName: 'Unsold', productType: '', category: 'Milk', product_display_order: 2, total_flow: 5, sold_qty: 0, night_stock: 5, total_sales: 0, total_profit: 0 }),
  ],
  ...over,
});

const users = [
  { id: 1, username: 'boss', role: 'admin' },
  { id: 10, username: 'ravi', role: 'salesperson' },
  { id: 11, username: 'sam', role: 'salesperson' },
];
const spReport = () => ({
  fromDate: '2026-04-02', toDate: '2026-04-02', days: 1, grandTotalSales: 1900, grandTotalProfit: 440,
  salespersons: [
    { userId: 10, username: 'ravi', shift: 'Morning', totalSales: 1610, totalProfit: 370, products: [
      { productName: 'Toned', unit: 'pkt', category: 'Milk', category_display_order: 1, product_display_order: 1, sold_qty: 25, price: 50, total_sales: 1250, total_profit: 250 },
      { productName: 'Set Curd', unit: 'cup', category: 'Curd', category_display_order: 2, product_display_order: 1, sold_qty: 12, price: 30, total_sales: 360, total_profit: 120 },
    ] },
    { userId: 11, username: 'sam', shift: 'Midday', totalSales: 290, totalProfit: 70, products: [] },
  ],
});

let counterResponse;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-03T06:00:00Z')); // yesterday (India) = 2026-04-02
  counterResponse = counterReport();
  api.get.mockImplementation((url) => {
    if (url === '/api/users') return resolved(users);
    if (url.startsWith('/api/reports/salespersons')) return resolved(spReport());
    return resolved(counterResponse);
  });
});
afterEach(() => vi.useRealTimers());

const mount = () => render(<Reports />);
const lastReportUrl = () => api.get.mock.calls.map((c) => c[0]).filter((u) => u.startsWith('/api/reports')).at(-1);
const dateInputs = (container) => container.querySelectorAll('input[type="date"]');


// A request that stays open until resolve() is called, and rejects like axios when its signal aborts.
const pending = () => {
  const calls = [];
  const get = (url, opts = {}) => new Promise((resolve, reject) => {
    const call = { url, resolve: (data) => resolve({ data }) };
    opts.signal?.addEventListener('abort', () => reject(Object.assign(new Error('canceled'), { name: 'CanceledError' })));
    calls.push(call);
  });
  return { calls, get };
};
const loadingShown = () => screen.queryByText('Loading report…') !== null;

describe('Reports — counter sales report', () => {
  it('defaults to yesterday (India) as a single day', async () => {
    const { container } = mount();
    await screen.findByText('Period Summary');
    expect(lastReportUrl()).toBe('/api/reports/daily/2026-04-02');
    const [from, to] = dateInputs(container);
    expect(from).toHaveValue('2026-04-02');
    expect(to).toHaveValue('2026-04-02');
    expect(from).toHaveAttribute('max', '2026-04-02'); // cannot pick today or later
  });

  it('shows the summary banner', async () => {
    mount();
    const banner = (await screen.findByText('Period Summary')).parentElement;
    expect(within(banner).getByText('₹2,520.00')).toBeInTheDocument();
    expect(within(banner).getByText('₹560.00')).toBeInTheDocument();
    expect(within(banner).getByText('1 day')).toBeInTheDocument();
  });

  it('groups items by category in display order, hides products with no sales, prefers the product type as the name', async () => {
    const { container } = mount();
    await screen.findByText('Period Summary');
    const table = container.querySelector('.no-print table');
    const cats = [...table.querySelectorAll('tr.bg-gray-100')].map((r) => r.querySelector('span').textContent);
    expect(cats).toEqual(['Milk', 'Curd']);
    expect(within(table).getByText('Toned')).toBeInTheDocument();      // productType
    expect(within(table).getByText('Set Curd')).toBeInTheDocument();   // falls back to productName
    expect(within(table).queryByText('Unsold')).not.toBeInTheDocument();
    expect(within(table).getAllByText('1 items', { exact: false })).toHaveLength(2); // one badge per category (Unsold is excluded)
  });

  it('shows stock received, sold, remaining, price, sales and profit for a single day', async () => {
    const { container } = mount();
    await screen.findByText('Period Summary');
    const row = within(container.querySelector('.no-print table')).getByText('Toned').closest('tr');
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Tonedpkt', '45.00', '42.00', '3.00', '50.00', '₹2,100.00', '₹420.00']);
    expect(within(container.querySelector('.no-print table')).getByText('Remaining', { exact: false })).toBeInTheDocument();
  });

  it('a multi-day range uses the range endpoint, shows the day count and drops the Remaining column', async () => {
    counterResponse = counterReport({ days: 3 });
    const { container } = mount();
    await screen.findByText('Period Summary');
    const [from] = dateInputs(container);
    fireEvent.change(from, { target: { value: '2026-03-31' } });
    await waitFor(() => expect(lastReportUrl()).toBe('/api/reports/daily/2026-03-31/2026-04-02'));
    expect(await screen.findByText('3 days')).toBeInTheDocument();
    expect(within(container.querySelector('.no-print table')).queryByText('Remaining', { exact: false })).not.toBeInTheDocument();
  });

  it('keeps the range valid: moving From past To drags To along; moving To before From drags From', async () => {
    const { container } = mount();
    await screen.findByText('Period Summary');
    const [from, to] = dateInputs(container);
    fireEvent.change(from, { target: { value: '2026-03-30' } });
    await waitFor(() => expect(dateInputs(container)[0]).toHaveValue('2026-03-30'));
    expect(dateInputs(container)[1]).toHaveValue('2026-04-02');
    expect(to).toHaveAttribute('min', '2026-03-30');

    fireEvent.change(dateInputs(container)[1], { target: { value: '2026-03-25' } });
    await waitFor(() => expect(dateInputs(container)[1]).toHaveValue('2026-03-25'));
    expect(dateInputs(container)[0]).toHaveValue('2026-03-25');
  });

  it('highlights negative sold quantity in red', async () => {
    counterResponse = counterReport({ items: [item({ sold_qty: -2, total_sales: -100, total_profit: -20 })] });
    const { container } = mount();
    await screen.findByText('Period Summary');
    const row = within(container.querySelector('.no-print table')).getByText('Toned').closest('tr');
    expect(within(row).getByText('-2.00')).toHaveClass('text-red-600');
  });

  it('shows an empty state when nothing was sold', async () => {
    counterResponse = counterReport({ items: [item({ sold_qty: 0, total_sales: 0 })] });
    mount();
    expect(await screen.findByText('No data found for this period.')).toBeInTheDocument();
  });

  it('shows a notification when loading fails', async () => {
    api.get.mockImplementation(() => rejected('x', 500));
    mount();
    expect(await screen.findByText('Failed to load report.')).toBeInTheDocument();
  });

  it('keeps loading until the newest range answers; the cancelled one changes nothing', async () => {
    const req = pending();
    api.get.mockImplementation(req.get);
    const { container } = mount();
    await waitFor(() => expect(req.calls).toHaveLength(1));
    expect(loadingShown()).toBe(true);
    fireEvent.change(dateInputs(container)[0], { target: { value: '2026-03-31' } });
    await waitFor(() => expect(req.calls).toHaveLength(2)); // first request aborted, second sent
    await new Promise((r) => setTimeout(r, 0));
    expect(loadingShown()).toBe(true);                      // the aborted answer did not end loading
    expect(screen.queryByText('Failed to load report.')).not.toBeInTheDocument();
    req.calls[1].resolve(counterReport({ days: 3 }));
    expect(await screen.findByText('3 days')).toBeInTheDocument();
    expect(loadingShown()).toBe(false);
  });

  it('a failed load ends the loading state as well as showing the error', async () => {
    api.get.mockImplementation(() => rejected('x', 500));
    mount();
    expect(await screen.findByText('Failed to load report.')).toBeInTheDocument();
    expect(loadingShown()).toBe(false);
  });

  it('does not report cancelled requests as errors', async () => {
    api.get.mockImplementation(() => Promise.reject(Object.assign(new Error('c'), { name: 'CanceledError' })));
    mount();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByText('Failed to load report.')).not.toBeInTheDocument();
  });

  it('prints through the browser', async () => {
    window.print = vi.fn();
    mount();
    await screen.findByText('Period Summary');
    fireEvent.click(screen.getByRole('button', { name: /print report/i }));
    expect(window.print).toHaveBeenCalled();
  });

  it('includes a print-only copy with a grand total', async () => {
    const { container } = mount();
    await screen.findByText('Period Summary');
    const print = container.querySelector('.print-only');
    expect(within(print).getByText('Counter Sales Report')).toBeInTheDocument();
    expect(within(print).getByText('GRAND TOTAL')).toBeInTheDocument();
    expect(within(print).getAllByText('₹2,520.00').length).toBeGreaterThan(0);
  });
});

describe('Reports — customer credit report tab', () => {
  it('is a third tab that opens the customer credit report', async () => {
    api.get.mockImplementation((url) => (url === '/api/customers/report'
      ? resolved({ rows: [], totals: { credit_given: 0, recovered: 0, entries: 0 }, pagination: { total: 0, page: 1, limit: 25, totalPages: 1 }, filter_options: { users: [] } })
      : resolved(counterResponse)));
    mount();
    await screen.findByText('Period Summary');
    fireEvent.click(screen.getByRole('button', { name: /customer credit report/i }));
    expect(await screen.findByText(/No credit given or payments received/)).toBeInTheDocument();
    expect(screen.getByLabelText('Added by:')).toBeInTheDocument();
    expect(screen.queryByText('Period Summary')).not.toBeInTheDocument();
  });
});

describe('Reports — salesperson report', () => {
  const open = async () => {
    const view = mount();
    fireEvent.click(screen.getByRole('button', { name: /salesperson report/i }));
    return view;
  };

  it('lists non-admin users, selects the first and loads their report for yesterday', async () => {
    const { container } = await open();
    await screen.findByText('ravi — Summary');
    expect(within(container.querySelector('select')).getAllByRole('option').map((o) => o.textContent)).toEqual(['ravi', 'sam']);
    expect(lastReportUrl()).toBe('/api/reports/salespersons/2026-04-02/2026-04-02');
  });

  it('shows the salesperson\'s summary and products grouped by category', async () => {
    const { container } = await open();
    const banner = (await screen.findByText('ravi — Summary')).parentElement;
    expect(within(banner).getByText('₹1,610.00')).toBeInTheDocument();
    expect(within(banner).getByText('₹370.00')).toBeInTheDocument();
    const table = container.querySelector('.no-print table');
    expect(within(table).getByText('Toned')).toBeInTheDocument();
    expect(within(table).getByText('Set Curd')).toBeInTheDocument();
    const row = within(table).getByText('Toned').closest('tr');
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Tonedpkt', '25.00', '50.00', '₹1,250.00', '₹250.00']);
  });

  it('switching salesperson shows that person\'s data (or an empty message)', async () => {
    const { container } = await open();
    await screen.findByText('ravi — Summary');
    fireEvent.change(container.querySelector('select'), { target: { value: '11' } });
    expect(await screen.findByText('No sales data for sam.')).toBeInTheDocument();
  });

  it('shows a notification if the report fails', async () => {
    api.get.mockImplementation((url) => (url === '/api/users' ? resolved(users) : rejected('x', 500)));
    await open();
    expect(await screen.findByText('Failed to load report.')).toBeInTheDocument();
  });

  it('switching salesperson mid-load keeps loading until the new report answers', async () => {
    const req = pending();
    api.get.mockImplementation((url, opts) => {
      if (url === '/api/users') return resolved(users);
      return url.startsWith('/api/reports/salespersons') ? req.get(url, opts) : resolved(counterReport());
    });
    const { container } = await open();
    await waitFor(() => expect(req.calls).toHaveLength(1));
    expect(loadingShown()).toBe(true);
    fireEvent.change(container.querySelector('select'), { target: { value: '11' } });
    await waitFor(() => expect(req.calls).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 0));
    expect(loadingShown()).toBe(true);
    expect(screen.queryByText('Failed to load report.')).not.toBeInTheDocument();
    req.calls[1].resolve(spReport());
    expect(await screen.findByText('No sales data for sam.')).toBeInTheDocument();
    expect(loadingShown()).toBe(false);
  });

  it('shows no loading state before a salesperson is selected', async () => {
    api.get.mockImplementation((url) => (url === '/api/users' ? resolved([users[0]]) : resolved(spReport())));
    await open();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/users'));
    expect(loadingShown()).toBe(false);
  });

  it('does nothing until a salesperson exists', async () => {
    api.get.mockImplementation((url) => (url === '/api/users' ? resolved([users[0]]) : resolved(spReport())));
    await open();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/users'));
    expect(api.get.mock.calls.some((c) => c[0].startsWith('/api/reports/salespersons'))).toBe(false);
  });

  it('survives a failure loading users', async () => {
    api.get.mockImplementation((url) => (url === '/api/users' ? rejected('x', 500) : resolved(spReport())));
    await open();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/users'));
    expect(screen.queryByText(/Summary/)).not.toBeInTheDocument();
  });

  it('has a print-only copy titled with the salesperson', async () => {
    const { container } = await open();
    await screen.findByText('ravi — Summary');
    expect(within(container.querySelector('.print-only')).getByText('Salesperson Report — ravi')).toBeInTheDocument();
  });

  it('can switch back to the counter report', async () => {
    await open();
    await screen.findByText('ravi — Summary');
    fireEvent.click(screen.getByRole('button', { name: /counter sales report/i }));
    expect(await screen.findByText('Period Summary')).toBeInTheDocument();
  });

  it('offers a Customer Statement tab that asks for a customer', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /customer statement/i }));
    expect(await screen.findByText('Select a customer to see their statement.')).toBeInTheDocument();
  });
});
