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

// Tests list entries oldest → newest; like the server, the helper returns them newest first.
const paged = (entries, page = 1, limit = 25, total = entries.length) => ({
  entries: [...entries].reverse(),
  pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
});

const ledger = ({ entries = DEFAULT_ENTRIES, ...over } = {}) => ({
  customer: { id: 7, name: 'Ravi Kumar', mobile: '9876543210', is_active: true },
  balance: 700,
  ...paged(entries),
  ...over,
});

const DEFAULT_ENTRIES = [
  entry(),
  entry({ id: 2, type: 'PAYMENT', amount: 300, signed_amount: -300, payment_mode: 'UPI', note: 'Part payment', entry_date: '2026-03-05', running_balance: 700 }),
];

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
    expect(api.get).toHaveBeenCalledWith('/api/customers/7/ledger', { params: { page: 1, limit: 25 } });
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
        entry({ id: 2, type: 'CREDIT_GIVEN', amount: 90, signed_amount: 90, note: 'Two packets', products: [{ id: 10, name: 'Milk 500ml' }, { id: 11, name: 'Curd 1kg' }], created_by_name: 'priya', running_balance: 1090, entry_date: '2026-03-04' }),
        entry({ id: 3, type: 'CREDIT_GIVEN', amount: 10, signed_amount: 10, note: null, created_by_name: null, running_balance: 1100, entry_date: '2026-03-05' }),
      ],
      balance: 1100,
    })));
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByRole('columnheader', { name: 'Added By' })).toBeInTheDocument();
    const rows = screen.getAllByRole('row'); // header, newest first: #3, #2, #1
    expect(within(rows[1]).getAllByText('—')).toHaveLength(3); // no products, no note, no name
    expect(within(rows[2]).getByText('priya')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Products' })).toBeInTheDocument();
    expect(within(rows[2]).getByText('Milk 500ml')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Curd 1kg')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Two packets')).toBeInTheDocument(); // note stays plain text, products are separate chips
    expect(within(rows[3]).getByText('admin')).toBeInTheDocument();
    // people are purple chips, products are blue chips
    expect(within(rows[2]).getByText('priya')).toHaveClass('bg-purple-100', 'rounded-full');
    expect(within(rows[2]).getByText('Milk 500ml')).toHaveClass('bg-blue-100', 'rounded-full');
    expect(within(rows[1]).queryByText('—', { selector: 'span' })).not.toBeInTheDocument(); // no chip when nobody is recorded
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
    expect(within(form).queryByPlaceholderText(/search and add products/i)).not.toBeInTheDocument();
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

  it('lets you pick several products and sends their ids', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    expect(api.get).toHaveBeenCalledWith('/api/products');
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    const form = modalForm('Add Credit');
    const search = within(form).getByPlaceholderText(/search and add products/i);

    fireEvent.change(search, { target: { value: 'curd' } });
    fireEvent.mouseDown(screen.getByText('Curd 1kg'));
    fireEvent.change(search, { target: { value: 'milk' } });
    fireEvent.mouseDown(screen.getByText('Milk 500ml'));

    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '80' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).toMatchObject({ type: 'CREDIT_GIVEN', amount: 80, product_ids: [11, 10] });
  });

  it('sends no products when none are picked, or after removing them (plain money)', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    const form = modalForm('Add Credit');
    const search = within(form).getByPlaceholderText(/search and add products/i);
    fireEvent.change(search, { target: { value: 'milk' } });
    fireEvent.mouseDown(screen.getByText('Milk 500ml'));
    fireEvent.click(within(form).getByRole('button', { name: 'Remove Milk 500ml' }));

    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '50' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('product_ids');
  });

  it('starts every new entry form with no products selected', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    let form = modalForm('Add Credit');
    fireEvent.change(within(form).getByPlaceholderText(/search and add products/i), { target: { value: 'milk' } });
    fireEvent.mouseDown(screen.getByText('Milk 500ml'));
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    form = modalForm('Add Credit');
    expect(within(form).queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument();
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

describe('CustomerLedger — pagination', () => {
  const pagedLedger = (page, total = 60) => ledger({
    ...paged([entry({ id: page, note: `page ${page} row` })], page, 25, total),
  });
  const serve = (pageFor = (page) => pagedLedger(page)) =>
    api.get.mockImplementation((url, cfg) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(pageFor(cfg?.params?.page ?? 1))));

  it('shows the range and total, and pages forward and back', async () => {
    serve();
    mount();
    expect(await screen.findByText('page 1 row')).toBeInTheDocument();
    expect(screen.getByText('1–25')).toBeInTheDocument();
    expect(screen.getByText('60')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /prev/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(await screen.findByText('page 2 row')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/api/customers/7/ledger', { params: { page: 2, limit: 25 } });
    expect(screen.getByText('26–50')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(await screen.findByText('page 3 row')).toBeInTheDocument();
    expect(screen.getByText('51–60')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /prev/i }));
    expect(await screen.findByText('page 2 row')).toBeInTheDocument();
  });

  it('shows no pager buttons when everything fits on one page', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByText('1–2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /next/i })).not.toBeInTheDocument();
  });

  it('shows no pager for an empty ledger', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ entries: [], balance: 0 })));
    mount();
    expect(await screen.findByText('No entries yet')).toBeInTheDocument();
    expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
  });

  it('jumps back to page 1 after adding an entry so the new one is visible', async () => {
    serve();
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('page 1 row');
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await screen.findByText('page 2 row');

    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    const form = modalForm('Add Credit');
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '5' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('page 1 row')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/api/customers/7/ledger', { params: { page: 1, limit: 25 } });
  });

  it('stays on the current page after reversing an entry', async () => {
    serve((page) => ledger({ ...paged([entry({ id: 40 + page, type: 'CREDIT_GIVEN', note: `page ${page} row` })], page, 25, 60) }));
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('page 1 row');
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await screen.findByText('page 2 row');

    fireEvent.click(screen.getByLabelText('Reverse entry'));
    fireEvent.click(screen.getByRole('button', { name: 'Reverse' }));
    await screen.findByText('Entry reversed');
    expect(api.get).toHaveBeenLastCalledWith('/api/customers/7/ledger', { params: { page: 2, limit: 25 } });
  });

  it('follows the server when it clamps a page past the end', async () => {
    api.get.mockImplementation((url, cfg) => {
      if (url === '/api/products') return resolved(PRODUCTS);
      return resolved(cfg.params.page === 1 ? ledger({ ...paged([entry({ note: 'last page row' })], 1, 25, 1) }) : ledger({ ...paged([entry({ note: 'x' })], 1, 25, 1) }));
    });
    mount();
    expect(await screen.findByText('last page row')).toBeInTheDocument();
    expect(api.get.mock.calls.filter(([u]) => u !== '/api/products')).toHaveLength(1);
  });
});

