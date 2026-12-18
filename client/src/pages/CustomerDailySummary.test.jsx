/**
 * CustomerDailySummary page tests — per-customer credit given / recovered / owed for one day.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: CustomerDailySummary } = await import('./CustomerDailySummary');

const TODAY = '2026-10-16';

const summary = (over = {}) => ({
  date: TODAY,
  rows: [
    { customer_id: 2, name: 'A Anil', mobile: '9000000001', credit_given: 320, recovered: 200, balance_owed: 620 },
    { customer_id: 1, name: 'B Bhanu', mobile: null, credit_given: 0, recovered: 150, balance_owed: 0 },
  ],
  totals: { credit_given: 320, recovered: 350, balance_owed: 620 },
  total_outstanding: 1570,
  ...over,
});

const mount = () => render(<MemoryRouter><CustomerDailySummary /></MemoryRouter>);
const lastDate = () => api.get.mock.calls.at(-1)[1].params.date;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-16T08:00:00+05:30')); // 16 Oct in India
  api.get.mockImplementation(() => resolved(summary()));
});
afterEach(() => vi.useRealTimers());

describe('CustomerDailySummary', () => {
  it('shows a customer who paid ahead as "Adv ₹…" in purple and the advance held under the outstanding total', async () => {
    api.get.mockImplementation(() => resolved(summary({
      rows: [
        { customer_id: 3, name: 'C Chitra', mobile: null, credit_given: 100, recovered: 400, balance_owed: -300 },
        { customer_id: 2, name: 'D Devi', mobile: null, credit_given: 900, recovered: 150, balance_owed: 750 },
      ],
      totals: { credit_given: 1000, recovered: 550, balance_owed: 750, advance_held: 300 },
      total_outstanding: 750,
      total_advance: 300,
    })));
    mount();
    await screen.findByText('C Chitra');
    const rows = screen.getAllByRole('row');
    const advance = within(rows[1]).getByText('Adv ₹300.00');
    expect(advance).toHaveClass('text-purple-600');
    expect(within(rows[1]).queryByText(/-₹/)).not.toBeInTheDocument();
    expect(within(rows[2]).getByText('₹750.00', { selector: 'td' })).toHaveClass('text-red-600');
    expect(screen.getByText('Advance held ₹300.00')).toHaveClass('text-purple-600');
  });

  it('does not mention an advance when nobody holds one', async () => {
    mount();
    await screen.findByText('A Anil');
    expect(screen.queryByText(/Advance held/)).not.toBeInTheDocument();
  });

  it('links admins to the by-salesperson view', async () => {
    mount();
    await screen.findByText('A Anil');
    expect(screen.getByRole('link', { name: /View by salesperson/ })).toHaveAttribute('href', '/customers/daily-summary/salespersons');
  });

  it('loads today (India date) by default and says so', async () => {
    mount();
    expect(await screen.findByText('A Anil')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/customers/daily-summary', { params: { date: TODAY, page: 1, limit: 25 } });
    expect(screen.getByText(/Today · Friday, October 16, 2026/)).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue(TODAY);
    expect(screen.getByLabelText('Date')).toHaveAttribute('max', TODAY);
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
  });

  it('shows a table with each customer, credit given, recovered and what they owe, headed for today', async () => {
    mount();
    await screen.findByText('A Anil');
    const rows = screen.getAllByRole('row'); // header, A, B, footer
    expect(screen.getByRole('columnheader', { name: 'Credit given today' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Recovered today' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Owes till now' })).toBeInTheDocument();
    expect(within(rows[1]).getByText('A Anil')).toBeInTheDocument();
    expect(within(rows[1]).getByText('9000000001')).toBeInTheDocument();
    expect(within(rows[1]).getByText('₹320.00')).toBeInTheDocument();
    expect(within(rows[1]).getByText('₹200.00')).toBeInTheDocument();
    expect(within(rows[1]).getByText('₹620.00')).toHaveClass('text-red-600');
  });

  it('heads the columns with the chosen date for a past day', async () => {
    mount();
    await screen.findByText('A Anil');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-15' } });
    await waitFor(() => expect(lastDate()).toBe('2026-10-15'));
    expect(screen.getByRole('columnheader', { name: 'Credit given on 15 Oct 2026' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Recovered on 15 Oct 2026' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Owes till 15 Oct 2026' })).toBeInTheDocument();
    expect(screen.queryByText('Credit given today', { selector: 'th' })).not.toBeInTheDocument();
  });

  it('shows a dash for a column with nothing that day, and green for a customer who owes nothing', async () => {
    mount();
    await screen.findByText('B Bhanu');
    const row = screen.getAllByRole('row')[2];
    expect(within(row).getAllByText('—')).toHaveLength(1); // no credit given
    expect(within(row).getByText('₹150.00')).toBeInTheDocument();
    expect(within(row).getByText('₹0.00')).toHaveClass('text-green-600');
  });

  it('has summary cards and a totals row', async () => {
    mount();
    await screen.findByText('A Anil');
    expect(screen.getAllByText('Credit given today').length).toBeGreaterThanOrEqual(2); // card + column header
    expect(screen.getByText('Total outstanding (all customers)')).toBeInTheDocument();
    expect(screen.getByText('₹1,570.00')).toBeInTheDocument();
    const footer = screen.getAllByRole('row').at(-1);
    expect(within(footer).getByText('Total (2 customers)')).toBeInTheDocument();
    expect(within(footer).getByText('₹320.00')).toBeInTheDocument();
    expect(within(footer).getByText('₹350.00')).toBeInTheDocument();
    expect(within(footer).getByText('₹620.00')).toBeInTheDocument();
  });

  describe('pagination', () => {
    const paged = (page) => summary({
      rows: [summary().rows[page === 1 ? 0 : 1]],
      pagination: { total: 2, page, limit: 25, totalPages: 2 },
    });

    it('shows the pager and counts every customer in the total, not just this page', async () => {
      api.get.mockImplementation(() => resolved(paged(1)));
      mount();
      await screen.findByText('A Anil');
      expect(api.get).toHaveBeenCalledWith('/api/customers/daily-summary', { params: { date: TODAY, page: 1, limit: 25 } });
      expect(screen.getByText(/Page/)).toBeInTheDocument();
      expect(screen.getByText('Total (2 customers)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Prev/ })).toBeDisabled();
    });

    it('loads the next page and goes back to page 1 when the date changes', async () => {
      api.get.mockImplementation((url, { params }) => resolved(paged(params.page)));
      mount();
      await screen.findByText('A Anil');
      fireEvent.click(screen.getByRole('button', { name: /Next/ }));
      expect(await screen.findByText('B Bhanu')).toBeInTheDocument();
      expect(api.get.mock.calls.at(-1)[1].params.page).toBe(2);
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-14' } });
      await waitFor(() => expect(api.get.mock.calls.at(-1)[1].params).toMatchObject({ date: '2026-10-14', page: 1 }));
    });

    it('goes back to page 1 when "Today" is pressed', async () => {
      api.get.mockImplementation((url, { params }) => resolved(paged(params.page)));
      mount();
      await screen.findByText('A Anil');
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-14' } });
      await screen.findByText('A Anil');
      fireEvent.click(screen.getByRole('button', { name: /Next/ }));
      await screen.findByText('B Bhanu');
      fireEvent.click(screen.getByRole('button', { name: 'Today' }));
      await waitFor(() => expect(api.get.mock.calls.at(-1)[1].params).toMatchObject({ date: TODAY, page: 1 }));
    });

    it('adopts the page the server clamps to', async () => {
      api.get.mockImplementation((url, { params }) => resolved(paged(params.page === 1 ? 2 : params.page)));
      mount();
      expect(await screen.findByText('B Bhanu')).toBeInTheDocument();
      await waitFor(() => expect(api.get.mock.calls.at(-1)[1].params.page).toBe(2));
    });
  });

  describe('credit / recovery views', () => {
    const creditView = summary({
      view: 'credit',
      rows: [{
        customer_id: 2, name: 'A Anil', mobile: '9000000001', credit_given: 320, recovered: 200, balance_owed: 620, added_by: ['priya', 'admin'],
        products: [{ id: 10, name: 'Milk 500ml', unit: 'Packets', quantity: 5.5 }, { id: 12, name: 'Curd', unit: null, quantity: 2 }, { id: 13, name: 'Ghee', unit: 'Kg', quantity: null }],
      }],
      pagination: { total: 1, page: 1, limit: 25, totalPages: 1 },
    });
    const recoveryView = summary({
      view: 'recovery',
      rows: [{ customer_id: 1, name: 'B Bhanu', mobile: null, credit_given: 0, recovered: 150, balance_owed: 250, payment_modes: ['CASH', 'UPI', 'CHEQUE'], added_by: ['admin'] }],
      pagination: { total: 1, page: 1, limit: 25, totalPages: 1 },
    });
    const serveViews = () => api.get.mockImplementation((_url, { params }) => resolved(params.view === 'credit' ? creditView : params.view === 'recovery' ? recoveryView : summary()));
    const tabs = () => screen.getByRole('group', { name: 'Summary view' });

    it('starts on All activity without a view param', async () => {
      serveViews();
      mount();
      await screen.findByText('A Anil');
      expect(within(tabs()).getByRole('button', { name: 'All activity' })).toHaveAttribute('aria-pressed', 'true');
      expect(api.get.mock.calls.at(-1)[1].params).not.toHaveProperty('view');
    });

    it('Credit given tab asks for view=credit and shows products and who added it, without the Recovered column', async () => {
      serveViews();
      mount();
      await screen.findByText('A Anil');
      fireEvent.click(within(tabs()).getByRole('button', { name: 'Credit given' }));
      await screen.findByText('Milk 500ml × 5.5 Packets');
      expect(api.get.mock.calls.at(-1)[1].params).toEqual({ date: TODAY, page: 1, limit: 25, view: 'credit' });
      expect(screen.getByText('Curd × 2')).toBeInTheDocument();
      expect(screen.getByText('Ghee')).toBeInTheDocument(); // no quantity recorded
      expect(screen.getByText('priya')).toBeInTheDocument();
      expect(screen.getByText('admin')).toBeInTheDocument();
      expect(screen.getByRole('columnheader', { name: 'Products' })).toBeInTheDocument();
      expect(screen.getByRole('columnheader', { name: 'Added by' })).toBeInTheDocument();
      expect(screen.queryByRole('columnheader', { name: 'Recovered today' })).not.toBeInTheDocument();
      const footer = screen.getAllByRole('row').at(-1);
      expect(within(footer).getByText('₹320.00')).toBeInTheDocument();
    });

    it('Recovered tab asks for view=recovery and shows the payment modes', async () => {
      serveViews();
      mount();
      await screen.findByText('A Anil');
      fireEvent.click(within(tabs()).getByRole('button', { name: 'Recovered' }));
      await screen.findByText('B Bhanu');
      expect(api.get.mock.calls.at(-1)[1].params.view).toBe('recovery');
      expect(screen.getByText('Cash, UPI, CHEQUE')).toBeInTheDocument(); // unknown modes are shown as sent
      expect(screen.getByRole('columnheader', { name: 'Mode' })).toBeInTheDocument();
      expect(screen.queryByRole('columnheader', { name: 'Credit given today' })).not.toBeInTheDocument();
      expect(screen.queryByText('A Anil')).not.toBeInTheDocument();
    });

    it('the summary cards open the same views, and pressing the open card again goes back to All', async () => {
      serveViews();
      mount();
      await screen.findByText('A Anil');
      const card = screen.getByRole('button', { name: /Recovered today/ });
      fireEvent.click(card);
      await screen.findByText('B Bhanu');
      expect(card).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(card);
      await screen.findByText('A Anil');
      expect(api.get.mock.calls.at(-1)[1].params).not.toHaveProperty('view');
      fireEvent.click(screen.getByRole('button', { name: /Credit given today/ }));
      await screen.findByText('Milk 500ml × 5.5 Packets');
    });

    it('changing the view goes back to page 1, and an empty view says what is missing', async () => {
      api.get.mockImplementation((_url, { params }) => resolved(params.view === 'credit'
        ? summary({ rows: [], pagination: { total: 0, page: 1, limit: 25, totalPages: 1 } })
        : summary({ pagination: { total: 60, page: 1, limit: 25, totalPages: 3 } })));
      mount();
      await screen.findByText('A Anil');
      fireEvent.click(screen.getByRole('button', { name: /Next/ }));
      await waitFor(() => expect(api.get.mock.calls.at(-1)[1].params.page).toBe(2));
      fireEvent.click(within(tabs()).getByRole('button', { name: 'Credit given' }));
      expect(await screen.findByText('No credit given on this day')).toBeInTheDocument();
      expect(api.get.mock.calls.at(-1)[1].params).toMatchObject({ page: 1, view: 'credit' });
      fireEvent.click(within(tabs()).getByRole('button', { name: 'Recovered' }));
      await waitFor(() => expect(api.get.mock.calls.at(-1)[1].params.view).toBe('recovery'));
    });

    it('shows a dash when a row has no products, modes or names', async () => {
      api.get.mockImplementation((_url, { params }) => resolved(params.view
        ? summary({ rows: [{ customer_id: 2, name: 'A Anil', mobile: null, credit_given: 5, recovered: 5, balance_owed: 0 }] })
        : summary()));
      mount();
      await screen.findByText('A Anil');
      fireEvent.click(within(tabs()).getByRole('button', { name: 'Credit given' }));
      await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Products' })).toBeInTheDocument());
      expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
      fireEvent.click(within(tabs()).getByRole('button', { name: 'Recovered' }));
      await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Mode' })).toBeInTheDocument());
      expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
    });
  });

  it('says "customer" for a single row', async () => {
    api.get.mockImplementation(() => resolved(summary({ rows: [summary().rows[0]] })));
    mount();
    expect(await screen.findByText('Total (1 customer)')).toBeInTheDocument();
  });

  it('has a ledger icon per customer that opens that customer\'s ledger', async () => {
    mount();
    await screen.findByText('A Anil');
    expect(screen.getByLabelText('Open ledger for A Anil')).toHaveAttribute('href', '/customers/2');
    expect(screen.getByLabelText('Open ledger for B Bhanu')).toHaveAttribute('href', '/customers/1');
  });

  it('has a link back to the customer list', async () => {
    mount();
    await screen.findByText('A Anil');
    expect(screen.getByRole('link', { name: /back to customers/i })).toHaveAttribute('href', '/customers');
  });

  it('shows an empty state and no totals row when nobody had activity', async () => {
    api.get.mockImplementation(() => resolved(summary({ rows: [], totals: { credit_given: 0, recovered: 0, balance_owed: 0 } })));
    mount();
    expect(await screen.findByText('No credit given or payments received on this day')).toBeInTheDocument();
    expect(screen.queryByText(/^Total \(/)).not.toBeInTheDocument();
    expect(screen.getByText('₹1,570.00')).toBeInTheDocument(); // overall outstanding still shown
  });

  it('shows the loading spinner while it fetches', async () => {
    let finish;
    api.get.mockImplementation(() => new Promise((r) => { finish = () => r({ data: summary() }); }));
    mount();
    expect(screen.getByRole('status')).toBeInTheDocument();
    finish();
    expect(await screen.findByText('A Anil')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('loads another day when the date changes, and offers a way back to today', async () => {
    mount();
    await screen.findByText('A Anil');
    api.get.mockImplementation(() => resolved(summary({ date: '2026-10-14', rows: [summary().rows[1]] })));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-14' } });
    await waitFor(() => expect(lastDate()).toBe('2026-10-14'));
    await waitFor(() => expect(screen.queryByText('A Anil')).not.toBeInTheDocument());
    expect(screen.getByText(/Wednesday, October 14, 2026/)).toBeInTheDocument();
    expect(screen.queryByText(/Today ·/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(lastDate()).toBe(TODAY));
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
  });

  it('keeps the last date if the date field is cleared', async () => {
    mount();
    await screen.findByText('A Anil');
    const calls = api.get.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
    expect(screen.getByLabelText('Date')).toHaveValue(TODAY);
    expect(api.get.mock.calls.length).toBe(calls);
  });

  it('a future date (iPad Safari ignores max) becomes today with a note, and is never requested', async () => {
    mount();
    await screen.findByText('A Anil');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-14' } });
    await waitFor(() => expect(lastDate()).toBe('2026-10-14'));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-20' } });
    expect(screen.getByLabelText('Date')).toHaveValue(TODAY);
    expect(await screen.findByText("Future dates can't be selected. Showing today instead.")).toBeInTheDocument();
    await waitFor(() => expect(lastDate()).toBe(TODAY));
    expect(api.get.mock.calls.some((c) => c[1]?.params?.date === '2026-10-20')).toBe(false);
  });

  it('shows the server message and an empty table when loading fails', async () => {
    api.get.mockImplementation(() => rejected('Date cannot be in the future'));
    mount();
    expect(await screen.findByText('Date cannot be in the future')).toBeInTheDocument();
    expect(screen.getByText('No credit given or payments received on this day')).toBeInTheDocument();
  });

  it('falls back to a generic message when the failure has no server text', async () => {
    api.get.mockRejectedValue(new Error('network'));
    mount();
    expect(await screen.findByText('Failed to load the daily summary. Please try again.')).toBeInTheDocument();
  });

  it('copes with a response that lacks the optional fields', async () => {
    api.get.mockImplementation(() => resolved({ rows: [], date: TODAY }));
    mount();
    expect(await screen.findByText('No credit given or payments received on this day')).toBeInTheDocument();
    expect(screen.getAllByText('₹0.00').length).toBeGreaterThanOrEqual(3);
  });
});
