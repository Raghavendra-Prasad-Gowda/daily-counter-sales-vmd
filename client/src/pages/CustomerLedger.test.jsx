/**
 * CustomerLedger page tests — balance, history, payments, credit, reversal.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected, fieldByLabel } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: CustomerLedger } = await import('./CustomerLedger');

const entry = (over) => ({
  id: 1, type: 'OPENING', amount: 1000, signed_amount: 1000, payment_mode: null, note: 'Opening balance',
  entry_date: '2026-03-01', is_reversed: false, running_balance: 1000, ...over,
});

const ledger = (over = {}) => ({
  customer: { id: 7, name: 'Ravi Kumar', mobile: '9876543210', is_active: true },
  balance: 700,
  entries: [
    entry(),
    entry({ id: 2, type: 'PAYMENT', amount: 300, signed_amount: -300, payment_mode: 'UPI', note: 'Part payment', entry_date: '2026-03-05', running_balance: 700 }),
  ],
  ...over,
});

const PRODUCTS = [
  { id: 10, name: 'Milk 500ml', unit: 'pkt' },
  { id: 11, name: 'Curd 1kg', unit: 'cup' },
];

const mount = () =>
  render(
    <MemoryRouter initialEntries={['/customers/7']}>
      <Routes><Route path="/customers/:id" element={<CustomerLedger />} /><Route path="/customers" element={<div>customer list</div>} /></Routes>
    </MemoryRouter>
  );

const modalForm = (title) => screen.getByRole('heading', { name: title }).parentElement.querySelector('form');

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation((url) => resolved(url === '/api/products' ? PRODUCTS : ledger()));
});
afterEach(() => vi.useRealTimers());

describe('CustomerLedger — display', () => {
  it('shows the customer, their balance and the history newest-first with running balances', async () => {
    mount();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/customers/7/ledger');
    expect(screen.getByText('9876543210')).toBeInTheDocument();
    expect(screen.getAllByText('₹700.00').length).toBeGreaterThanOrEqual(2); // header + running balance
    const rows = screen.getAllByRole('row');
    expect(within(rows[1]).getByText('Payment received')).toBeInTheDocument(); // newest first
    expect(within(rows[1]).getByText('(UPI)')).toBeInTheDocument();
    expect(within(rows[1]).getByText('−₹300.00')).toBeInTheDocument();
    expect(within(rows[2]).getAllByText('Opening balance')).toHaveLength(2); // type label + note
    expect(within(rows[2]).getByText('+₹1,000.00')).toBeInTheDocument();
    expect(within(rows[1]).getByText('05 Mar 2026')).toBeInTheDocument();
  });

  it('shows who added each entry and the product a credit was for', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({
      entries: [
        entry({ id: 1, created_by_name: 'admin' }),
        entry({ id: 2, type: 'CREDIT_GIVEN', amount: 90, signed_amount: 90, note: 'Two packets', product_name: 'Milk 500ml', created_by_name: 'priya', running_balance: 1090, entry_date: '2026-03-04' }),
        entry({ id: 3, type: 'CREDIT_GIVEN', amount: 10, signed_amount: 10, note: null, created_by_name: null, running_balance: 1100, entry_date: '2026-03-05' }),
      ],
      balance: 1100,
    })));
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByRole('columnheader', { name: 'Added By' })).toBeInTheDocument();
    const rows = screen.getAllByRole('row'); // header, newest first: #3, #2, #1
    expect(within(rows[1]).getAllByText('—').length).toBeGreaterThanOrEqual(1); // no name, no note
    expect(within(rows[2]).getByText('priya')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Milk 500ml')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Two packets')).toBeInTheDocument();
    expect(within(rows[3]).getByText('admin')).toBeInTheDocument();
  });

  it('has a link back to the customer list', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByRole('link', { name: /back to customers/i })).toHaveAttribute('href', '/customers');
  });

  it('shows an empty state with no entries', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ entries: [], balance: 0 })));
    mount();
    expect(await screen.findByText('No entries yet')).toBeInTheDocument();
  });

  it('shows an error if the ledger cannot be loaded', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : rejected('Customer not found', 404));
    mount();
    expect(await screen.findByText('Customer not found')).toBeInTheDocument();
  });

  it('greys out reversed entries and their reversal rows, and offers Reverse only on live entries', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({
      entries: [
        entry({ id: 1, is_reversed: true }),
        entry({ id: 2, type: 'REVERSAL', amount: 1000, signed_amount: -1000, note: 'Reversal of entry #1', running_balance: 0, entry_date: '2026-03-02' }),
        entry({ id: 3, type: 'CREDIT_GIVEN', amount: 400, signed_amount: 400, note: 'Goods', running_balance: 400, entry_date: '2026-03-03' }),
      ],
      balance: 400,
    })));
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByText('Reversed')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Reverse entry')).toHaveLength(1);
  });
});

describe('CustomerLedger — deleted customer', () => {
  it('is read-only: badge shown, no add / reverse actions', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ customer: { id: 7, name: 'Old One', mobile: null, is_active: false }, balance: 0 })));
    mount();
    expect(await screen.findByText('Deleted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /record payment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add credit/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Reverse entry')).not.toBeInTheDocument();
  });
});

describe('CustomerLedger — record payment', () => {
  const open = async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /record payment/i }));
    return modalForm('Record Payment');
  };

  it('is disabled when nothing is owed', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ balance: 0 })));
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByRole('button', { name: /record payment/i })).toBeDisabled();
  });

  it('shows what is owed, caps the amount at the balance and defaults the date to today (India)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-03T20:00:00Z')); // already 4 April in India
    const form = await open();
    expect(screen.getByText('Currently owed: ₹700.00')).toBeInTheDocument();
    expect(fieldByLabel(form, 'Amount')).toHaveAttribute('max', '700');
    expect(fieldByLabel(form, 'Date')).toHaveValue('2026-04-04');
    expect(fieldByLabel(form, 'Date')).toHaveAttribute('max', '2026-04-04');
    expect(fieldByLabel(form, 'Payment mode')).toHaveValue('CASH');
  });

  it('posts amount, date, mode and note, then reloads and confirms', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await open();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '250.75' } });
    fireEvent.change(fieldByLabel(form, 'Date'), { target: { value: '2026-03-20' } });
    fireEvent.change(fieldByLabel(form, 'Payment mode'), { target: { value: 'BANK' } });
    fireEvent.change(fieldByLabel(form, 'Note'), { target: { value: 'cheque 123' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers/7/entries', {
      type: 'PAYMENT', amount: 250.75, entry_date: '2026-03-20', note: 'cheque 123', payment_mode: 'BANK',
    }));
    expect(await screen.findByText('Payment recorded')).toBeInTheDocument();
    expect(screen.queryByText('Currently owed: ₹700.00')).not.toBeInTheDocument();
    expect(api.get.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('omits an empty note', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await open();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '10' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].note).toBeUndefined();
  });

  it('the browser blocks a payment above the amount owed (no request is sent)', async () => {
    const form = await open();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '9999' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(api.post).not.toHaveBeenCalled();
    expect(fieldByLabel(form, 'Amount')).toBeInvalid();
  });

  it('shows the server error and keeps the form open (e.g. someone else just recorded a payment)', async () => {
    api.post.mockImplementation(() => rejected('Payment exceeds the amount owed by this customer'));
    const form = await open();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '100' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Payment exceeds the amount owed by this customer')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Record Payment' })).toBeInTheDocument();
  });

  it('has no product field for a payment', async () => {
    const form = await open();
    expect(within(form).queryByPlaceholderText(/search product/i)).not.toBeInTheDocument();
  });

  it('Cancel closes without saving', async () => {
    const form = await open();
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Currently owed: ₹700.00')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('CustomerLedger — add credit', () => {
  it('has no payment-mode field and posts a CREDIT_GIVEN entry', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    const form = modalForm('Add Credit');
    expect(within(form).queryByText('Payment mode')).not.toBeInTheDocument();
    expect(fieldByLabel(form, 'Amount')).not.toHaveAttribute('max');

    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '500' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const [, payload] = api.post.mock.calls[0];
    expect(payload).toMatchObject({ type: 'CREDIT_GIVEN', amount: 500 });
    expect(payload).not.toHaveProperty('payment_mode');
    expect(await screen.findByText('Credit recorded')).toBeInTheDocument();
  });

  it('lets you search and pick a product, and sends its id', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    expect(api.get).toHaveBeenCalledWith('/api/products');
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    const form = modalForm('Add Credit');
    const search = within(form).getByPlaceholderText(/search product/i);

    fireEvent.focus(search);
    expect(screen.getByText('Milk 500ml')).toBeInTheDocument();
    expect(screen.getByText('Curd 1kg')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'curd' } });
    expect(screen.queryByText('Milk 500ml')).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText('Curd 1kg'));
    expect(search).toHaveValue('Curd 1kg');

    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '80' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).toMatchObject({ type: 'CREDIT_GIVEN', amount: 80, product_id: 11 });
  });

  it('shows a no-match message and clearing the product sends none', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    const form = modalForm('Add Credit');
    const search = within(form).getByPlaceholderText(/search product/i);

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No matching products')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'milk' } });
    fireEvent.mouseDown(screen.getByText('Milk 500ml'));
    fireEvent.click(within(form).getByRole('button', { name: 'Clear product' }));
    expect(search).toHaveValue('');

    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '50' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('product_id');
  });

  it('typing after picking a product drops the selection (no stale product id)', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    const form = modalForm('Add Credit');
    const search = within(form).getByPlaceholderText(/search product/i);
    fireEvent.change(search, { target: { value: 'milk' } });
    fireEvent.mouseDown(screen.getByText('Milk 500ml'));
    fireEvent.change(search, { target: { value: 'Milk 5' } });

    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '10' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('product_id');
  });

  it('uses a multi-line note box that allows 2000 characters', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    const note = fieldByLabel(modalForm('Add Credit'), 'Note');
    expect(note.tagName).toBe('TEXTAREA');
    expect(note).toHaveAttribute('maxlength', '2000');
    expect(Number(note.getAttribute('rows'))).toBeGreaterThanOrEqual(4);
  });

  it('can add credit even when the balance is zero', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ balance: 0 })));
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByRole('button', { name: /add credit/i })).toBeEnabled();
  });
});

describe('CustomerLedger — reverse an entry', () => {
  it('confirms, posts the reversal and reloads', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getAllByLabelText('Reverse entry')[0]); // newest = the payment
    expect(screen.getByText(/Reverse this payment received of ₹300\.00\?/)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Reverse' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers/7/entries/2/reverse', {}));
    expect(await screen.findByText('Entry reversed')).toBeInTheDocument();
  });

  it('cancelling the confirmation does nothing', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getAllByLabelText('Reverse entry')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('shows the server reason when the reversal is refused', async () => {
    api.post.mockImplementation(() => rejected('Cannot reverse: the balance would go below zero'));
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getAllByLabelText('Reverse entry')[1]); // the opening balance
    fireEvent.click(screen.getByRole('button', { name: 'Reverse' }));
    expect(await screen.findByText('Cannot reverse: the balance would go below zero')).toBeInTheDocument();
  });
});