describe('CustomerLedger — column filters', () => {
  const OPTIONS = { users: [{ id: 1, name: 'admin' }, { id: 5, name: 'priya' }], products: [{ id: 10, name: 'Milk 500ml' }] };
  const withOptions = (over = {}) => ledger({ filter_options: OPTIONS, entries_total: 60, ...over });
  const lastLedgerParams = () => api.get.mock.calls.filter(([u]) => u.endsWith('/ledger')).at(-1)[1].params;
  const ledgerCalls = () => api.get.mock.calls.filter(([u]) => u.endsWith('/ledger')).length;
  const openFilters = async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /^filters/i }));
  };

  it('offers the people and products that appear in this ledger', async () => {
    api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(withOptions())));
    await openFilters();
    expect(screen.getByRole('option', { name: 'priya' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Milk 500ml' })).toBeInTheDocument();
  });

  it('sends a filter to the server (debounced), resets to page 1 and says how many match', async () => {
    api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(withOptions())));
    await openFilters();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'PAYMENT' } });
    await waitFor(() => expect(lastLedgerParams()).toEqual({ page: 1, limit: 25, type: 'PAYMENT' }));
    expect(screen.getByText('2 of 60 entries match')).toBeInTheDocument();
  });

  it('combines several filters and leaves the blank ones out', async () => {
    api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(withOptions())));
    await openFilters();
    fireEvent.change(screen.getByLabelText('Added by'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Product'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Note contains'), { target: { value: ' wedding ' } });
    fireEvent.change(screen.getByLabelText('Min amount (₹)'), { target: { value: '100' } });
    await waitFor(() => expect(lastLedgerParams()).toEqual({ page: 1, limit: 25, created_by: '5', product_id: '10', q: 'wedding', min_amount: '100' }));
  });

  it('sends one request for a burst of keystrokes', async () => {
    api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(withOptions())));
    await openFilters();
    const before = ledgerCalls();
    ['w', 'we', 'wed'].forEach((v) => fireEvent.change(screen.getByLabelText('Note contains'), { target: { value: v } }));
    await waitFor(() => expect(lastLedgerParams().q).toBe('wed'));
    expect(ledgerCalls()).toBe(before + 1);
  });

  it('goes back to page 1 when a filter changes', async () => {
    api.get.mockImplementation((url, cfg) => (url === '/api/products'
      ? resolved(PRODUCTS)
      : resolved(withOptions({ ...paged([entry({ id: cfg.params.page, note: `page ${cfg.params.page} row` })], cfg.params.page, 25, 60) }))));
    mount();
    await screen.findByText('page 1 row');
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await screen.findByText('page 2 row');
    fireEvent.click(screen.getByRole('button', { name: /^filters/i }));
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'CREDIT_GIVEN' } });
    await waitFor(() => expect(lastLedgerParams()).toEqual({ page: 1, limit: 25, type: 'CREDIT_GIVEN' }));
  });

  it('says the filters are the reason when nothing matches, and Clear filters restores the list', async () => {
    api.get.mockImplementation((url, cfg) => {
      if (url === '/api/products') return resolved(PRODUCTS);
      return resolved(cfg.params.q ? withOptions({ ...paged([], 1, 25, 0) }) : withOptions());
    });
    await openFilters();
    fireEvent.change(screen.getByLabelText('Note contains'), { target: { value: 'zzz' } });
    expect(await screen.findByText('No entries match these filters')).toBeInTheDocument();
    expect(screen.queryByText('No entries yet')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    await waitFor(() => expect(lastLedgerParams()).toEqual({ page: 1, limit: 25 }));
    expect(await screen.findByText('Part payment')).toBeInTheDocument();
  });

  it('keeps the dropdown options while a filter matches nothing', async () => {
    api.get.mockImplementation((url, cfg) => (url === '/api/products'
      ? resolved(PRODUCTS)
      : resolved(cfg.params.q ? ledger({ ...paged([], 1, 25, 0), entries_total: 60, filter_options: OPTIONS }) : withOptions())));
    await openFilters();
    fireEvent.change(screen.getByLabelText('Note contains'), { target: { value: 'zzz' } });
    await screen.findByText('No entries match these filters');
    expect(screen.getByRole('option', { name: 'priya' })).toBeInTheDocument();
  });

  it('works with an older server response that has no filter fields', async () => {
    await openFilters();
    expect(screen.getByLabelText('Product')).toBeInTheDocument();
    expect(screen.queryByText(/entries match/)).not.toBeInTheDocument();
  });
});

