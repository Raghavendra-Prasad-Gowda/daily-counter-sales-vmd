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
  it('loads today (India date) by default and says so', async () => {
    mount();
    expect(await screen.findByText('A Anil')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/customers/daily-summary', { params: { date: TODAY } });
    expect(screen.getByText(/Today · Friday, October 16, 2026/)).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue(TODAY);
    expect(screen.getByLabelText('Date')).toHaveAttribute('max', TODAY);
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
  });

  const card = (name) => screen.getByText(name).closest('div.bg-white');

  it('shows each customer card with credit given, recovered and what they owe, labelled for today', async () => {
    mount();
    await screen.findByText('A Anil');
    const c = card('A Anil');
    expect(within(c).getByText('9000000001')).toBeInTheDocument();
    expect(within(c).getByText('Credit given today')).toBeInTheDocument();
    expect(within(c).getByText('Recovered today')).toBeInTheDocument();
    expect(within(c).getByText('Owes till now')).toBeInTheDocument();
    expect(within(c).getByText('₹320.00')).toHaveClass('text-red-600');
    expect(within(c).getByText('₹200.00')).toHaveClass('text-green-600');
    expect(within(c).getByText('₹620.00')).toHaveClass('text-red-600');
  });

  it('labels every figure with the chosen date for a past day', async () => {
    mount();
    await screen.findByText('A Anil');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-15' } });
    await waitFor(() => expect(lastDate()).toBe('2026-10-15'));
    const c = card('A Anil');
    expect(within(c).getByText('Credit given on 15 Oct 2026')).toBeInTheDocument();
    expect(within(c).getByText('Recovered on 15 Oct 2026')).toBeInTheDocument();
    expect(within(c).getByText('Owes till 15 Oct 2026')).toBeInTheDocument();
    expect(screen.queryByText('Credit given today')).not.toBeInTheDocument();
  });

  it('shows a dash for an amount with nothing that day, and green for a customer who owes nothing', async () => {
    mount();
    await screen.findByText('B Bhanu');
    const c = card('B Bhanu');
    expect(within(c).getAllByText('—')).toHaveLength(1); // no credit given
    expect(within(c).getByText('₹150.00')).toBeInTheDocument();
    expect(within(c).getByText('₹0.00')).toHaveClass('text-green-600');
  });

  it('has summary cards and a totals card', async () => {
    mount();
    await screen.findByText('A Anil');
    expect(screen.getAllByText('Credit given today').length).toBeGreaterThanOrEqual(2); // summary card + per-customer
    expect(screen.getByText('Total outstanding (all customers)')).toBeInTheDocument();
    expect(screen.getByText('₹1,570.00')).toBeInTheDocument();
    const total = screen.getByText('Total (2 customers)').closest('div.bg-slate-50');
    expect(within(total).getByText('₹320.00')).toBeInTheDocument();
    expect(within(total).getByText('₹350.00')).toBeInTheDocument();
    expect(within(total).getByText('₹620.00')).toBeInTheDocument();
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

  it('shows Loading while it fetches', async () => {
    let finish;
    api.get.mockImplementation(() => new Promise((r) => { finish = () => r({ data: summary() }); }));
    mount();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    finish();
    expect(await screen.findByText('A Anil')).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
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
