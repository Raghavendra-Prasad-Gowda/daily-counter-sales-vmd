/**
 * CustomerCreditReport tests — credit given / recovered between two dates, filtered by who added it.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: CustomerCreditReport } = await import('./CustomerCreditReport');

const row = (over) => ({
  id: 1, type: 'CREDIT_GIVEN', amount: 300, entry_date: '2026-10-16', customer_id: 2, customer_name: 'A Anil', customer_mobile: '9000000001',
  payment_mode: null, note: 'wedding', products: [{ id: 10, name: 'Milk 500ml', unit: 'Packets', quantity: 8 }], created_by: 1, created_by_name: 'admin', ...over,
});
const report = (over = {}) => ({
  from: '2026-10-16', to: '2026-10-16', created_by: null,
  rows: [
    row(),
    row({ id: 2, type: 'PAYMENT', amount: 120, payment_mode: 'UPI', note: null, products: [], created_by: 5, created_by_name: 'priya' }),
    row({ id: 3, customer_id: 3, customer_name: 'B Bhanu', customer_mobile: null, amount: 80, products: [{ id: 11, name: 'Curd', unit: null, quantity: 2 }, { id: 12, name: 'Paneer', unit: 'Kg', quantity: null }] }),
  ],
  pagination: { total: 3, page: 1, limit: 25, totalPages: 1 },
  totals: { credit_given: 380, recovered: 120, entries: 3 },
  filter_options: { users: [{ id: 1, name: 'admin' }, { id: 5, name: 'priya' }] },
  by_person: [
    { user_id: 1, name: 'admin', credit_given: 380, recovered: 0, entries: 2 },
    { user_id: 5, name: 'priya', credit_given: 0, recovered: 120, entries: 1 },
  ],
  ...over,
});

const mount = () => render(<CustomerCreditReport />);
const lastParams = () => api.get.mock.calls.at(-1)[1].params;
const dateInputs = (container) => container.querySelectorAll('input[type="date"]');
const allEntries = () => screen.getByText('All entries').closest('div');

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-16T08:00:00+05:30')); // 16 Oct in India
  api.get.mockImplementation(() => resolved(report()));
});
afterEach(() => vi.useRealTimers());

describe('CustomerCreditReport', () => {
  it('loads today (India) for everyone by default', async () => {
    const { container } = mount();
    await screen.findByText('All entries');
    expect(api.get).toHaveBeenCalledWith('/api/customers/report', { params: { from: '2026-10-16', to: '2026-10-16', page: 1, limit: 25 } });
    const [from, to] = dateInputs(container);
    expect(from).toHaveValue('2026-10-16');
    expect(to).toHaveValue('2026-10-16');
    expect(from).toHaveAttribute('max', '2026-10-16');
    expect(screen.getByLabelText('Added by:')).toHaveValue('');
  });

  it('shows credit given, recovered and the balance between them', async () => {
    api.get.mockImplementation(() => resolved(report({ by_person: undefined })));
    mount();
    await screen.findByText('All entries');
    const card = (label) => screen.getByText(label, { selector: 'p.text-sm' }).nextSibling;
    expect(card('Credit given')).toHaveTextContent('₹380.00');
    expect(card('Recovered')).toHaveTextContent('₹120.00');
    expect(card('Balance')).toHaveTextContent('₹260.00'); // 380 − 120
    expect(screen.queryByText('Entries', { selector: 'p.text-sm' })).not.toBeInTheDocument();
  });

  it('lists every entry with customer, type, mode, products with quantity, note, who added it and the amount', async () => {
    mount();
    await screen.findByText('All entries');
    const rows = within(allEntries()).getAllByRole('row'); // header + 3
    expect(rows).toHaveLength(4);
    const credit = within(rows[1]);
    expect(credit.getByText('16 Oct 2026')).toBeInTheDocument();
    expect(credit.getByText('A Anil')).toBeInTheDocument();
    expect(credit.getByText('9000000001')).toBeInTheDocument();
    expect(credit.getByText('Credit given')).toBeInTheDocument();
    expect(credit.getByText('× 8 Packets')).toBeInTheDocument();
    expect(credit.getByText('wedding')).toBeInTheDocument();
    expect(credit.getByText('admin')).toHaveClass('bg-purple-100');
    expect(credit.getByText('+₹300.00')).toHaveClass('text-red-600');

    const payment = within(rows[2]);
    expect(payment.getByText('Recovered')).toBeInTheDocument();
    expect(payment.getByText('(UPI)')).toBeInTheDocument();
    expect(payment.getByText('−₹120.00')).toHaveClass('text-green-600');
    expect(payment.getAllByText('—')).toHaveLength(2); // no products, no note

    const third = within(rows[3]);
    expect(third.getByText('× 2')).toBeInTheDocument(); // quantity without a unit
    expect(third.getByText('Paneer')).toBeInTheDocument(); // no quantity recorded
    expect(third.queryByText(/Kg/)).not.toBeInTheDocument();
  });

  it('offers everyone who has recorded entries in "Added by", and filters to the chosen person from page 1', async () => {
    mount();
    await screen.findByText('All entries');
    const select = screen.getByLabelText('Added by:');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Everyone', 'admin', 'priya']);
    api.get.mockImplementation(() => resolved(report({
      created_by: 5, rows: [report().rows[1]], totals: { credit_given: 0, recovered: 120, entries: 1 },
      pagination: { total: 1, page: 1, limit: 25, totalPages: 1 },
    })));
    fireEvent.change(select, { target: { value: '5' } });
    await waitFor(() => expect(lastParams()).toMatchObject({ created_by: '5', page: 1 }));
    await waitFor(() => expect(within(allEntries()).getAllByRole('row')).toHaveLength(2));
    expect(screen.getByText('priya', { selector: 'span.font-semibold' })).toBeInTheDocument(); // header line names them
    fireEvent.change(select, { target: { value: '' } });
    await waitFor(() => expect(lastParams()).not.toHaveProperty('created_by'));
  });

  it('reloads for a new date range and keeps it valid (From past To drags To along)', async () => {
    const { container } = mount();
    await screen.findByText('All entries');
    const [from] = dateInputs(container);
    fireEvent.change(from, { target: { value: '2026-10-10' } });
    await waitFor(() => expect(lastParams()).toMatchObject({ from: '2026-10-10', to: '2026-10-16', page: 1 }));
    expect(screen.getByText(/10 Oct 2026 — 16 Oct 2026/)).toBeInTheDocument();
  });

  it('pages the entries and returns to page 1 when a filter changes', async () => {
    const paged = (page) => report({ rows: [report().rows[page - 1]], pagination: { total: 3, page, limit: 1, totalPages: 3 } });
    api.get.mockImplementation((url, { params }) => resolved(paged(params.page)));
    mount();
    await screen.findByText('All entries');
    expect(screen.getByText(/Page/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    await waitFor(() => expect(lastParams().page).toBe(2));
    fireEvent.change(screen.getByLabelText('Added by:'), { target: { value: '1' } });
    await waitFor(() => expect(lastParams()).toMatchObject({ created_by: '1', page: 1 }));
  });

  it('adopts the page the server clamps to', async () => {
    api.get.mockImplementation((url, { params }) => resolved(report({ pagination: { total: 3, page: params.page === 1 ? 2 : params.page, limit: 25, totalPages: 2 } })));
    mount();
    await screen.findByText('All entries');
    await waitFor(() => expect(lastParams().page).toBe(2));
  });

  it('shows the app loading spinner while it fetches', async () => {
    let finish;
    api.get.mockImplementation(() => new Promise((r) => { finish = () => r({ data: report() }); }));
    mount();
    expect(screen.getByRole('status')).toHaveTextContent('Loading report…');
    finish();
    await screen.findByText('All entries');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says so when there is nothing in the period, naming the person when one is chosen', async () => {
    api.get.mockImplementation(() => resolved(report({ rows: [], totals: { credit_given: 0, recovered: 0, entries: 0 }, pagination: { total: 0, page: 1, limit: 25, totalPages: 1 } })));
    mount();
    expect(await screen.findByText('No credit given or payments received in this period.')).toBeInTheDocument();
    expect(screen.queryByText('All entries')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Added by:'), { target: { value: '5' } });
    expect(await screen.findByText('No credit given or payments received by priya in this period.')).toBeInTheDocument();
  });

  it('shows the server message when loading fails, and a generic one otherwise', async () => {
    api.get.mockImplementation(() => rejected('Date cannot be in the future'));
    mount();
    expect(await screen.findByText('Date cannot be in the future')).toBeInTheDocument();
    expect(screen.queryByText('All entries')).not.toBeInTheDocument();
  });

  it('ignores a slow older response that arrives after a newer one', async () => {
    mount();
    await screen.findByText('All entries');
    const pending = [];
    api.get.mockImplementation((url, { params }) => new Promise((r) => { pending.push({ params, r }); }));
    fireEvent.change(screen.getByLabelText('Added by:'), { target: { value: '5' } });
    await waitFor(() => expect(pending).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('Added by:'), { target: { value: '1' } });
    await waitFor(() => expect(pending).toHaveLength(2));
    const only = (n) => ({ data: report({ totals: { credit_given: n, recovered: 0, entries: n }, rows: [report().rows[0]], pagination: { total: n, page: 1, limit: 25, totalPages: 1 } }) });
    pending[1].r(only(7)); // the newer request answers first
    await waitFor(() => expect(screen.getByText('Credit given', { selector: 'p.text-sm' }).nextSibling).toHaveTextContent('₹7.00'));
    pending[0].r(only(2)); // the older one arrives late and must be ignored
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.getByText('Credit given', { selector: 'p.text-sm' }).nextSibling).toHaveTextContent('₹7.00');
  });
});

describe('CustomerCreditReport — salesperson mode', () => {
  const mineRows = () => report().rows.map((r) => ({ ...r, created_by: 5, created_by_name: 'priya' }));
  const mountMine = () => render(<CustomerCreditReport endpoint="/api/sales-credit/report" salesperson />);

  it('reads the salesperson endpoint over the month so far, ending today', async () => {
    const { container } = mountMine();
    await screen.findByText('All entries');
    expect(api.get).toHaveBeenCalledWith('/api/sales-credit/report', { params: { from: '2026-10-01', to: '2026-10-16', page: 1, limit: 25 } });
    const [from, to] = dateInputs(container);
    expect(from).toHaveValue('2026-10-01');
    expect(to).toHaveValue('2026-10-16');
    expect(to).toHaveAttribute('max', '2026-10-16');
  });

  it('has no "Added by" filter or column and says the entries are theirs', async () => {
    api.get.mockImplementation(() => resolved(report({ rows: mineRows(), filter_options: undefined })));
    mountMine();
    await screen.findByText('All entries');
    expect(screen.queryByLabelText('Added by:')).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Added by' })).not.toBeInTheDocument();
    expect(screen.queryByText('priya')).not.toBeInTheDocument();
    expect(screen.getByText('Your entries')).toBeInTheDocument();
    expect(lastParams()).not.toHaveProperty('created_by');
  });

  it('shows what they gave and what they recovered for the month', async () => {
    mountMine();
    await screen.findByText('All entries');
    const card = (label) => screen.getByText(label, { selector: 'p.text-sm' }).nextSibling;
    expect(card('Credit given')).toHaveTextContent('₹380.00');
    expect(card('Recovered')).toHaveTextContent('₹120.00');
  });

  it('reloads when the range changes, keeping the salesperson endpoint', async () => {
    const { container } = mountMine();
    await screen.findByText('All entries');
    fireEvent.change(dateInputs(container)[0], { target: { value: '2026-09-15' } });
    await waitFor(() => expect(lastParams()).toMatchObject({ from: '2026-09-15', to: '2026-10-16', page: 1 }));
    expect(api.get.mock.calls.at(-1)[0]).toBe('/api/sales-credit/report');
  });

  it('says so when they recorded nothing in the period', async () => {
    api.get.mockImplementation(() => resolved(report({ rows: [], totals: { credit_given: 0, recovered: 0, entries: 0 }, pagination: { total: 0, page: 1, limit: 25, totalPages: 1 } })));
    mountMine();
    expect(await screen.findByText('No credit given or payments received by you in this period.')).toBeInTheDocument();
  });
});

describe('CustomerCreditReport — per-salesperson summary (admin)', () => {
  const summary = () => within(screen.getByRole('table', { name: 'Credit by salesperson' }));

  it('lists each salesperson with credit, recovered, percent recovered and balance', async () => {
    api.get.mockImplementation(() => resolved(report({
      by_person: [
        { user_id: 1, name: 'admin', credit_given: 0, recovered: 50, entries: 1 },
        { user_id: 5, name: 'priya', credit_given: 800, recovered: 200, entries: 3 },
      ],
    })));
    mount();
    await screen.findByText('All entries');
    const rows = summary().getAllByRole('row');
    expect(rows).toHaveLength(4); // heading, two people, total
    expect(within(rows[1]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['admin', '₹0.00', '₹50.00', '—', '−₹50.00']); // no credit: no percentage
    expect(within(rows[2]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['priya', '₹800.00', '₹200.00', '25%', '₹600.00']); // 200 / 800
  });

  it('shows the table with a total row for everyone, and only the cards for one person', async () => {
    mount();
    await screen.findByText('All entries');
    const card = () => screen.queryByText('Balance', { selector: 'p.text-sm' });
    const total = summary().getByRole('rowheader', { name: 'Total' }).closest('tr');
    expect(within(total).getAllByRole('cell').map((c) => c.textContent)).toEqual(['₹380.00', '₹120.00', '32%', '₹260.00']); // 120 / 380
    expect(card()).not.toBeInTheDocument();

    fireEvent.click(summary().getByRole('button', { name: 'priya' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ created_by: '5', page: 1 }));
    expect(screen.getByLabelText('Added by:')).toHaveValue('5');
    await waitFor(() => expect(card()).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'priya' })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Credit by salesperson' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '← Show everyone' }));
    await waitFor(() => expect(lastParams()).not.toHaveProperty('created_by'));
    await screen.findByRole('table', { name: 'Credit by salesperson' });
    expect(card()).not.toBeInTheDocument();
  });

  it('is left out when the server sends no breakdown, and in salesperson mode', async () => {
    api.get.mockImplementation(() => resolved(report({ by_person: undefined })));
    const { unmount } = mount();
    await screen.findByText('All entries');
    expect(screen.queryByRole('table', { name: 'Credit by salesperson' })).not.toBeInTheDocument();
    unmount();
    api.get.mockImplementation(() => resolved(report()));
    render(<CustomerCreditReport endpoint="/api/sales-credit/report" salesperson />);
    await screen.findByText('All entries');
    expect(screen.queryByRole('table', { name: 'Credit by salesperson' })).not.toBeInTheDocument();
  });
});