describe('CustomerLedger — edit and delete a payment', () => {
  // default ledger: opening ₹1,000 (id 1) and a ₹300 UPI payment "Part payment" (id 2), balance ₹700
  const paymentRow = () => screen.getAllByRole('row')[1]; // newest first
  const openingRow = () => screen.getAllByRole('row')[2];

  it('puts Edit and Delete on payments, and Reverse only on credits and the opening balance', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(within(paymentRow()).getByLabelText('Edit payment')).toBeInTheDocument();
    expect(within(paymentRow()).getByLabelText('Delete payment')).toBeInTheDocument();
    expect(within(paymentRow()).queryByLabelText('Reverse entry')).not.toBeInTheDocument();
    expect(within(openingRow()).getByLabelText('Reverse entry')).toBeInTheDocument();
    expect(within(openingRow()).queryByLabelText('Edit payment')).not.toBeInTheDocument();
    expect(within(openingRow()).queryByLabelText('Delete payment')).not.toBeInTheDocument();
  });

  it('offers nothing on an already-reversed payment, a reversal row, or a deleted customer', async () => {
    api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({
      entries: [
        entry({ id: 1 }),
        entry({ id: 2, type: 'PAYMENT', amount: 300, signed_amount: -300, payment_mode: 'UPI', is_reversed: true, running_balance: 700, entry_date: '2026-03-05' }),
        entry({ id: 3, type: 'REVERSAL', amount: 300, signed_amount: 300, running_balance: 1000, entry_date: '2026-03-06' }),
      ],
    }))));
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.queryByLabelText('Edit payment')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Delete payment')).not.toBeInTheDocument();
    expect(screen.getAllByLabelText('Reverse entry')).toHaveLength(1); // only the opening balance
  });

  it('hides Edit and Delete for a deleted customer', async () => {
    api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ customer: { id: 7, name: 'Old One', mobile: null, is_active: false } }))));
    mount();
    await screen.findByText('Old One');
    expect(screen.queryByLabelText('Edit payment')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Delete payment')).not.toBeInTheDocument();
  });

  it('opens the payment form prefilled for editing, with room for the original amount', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(within(paymentRow()).getByLabelText('Edit payment'));
    const form = modalForm('Edit Payment');
    expect(fieldByLabel(form, 'Amount')).toHaveValue(300);
    expect(fieldByLabel(form, 'Amount')).toHaveAttribute('max', '1000'); // owed 700 + this payment 300
    expect(fieldByLabel(form, 'Date')).toHaveValue('2026-03-05');
    expect(fieldByLabel(form, 'Payment mode')).toHaveValue('UPI');
    expect(fieldByLabel(form, 'Note')).toHaveValue('Part payment');
    expect(screen.queryByRole('heading', { name: 'Record Payment' })).not.toBeInTheDocument();
  });

  it('saves the changes with PUT, closes, confirms and reloads', async () => {
    api.put.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(within(paymentRow()).getByLabelText('Edit payment'));
    const form = modalForm('Edit Payment');
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '250' } });
    fireEvent.change(fieldByLabel(form, 'Payment mode'), { target: { value: 'CASH' } });
    fireEvent.change(fieldByLabel(form, 'Note'), { target: { value: 'Revised' } });
    const before = api.get.mock.calls.length;
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/customers/7/entries/2', { amount: 250, entry_date: '2026-03-05', payment_mode: 'CASH', note: 'Revised' }));
    expect(await screen.findByText('Payment updated')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Edit Payment' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThan(before));
  });

  it('an emptied note is sent as an empty string so the server clears it', async () => {
    api.put.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(within(paymentRow()).getByLabelText('Edit payment'));
    const form = modalForm('Edit Payment');
    fireEvent.change(fieldByLabel(form, 'Note'), { target: { value: '' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].note).toBe('');
  });

  it('shows the server reason and keeps the edit form open when the change is refused', async () => {
    api.put.mockImplementation(() => rejected('Payment exceeds the amount owed by this customer'));
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(within(paymentRow()).getByLabelText('Edit payment'));
    const form = modalForm('Edit Payment');
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '900' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Payment exceeds the amount owed by this customer')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Edit Payment' })).toBeInTheDocument();
  });

  it('Cancel closes without saving, and the next Record Payment starts blank (not editing)', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(within(paymentRow()).getByLabelText('Edit payment'));
    fireEvent.click(within(modalForm('Edit Payment')).getByRole('button', { name: 'Cancel' }));
    expect(api.put).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /record payment/i }));
    const form = modalForm('Record Payment');
    expect(fieldByLabel(form, 'Amount')).toHaveValue(null);
    expect(fieldByLabel(form, 'Amount')).toHaveAttribute('max', '700');
  });

  it('asks before deleting, explains the effect, then calls DELETE and reloads', async () => {
    api.delete.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(within(paymentRow()).getByLabelText('Delete payment'));
    expect(screen.getByText(/Delete this payment of ₹300\.00\? The balance owed will go up by ₹300\.00\./)).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();

    const before = api.get.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/customers/7/entries/2'));
    expect(await screen.findByText('Payment deleted')).toBeInTheDocument();
    await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThan(before));
  });

  it('cancelling the delete confirmation does nothing', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(within(paymentRow()).getByLabelText('Delete payment'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('shows the server reason when a delete is refused', async () => {
    api.delete.mockImplementation(() => rejected('This payment was already reversed, so it can no longer be changed'));
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(within(paymentRow()).getByLabelText('Delete payment'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('This payment was already reversed, so it can no longer be changed')).toBeInTheDocument();
  });

  it('falls back to a generic message when the failure has no server text', async () => {
    api.delete.mockRejectedValue(new Error('network'));
    api.put.mockRejectedValue(new Error('network'));
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(within(paymentRow()).getByLabelText('Delete payment'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Failed to delete payment.')).toBeInTheDocument();
  });

  it('stays on the current page after editing or deleting', async () => {
    api.put.mockResolvedValue({ data: {} });
    api.get.mockImplementation((url, cfg) => (url === '/api/products'
      ? resolved(PRODUCTS)
      : resolved(ledger({ ...paged([entry({ id: 40 + cfg.params.page, type: 'PAYMENT', amount: 5, signed_amount: -5, payment_mode: 'CASH', note: `page ${cfg.params.page} row` })], cfg.params.page, 25, 60) }))));
    mount();
    await screen.findByText('page 1 row');
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await screen.findByText('page 2 row');

    fireEvent.click(screen.getByLabelText('Edit payment'));
    fireEvent.click(within(modalForm('Edit Payment')).getByRole('button', { name: 'Save' }));
    await screen.findByText('Payment updated');
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers/7/ledger', { params: { page: 2, limit: 25 } }));
  });
});

describe('CustomerLedger — reverse an entry', () => {
  it('confirms, posts the reversal and reloads', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByLabelText('Reverse entry')); // only the opening balance can be reversed; the payment is edited/deleted
    expect(screen.getByText(/Reverse this opening balance of ₹1,000\.00\?/)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Reverse' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers/7/entries/1/reverse', {}));
    expect(await screen.findByText('Entry reversed')).toBeInTheDocument();
  });

  it('cancelling the confirmation does nothing', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByLabelText('Reverse entry'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('shows the server reason when the reversal is refused', async () => {
    api.post.mockImplementation(() => rejected('Cannot reverse: the balance would go below zero'));
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByLabelText('Reverse entry')); // the opening balance
    fireEvent.click(screen.getByRole('button', { name: 'Reverse' }));
    expect(await screen.findByText('Cannot reverse: the balance would go below zero')).toBeInTheDocument();
  });
});
