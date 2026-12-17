/**
 * CustomerCreditAggregate page tests — one day's customer credit split by salesperson (+ Admin).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: CustomerCreditAggregate } = await import('./CustomerCreditAggregate');

const TODAY = '2026-10-16';
const col = (key, name, shift, credit, recovered, customers, extra = {}) =>
  ({ key, user_id: key === 'admin' ? null : Number(key), name, shift_name: shift, is_active: true, credit_given: credit, recovered, customers, ...extra });

const data = (over = {}) => ({
  date: TODAY,
  columns: [
    col('11', 'ravi', 'Morning', 300, 0, 1),
    col('12', 'suresh', 'Midday', 0, 200, 1),
    col('14', 'old', null, 80, 0, 1, { is_active: false }),
    col('admin', 'Admin', null, 0, 50, 1),
  ],
  rows: [
    { customer_id: 2, name: 'Anil', mobile: '9000000002', credit_given: 80, recovered: 50, balance_owed: -20,
      cells: { 14: { credit_given: 80, recovered: 0, products: [], payment_modes: [] }, admin: { credit_given: 0, recovered: 50, products: [], payment_modes: ['CASH'] } } },
    { customer_id: 1, name: 'Ramesh', mobile: null, credit_given: 300, recovered: 200, balance_owed: 600,
      cells: {
        11: { credit_given: 300, recovered: 0, products: [{ id: 7, name: 'Milk', unit: 'Packet', quantity: 4 }, { id: 8, name: 'Curd', unit: null, quantity: null }], payment_modes: [] },
        12: { credit_given: 0, recovered: 200, products: [], payment_modes: ['UPI'] },
      } },
  ],
  totals: { credit_given: 380, recovered: 250, customers: 2, balance_owed: 600, advance_held: 20 },
  total_outstanding: 1500,
  total_advance: 20,
  ...over,
});

const mount = () => render(<MemoryRouter><CustomerCreditAggregate /></MemoryRouter>);
const table = () => screen.getByRole('table', { name: 'Credit by customer and salesperson' });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-16T08:00:00+05:30'));
  api.get.mockImplementation(() => resolved(data()));
});
afterEach(() => vi.useRealTimers());

describe('CustomerCreditAggregate', () => {
  it('loads today from the by-salesperson endpoint', async () => {
    mount();
    expect(screen.getByRole('status')).toBeInTheDocument();
    await screen.findByText('Ramesh');
    expect(api.get).toHaveBeenCalledWith('/api/customers/daily-summary/by-salesperson', { params: { date: TODAY } });
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
  });

  it('shows a tile per salesperson, Admin and the day total', async () => {
    mount();
    await screen.findByText('Ramesh');
    const ravi = screen.getByTestId('tile-11');
    expect(within(ravi).getByText('ravi')).toBeInTheDocument();
    expect(within(ravi).getByText('Morning')).toBeInTheDocument();
    expect(within(ravi).getByText('₹300.00')).toBeInTheDocument();
    expect(within(screen.getByTestId('tile-14')).getByText('old (inactive)')).toBeInTheDocument();
    expect(within(screen.getByTestId('tile-14')).getByText('No shift')).toBeInTheDocument();
    expect(within(screen.getByTestId('tile-admin')).getByText('Entries by admins')).toBeInTheDocument();
    const total = screen.getByTestId('tile-total');
    expect(within(total).getByText('₹380.00')).toHaveClass('text-red-600');
    expect(within(total).getByText('₹250.00')).toHaveClass('text-green-600');
    expect(within(total).getByText('2 customers')).toBeInTheDocument();
    expect(screen.getByText('₹1,500.00')).toBeInTheDocument();
    expect(screen.getByText('₹20.00', { selector: 'strong' })).toBeInTheDocument();
  });

  it('fills each customer row by salesperson with products, payment modes, totals and balance', async () => {
    mount();
    await screen.findByText('Ramesh');
    const rows = within(table()).getAllByRole('row');
    // 2 header rows, then Anil, Ramesh, then the footer
    const ramesh = rows[3];
    expect(within(ramesh).getByText('Milk × 4 Packet, Curd')).toBeInTheDocument();
    expect(within(ramesh).getByText('UPI')).toBeInTheDocument();
    expect(within(ramesh).getAllByText('₹300.00')).toHaveLength(2); // ravi cell + total
    expect(within(ramesh).getByText('₹600.00')).toHaveClass('text-red-600');
    expect(within(ramesh).getByRole('link', { name: 'Open ledger for Ramesh' })).toHaveAttribute('href', '/customers/1');
    const anil = rows[2];
    expect(within(anil).getByText('9000000002')).toBeInTheDocument();
    expect(within(anil).getByText('Cash')).toBeInTheDocument();
    expect(within(anil).getByText('Adv ₹20.00')).toHaveClass('text-purple-600');
    const foot = rows[4];
    expect(within(foot).getByText('Total (2 customers)')).toBeInTheDocument();
    expect(within(foot).getByText('₹380.00')).toBeInTheDocument();
    expect(within(foot).queryByText('₹600.00')).not.toBeInTheDocument(); // no total under Owes till
  });

  it('links back to the customer list and shows an unknown payment mode as sent', async () => {
    const rows = data().rows;
    rows[1].cells[12].payment_modes = ['UPI', 'CHEQUE'];
    api.get.mockImplementation(() => resolved(data({ rows })));
    mount();
    await screen.findByText('Ramesh');
    expect(screen.getByRole('link', { name: /Back to customers/ })).toHaveAttribute('href', '/customers');
    expect(screen.getByText('UPI, CHEQUE')).toBeInTheDocument();
  });

  it('changing the date reloads, names that day and offers Today', async () => {
    mount();
    await screen.findByText('Ramesh');
    expect(screen.getByText('Owes till now')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-15' } });
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.any(String), { params: { date: '2026-10-15' } }));
    expect(await screen.findByText('Owes till 15 Oct 2026')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } }); // cleared picker keeps the date
    expect(screen.getByLabelText('Date')).toHaveValue('2026-10-15');
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.any(String), { params: { date: TODAY } }));
  });

  it('a future date (iPad Safari ignores max) becomes today with a note, and is never requested', async () => {
    mount();
    await screen.findByText('Ramesh');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-15' } });
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers/daily-summary/by-salesperson', { params: { date: '2026-10-15' } }));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-20' } });
    expect(screen.getByLabelText('Date')).toHaveValue(TODAY);
    expect(await screen.findByText("Future dates can't be selected. Showing today instead.")).toBeInTheDocument();
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers/daily-summary/by-salesperson', { params: { date: TODAY } }));
    expect(api.get.mock.calls.some((c) => c[1]?.params?.date === '2026-10-20')).toBe(false);
  });

  it('shows an empty state on a quiet day, with zero tiles and no footer', async () => {
    api.get.mockImplementation(() => resolved(data({
      rows: [], columns: [col('11', 'ravi', 'Morning', 0, 0, 1 - 1)],
      totals: { credit_given: 0, recovered: 0, customers: 1, balance_owed: 0 }, total_advance: 0,
    })));
    mount();
    expect(await screen.findByText('No credit given or payments collected on this day')).toBeInTheDocument();
    expect(within(screen.getByTestId('tile-11')).getByText('0 customers')).toBeInTheDocument();
    expect(within(screen.getByTestId('tile-total')).getByText('1 customer')).toBeInTheDocument();
    expect(screen.queryByText(/Advance held/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Total \(/)).not.toBeInTheDocument();
  });

  it('singular customer wording in the footer and tiles', async () => {
    api.get.mockImplementation(() => resolved(data({ rows: [data().rows[1]], totals: { ...data().totals, customers: 1 } })));
    mount();
    expect(await screen.findByText('Total (1 customer)')).toBeInTheDocument();
    expect(within(screen.getByTestId('tile-11')).getByText('1 customer')).toBeInTheDocument();
  });

  it('shows the server message when loading fails, or a fallback', async () => {
    api.get.mockImplementationOnce(() => rejected('Date cannot be in the future'));
    mount();
    expect(await screen.findByText('Date cannot be in the future')).toBeInTheDocument();
    expect(screen.getByText('No credit given or payments collected on this day')).toBeInTheDocument();
    api.get.mockImplementationOnce(() => Promise.reject(new Error('network')));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-14' } });
    expect(await screen.findByText('Failed to load the aggregated credit. Please try again.')).toBeInTheDocument();
  });

  it('only the newest request updates the screen', async () => {
    let resolveOld;
    api.get.mockImplementationOnce(() => new Promise((r) => { resolveOld = r; }));
    api.get.mockImplementationOnce(() => resolved(data({ rows: [data().rows[0]] })));
    mount();
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-15' } });
    await screen.findByText('Anil');
    resolveOld({ data: data() });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText('Ramesh')).not.toBeInTheDocument();
  });

  it('a stale failure is ignored too', async () => {
    let rejectOld;
    api.get.mockImplementationOnce(() => new Promise((_, rj) => { rejectOld = rj; }));
    mount();
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-15' } });
    await screen.findByText('Ramesh');
    rejectOld({ response: { data: { message: 'old failure' } } });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText('old failure')).not.toBeInTheDocument();
    expect(screen.getByText('Ramesh')).toBeInTheDocument();
  });

  describe('search', () => {
    const body = () => within(table()).getAllByRole('rowgroup')[1];
    const search = () => screen.getByRole('searchbox', { name: 'Search customers' });

    it('filters the rows by name or mobile, without a new request; the day totals stay', async () => {
      mount();
      await screen.findByText('Ramesh');
      fireEvent.change(search(), { target: { value: '  rAm ' } });
      expect(within(body()).getByText('Ramesh')).toBeInTheDocument();
      expect(within(body()).queryByText('Anil')).not.toBeInTheDocument();
      expect(screen.getByText('1 of 2 customers match')).toBeInTheDocument();
      expect(screen.getByRole('rowheader', { name: 'Total (2 customers)' })).toBeInTheDocument(); // whole day

      fireEvent.change(search(), { target: { value: '9000000002' } }); // Anil's mobile; Ramesh has none
      expect(within(body()).getByText('Anil')).toBeInTheDocument();
      expect(within(body()).queryByText('Ramesh')).not.toBeInTheDocument();
      expect(api.get).toHaveBeenCalledTimes(1);
    });

    it('shows a no-match message and clears with the X button', async () => {
      mount();
      await screen.findByText('Ramesh');
      fireEvent.change(search(), { target: { value: 'zz' } });
      expect(screen.getByText('No customer matches “zz”')).toBeInTheDocument();
      expect(screen.getByText('0 of 2 customers match')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
      expect(search()).toHaveValue('');
      expect(within(body()).getByText('Anil')).toBeInTheDocument();
      expect(within(body()).getByText('Ramesh')).toBeInTheDocument();
      expect(screen.queryByText(/customers match/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
    });

    it('keeps the search when the date changes', async () => {
      mount();
      await screen.findByText('Ramesh');
      fireEvent.change(search(), { target: { value: 'anil' } });
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-15' } });
      await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
      await screen.findByText('1 of 2 customers match');
      expect(within(body()).queryByText('Ramesh')).not.toBeInTheDocument();
    });
  });

  it('a long day scrolls inside the table card with headings and totals kept in view', async () => {
    mount();
    await screen.findByText('Ramesh');
    expect(screen.getByTestId('aggregate-scroll')).toHaveClass('overflow-auto', 'max-h-[70vh]');
    const [head, , foot] = within(table()).getAllByRole('rowgroup');
    expect(head).toHaveClass('sticky', 'top-0');
    expect(foot).toHaveClass('sticky', 'bottom-0');
  });
});
