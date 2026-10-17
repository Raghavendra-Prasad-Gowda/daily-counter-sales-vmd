/**
 * SalespersonBreakdown page tests — per-shift tables, salesperson filter,
 * auto-selection by India time, category collapse behaviour.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: SalespersonBreakdown } = await import('./SalespersonBreakdown');

const users = [
  { id: 10, username: 'ravi', role: 'salesperson' },
  { id: 11, username: 'sam', role: 'salesperson' },
  { id: 12, username: 'tina', role: 'salesperson' },
  { id: 1, username: 'boss', role: 'admin' },
];

const shiftMeta = [
  { shift_id: 1, shift_name: 'Morning', login_time: '05:00', is_finalized: true, finalized_at: '2026-04-03T05:30:00Z', finalized_by: 'ravi', user_names: ['ravi'], has_route_return: false, is_last_shift: false },
  { shift_id: 2, shift_name: 'Midday', login_time: '12:00', is_finalized: false, finalized_at: null, finalized_by: null, user_names: ['sam'], has_route_return: true, is_last_shift: false },
  { shift_id: 3, shift_name: 'Evening', login_time: '17:00', is_finalized: true, finalized_at: null, finalized_by: null, user_names: ['tina'], has_route_return: false, is_last_shift: true },
];

const milk = {
  product_id: 1, product_name: 'Toned', unit: 'pkt', category: 'Milk', category_order: 1, selling_price: 50, purchase_price: 40,
  shifts: [
    { opening: 10, intake: 20, total_flow: 30, night_stock: 5, sold_qty: 25 },
    { opening: 5, intake: 8, intake_3pm: 2, route_return: 1, total_flow: 16, night_stock: 6, sold_qty: 10 },
    { opening: 6, intake: 4, total_flow: 10, night_stock: 3, sold_qty: 7 },
  ],
};
const curd = {
  product_id: 2, product_name: 'Set Curd', unit: 'cup', category: 'Curd', category_order: 2, selling_price: 30, purchase_price: 20,
  shifts: [
    { opening: 4, intake: 10, total_flow: 14, night_stock: 2, sold_qty: 12 },
    { opening: 2, intake: 0, intake_3pm: 0, route_return: 0, total_flow: 2, night_stock: 1, sold_qty: 1 },
    { opening: 1, intake: 0, total_flow: 1, night_stock: 0, sold_qty: 1 },
  ],
};

const aggregate = (over = {}) => ({ shifts: shiftMeta, products: [milk, curd], ...over });

const setIndiaTime = (iso) => { vi.setSystemTime(new Date(iso)); };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  setIndiaTime('2026-04-03T06:00:00Z'); // 11:30 IST → midday → second salesperson
  api.get.mockImplementation((url) => resolved(url === '/api/users' ? users : aggregate()));
});
afterEach(() => vi.useRealTimers());

const mount = () => render(<SalespersonBreakdown />);
const lastAggUrl = () => api.get.mock.calls.map((c) => c[0]).filter((u) => u.includes('/aggregate')).at(-1);
const shiftCard = (name) => screen.getByRole('heading', { name }).closest('.rounded-xl');

describe('SalespersonBreakdown — salesperson selection', () => {
  it('lists non-admin users only', async () => {
    const { container } = mount();
    await screen.findByText('Day Grand Total', { exact: false });
    const options = within(container.querySelector('select')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['All Salespersons', 'ravi', 'sam', 'tina']);
  });

  it.each([
    ['2026-04-03T02:00:00Z', 'ravi', 10],  // 07:30 IST → morning
    ['2026-04-03T06:00:00Z', 'sam', 11],   // 11:30 IST → midday
    ['2026-04-03T12:00:00Z', 'tina', 12],  // 17:30 IST → evening
    ['2026-04-03T20:00:00Z', 'tina', 12],  // 01:30 IST → night counts as evening
  ])('at %s India time it preselects %s', async (iso, name, id) => {
    setIndiaTime(iso);
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('select')).toHaveValue(String(id)));
    await waitFor(() => expect(lastAggUrl()).toMatch(new RegExp(`\\?userId=${id}$`)));
    expect(screen.getAllByText(new RegExp(`${name}`)).length).toBeGreaterThan(0);
  });

  it('selects nobody when there are fewer salespeople than the time slot needs', async () => {
    setIndiaTime('2026-04-03T12:00:00Z');
    api.get.mockImplementation((url) => resolved(url === '/api/users' ? users.slice(0, 1) : aggregate()));
    const { container } = mount();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(expect.stringContaining('/aggregate')));
    expect(container.querySelector('select')).toHaveValue('');
  });

  it('survives a failure loading users', async () => {
    api.get.mockImplementation((url) => (url === '/api/users' ? rejected('x', 500) : resolved(aggregate())));
    mount();
    expect(await screen.findByText('Sales Breakdown by Shift')).toBeInTheDocument();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(expect.stringContaining('/aggregate')));
  });

  it('choosing "All Salespersons" loads without a userId and shows all shifts', async () => {
    const { container } = mount();
    await screen.findByText('Midday', { selector: 'h3' });
    fireEvent.change(container.querySelector('select'), { target: { value: '' } });
    await waitFor(() => expect(lastAggUrl()).toBe('/api/inventory/daily/2026-04-03/aggregate'));
    expect(screen.getByText('All •')).toBeInTheDocument();
  });

  it('changing the date reloads for that date', async () => {
    const { container } = mount();
    await screen.findByText('Midday', { selector: 'h3' });
    expect(container.querySelector('input[type="date"]')).toHaveAttribute('max', '2026-04-03');
    fireEvent.change(container.querySelector('input[type="date"]'), { target: { value: '2026-04-01' } });
    await waitFor(() => expect(lastAggUrl()).toMatch(/2026-04-01\/aggregate/));
  });
});

describe('SalespersonBreakdown — states', () => {
  it('shows the server error', async () => {
    api.get.mockImplementation((url) => (url === '/api/users' ? resolved(users) : rejected('Invalid date format. Use YYYY-MM-DD')));
    mount();
    expect(await screen.findByText('Invalid date format. Use YYYY-MM-DD')).toBeInTheDocument();
  });

  it('shows an empty state with no data', async () => {
    api.get.mockImplementation((url) => resolved(url === '/api/users' ? users : { shifts: [], products: [] }));
    mount();
    expect(await screen.findByText('No data found for this selection.')).toBeInTheDocument();
  });
});

describe('SalespersonBreakdown — shift tables', () => {
  const open = async () => {
    const { container } = mount();
    await screen.findByText('Midday', { selector: 'h3' });
    fireEvent.change(container.querySelector('select'), { target: { value: '' } });
    await waitFor(() => expect(lastAggUrl()).toBe('/api/inventory/daily/2026-04-03/aggregate'));
    return container;
  };

  it('renders one card per shift with status, users and finalization info', async () => {
    await open();
    const morning = shiftCard('Morning');
    expect(within(morning).getByText('✓ Finalized')).toBeInTheDocument();
    expect(within(morning).getByText(/Finalized on/)).toHaveTextContent('by ravi');
    expect(within(shiftCard('Midday')).getByText('⏳ Pending')).toBeInTheDocument();
    expect(within(shiftCard('Midday')).getByText('sam')).toBeInTheDocument();
  });

  it('computes each shift\'s sales and profit from sold quantity', async () => {
    await open();
    // Morning: 25×50 + 12×30 = 1610 sales; 25×10 + 12×10 = 370 profit
    expect(within(shiftCard('Morning')).getByText('₹1,610.00', { selector: 'p' })).toBeInTheDocument();
    expect(within(shiftCard('Morning')).getByText('₹370.00', { selector: 'p' })).toBeInTheDocument();
    // Midday: 10×50 + 1×30 = 530; profit 110
    expect(within(shiftCard('Midday')).getByText('₹530.00', { selector: 'p' })).toBeInTheDocument();
    // Day grand total 2520 / profit 560
    const grand = screen.getByText('Day Grand Total').parentElement;
    expect(within(grand).getByText('₹2,520.00')).toBeInTheDocument();
    expect(within(grand).getByText('₹560.00')).toBeInTheDocument();
  });

  it('only Midday shows the 3 PM and Route Return columns; Evening labels night stock', async () => {
    await open();
    expect(within(shiftCard('Midday')).getByText('3PM Stock', { exact: false })).toBeInTheDocument();
    expect(within(shiftCard('Midday')).getByText('Route', { exact: false })).toBeInTheDocument();
    expect(within(shiftCard('Morning')).queryByText('Route', { exact: false })).not.toBeInTheDocument();
    expect(within(shiftCard('Evening')).getByText('Night', { exact: false })).toBeInTheDocument();
    expect(within(shiftCard('Morning')).getByText('Morning Shift', { exact: false })).toBeInTheDocument();
    expect(within(shiftCard('Midday')).getByText('Midday Stock', { exact: false })).toBeInTheDocument();
  });

  it('labels the received column with the shift\'s time (5PM for the last shift)', async () => {
    await open();
    expect(within(shiftCard('Morning')).getByText('5AM Stock', { exact: false })).toBeInTheDocument();
    expect(within(shiftCard('Midday')).getByText('12PM Stock', { exact: false })).toBeInTheDocument();
    expect(within(shiftCard('Evening')).getByText('5PM Stock', { exact: false })).toBeInTheDocument();
  });

  it('shows the product row values for that shift and the TOTALS row', async () => {
    await open();
    const midday = shiftCard('Midday');
    const row = within(midday).getByText('Toned').closest('tr');
    const cells = within(row).getAllByRole('cell').map((c) => c.textContent);
    // product, opening, 12pm, 3pm, route return, total, remaining, sold, price, sales, profit
    expect(cells.slice(1)).toEqual(['5.00', '8.00', '2.00', '1.00', '16.00', '6.00', '10.00', '50.00', '₹500.00', '₹100.00']);
    const totals = within(within(midday).getByText('TOTALS').closest('tr')).getAllByRole('cell').map((c) => c.textContent);
    expect(totals[1]).toBe('7.00'); // 5 (milk) + 2 (curd): counts every product, collapsed or not
    expect(totals[totals.length - 2]).toBe('₹530.00');
  });

  it('with a salesperson selected, hides shifts nobody worked', async () => {
    api.get.mockImplementation((url) => resolved(url === '/api/users' ? users : aggregate({
      shifts: [shiftMeta[0], { ...shiftMeta[1], user_names: [] }, shiftMeta[2]],
    })));
    mount(); // auto-selects sam at 11:30 IST
    await screen.findByText('Morning', { selector: 'h3' });
    expect(screen.queryByText('Midday', { selector: 'h3' })).not.toBeInTheDocument();
  });

  it('highlights negative sold quantities in red', async () => {
    const neg = { ...milk, shifts: [{ ...milk.shifts[0], sold_qty: -2 }, milk.shifts[1], milk.shifts[2]] };
    api.get.mockImplementation((url) => resolved(url === '/api/users' ? users : aggregate({ products: [neg] })));
    const { container } = mount();
    await screen.findByText('Midday', { selector: 'h3' });
    fireEvent.change(container.querySelector('select'), { target: { value: '' } });
    const row = (await screen.findAllByText('Toned'))[0].closest('tr');
    expect(within(row).getByText('-2.00')).toHaveClass('text-red-600');
  });
});

describe('SalespersonBreakdown — category collapsing', () => {
  const open = async () => {
    const { container } = mount();
    await screen.findByText('Midday', { selector: 'h3' });
    fireEvent.change(container.querySelector('select'), { target: { value: '' } });
    await waitFor(() => expect(lastAggUrl()).toBe('/api/inventory/daily/2026-04-03/aggregate'));
  };

  it('opens the first category and collapses the others by default', async () => {
    await open();
    const morning = shiftCard('Morning');
    expect(within(morning).getByText('Toned')).toBeInTheDocument();
    expect(within(morning).queryByText('Set Curd')).not.toBeInTheDocument();
  });

  it('a collapsed category opens on the FIRST click', async () => {
    await open();
    const morning = shiftCard('Morning');
    fireEvent.click(within(within(morning).getByText('Curd').closest('tr')).getByRole('button'));
    expect(within(morning).getByText('Set Curd')).toBeInTheDocument();
  });

  it('an open category collapses on click and reopens on the next', async () => {
    await open();
    const morning = shiftCard('Morning');
    const toggle = () => within(within(morning).getByText('Milk').closest('tr')).getByRole('button');
    fireEvent.click(toggle());
    expect(within(morning).queryByText('Toned')).not.toBeInTheDocument();
    fireEvent.click(toggle());
    expect(within(morning).getByText('Toned')).toBeInTheDocument();
  });

  it('expand all / collapse all act on one shift table only', async () => {
    await open();
    const morning = shiftCard('Morning');
    const midday = shiftCard('Midday');
    fireEvent.click(within(morning).getByRole('button', { name: /expand all/i }));
    expect(within(morning).getByText('Set Curd')).toBeInTheDocument();
    expect(within(midday).queryByText('Set Curd')).not.toBeInTheDocument();
    fireEvent.click(within(morning).getByRole('button', { name: /collapse all/i }));
    expect(within(morning).queryByText('Toned')).not.toBeInTheDocument();
    expect(within(midday).getByText('Toned')).toBeInTheDocument();
  });
});
