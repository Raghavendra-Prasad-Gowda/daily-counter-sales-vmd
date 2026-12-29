/**
 * CustomerStatementReport tests — one customer's statement between two dates.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: CustomerStatementReport } = await import('./CustomerStatementReport');

const CUSTOMERS = {
  customers: [{ id: 2, name: 'B Bhanu', is_active: true }, { id: 1, name: 'A Anil', is_active: true }, { id: 3, name: 'Old Co', is_active: false }],
  pagination: { total: 3, page: 1, limit: 100, totalPages: 1 },
};
const STATEMENT = {
  customer: { id: 1, name: 'A Anil', mobile: '9000000001', is_active: true },
  from: '2026-10-16', to: '2026-10-16', opening_balance: 500, closing_balance: 450,
  totals: { credit_given: 50, received: 100, entries: 2 },
  entries: [
    { id: 1, type: 'PAYMENT', amount: 100, signed_amount: -100, payment_mode: 'UPI', note: null, products: [], entry_date: '2026-10-16', running_balance: 400 },
    { id: 2, type: 'CREDIT_GIVEN', amount: 50, signed_amount: 50, payment_mode: null, note: 'wedding', products: [{ id: 10, name: 'Milk', unit: 'Packets', quantity: 8 }], entry_date: '2026-10-16', running_balance: 450 },
  ],
};

const route = (url) => {
  if (url === '/api/customers') return resolved(CUSTOMERS);
  if (url === '/api/customers/1/statement') return resolved(STATEMENT);
  return rejected('unexpected ' + url);
};
const pick = async (id) => {
  render(<CustomerStatementReport />);
  await screen.findByRole('option', { name: 'A Anil' });
  fireEvent.change(screen.getByLabelText('Customer:'), { target: { value: String(id) } });
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-16T08:00:00+05:30'));
  api.get.mockImplementation((url) => route(url));
});
afterEach(() => vi.useRealTimers());

describe('CustomerStatementReport', () => {
  it('asks for a customer first and lists customers by name, marking deleted ones', async () => {
    render(<CustomerStatementReport />);
    expect(screen.getByText('Select a customer to see their statement.')).toBeInTheDocument();
    await screen.findByRole('option', { name: 'A Anil' });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Select a customer…', 'A Anil', 'B Bhanu', 'Old Co (deleted)']);
    expect(api.get).toHaveBeenCalledWith('/api/customers', { params: { include_inactive: true, limit: 100, page: 1 } });
    expect(api.get).not.toHaveBeenCalledWith('/api/customers/1/statement', expect.anything());
  });

  it('shows brought-forward, each entry with its running balance, and the closing balance', async () => {
    await pick(1);
    expect(await screen.findByText('Statement — A Anil')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/customers/1/statement', { params: { from: '2026-10-16', to: '2026-10-16' } });
    expect(screen.getByText('Balance brought forward')).toBeInTheDocument();
    expect(screen.getByText('Closing balance', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getByText('Payment received · UPI')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Milk' }).nextSibling).toHaveTextContent('8 Packets');
    expect(screen.getByText('wedding')).toBeInTheDocument();
    expect(screen.queryByRole('cell', { name: 'Credit given' })).not.toBeInTheDocument();
    expect(screen.getAllByText('₹450.00').length).toBeGreaterThan(0);
  });

  it('names the type of a credit that has no products or note', async () => {
    api.get.mockImplementation((url) => (url === '/api/customers/1/statement'
      ? resolved({ ...STATEMENT, entries: [{ ...STATEMENT.entries[1], note: null, products: [] }] }) : route(url)));
    await pick(1);
    expect(await screen.findByRole('cell', { name: 'Credit given' })).toBeInTheDocument();
  });

  it('refetches when the range changes', async () => {
    const { container } = render(<CustomerStatementReport />);
    await screen.findByRole('option', { name: 'A Anil' });
    fireEvent.change(screen.getByLabelText('Customer:'), { target: { value: '1' } });
    await screen.findByText('Statement — A Anil');
    fireEvent.change(container.querySelectorAll('input[type="date"]')[0], { target: { value: '2026-10-10' } });
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers/1/statement', { params: { from: '2026-10-10', to: '2026-10-16' } }));
  });

  it('says so when the period has no entries', async () => {
    api.get.mockImplementation((url) => (url === '/api/customers/1/statement' ? resolved({ ...STATEMENT, entries: [], totals: { credit_given: 0, received: 0, entries: 0 }, closing_balance: 500 }) : route(url)));
    await pick(1);
    expect(await screen.findByText('No entries in this period.')).toBeInTheDocument();
  });

  it('prints from the Print button', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await pick(1);
    fireEvent.click(await screen.findByRole('button', { name: /Print/ }));
    expect(print).toHaveBeenCalled();
    print.mockRestore();
  });

  it('shows the server error when the statement fails', async () => {
    api.get.mockImplementation((url) => (url === '/api/customers/1/statement' ? rejected('Customer not found') : route(url)));
    await pick(1);
    expect(await screen.findByText('Customer not found')).toBeInTheDocument();
  });

  it('shows an error when the customer list fails', async () => {
    api.get.mockImplementation(() => rejected('boom'));
    render(<CustomerStatementReport />);
    expect(await screen.findByText('boom')).toBeInTheDocument();
  });
});
