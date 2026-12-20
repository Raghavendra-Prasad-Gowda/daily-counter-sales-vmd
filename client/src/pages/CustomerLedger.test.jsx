/**
 * CustomerLedger page tests — balance, history, payments, credit, reversal.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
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
  { id: 10, name: 'Milk 500ml', unit: 'Packets' },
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
  it('shows the app loading spinner in the history while fetching, with no "Loading…" title', async () => {
    let finish;
    api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : new Promise((r) => { finish = () => r({ data: ledger() }); })));
    mount();
    expect(screen.getByRole('status')).toHaveTextContent('Loading ledger…');
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    finish();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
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

  it('greys out old reversed entries and their reversal rows, and offers Edit/Delete only on live entries', async () => {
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
    expect(screen.getAllByLabelText('Edit entry')).toHaveLength(1); // only the live credit
    expect(screen.getAllByLabelText('Delete entry')).toHaveLength(1);
    expect(screen.queryByLabelText(/reverse/i)).not.toBeInTheDocument();
  });
});

describe('CustomerLedger — deleted customer', () => {
  it('is read-only: badge shown, no add / edit / delete actions', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ customer: { id: 7, name: 'Old One', mobile: null, is_active: false }, balance: 0 })));
    mount();
    expect(await screen.findByText('Deleted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /record payment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add credit/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Edit entry')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Delete entry')).not.toBeInTheDocument();
  });
});

describe('CustomerLedger — record payment', () => {
  const open = async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /record payment/i }));
    return modalForm('Record Payment');
  };

  it('is available even when nothing is owed: whatever is collected is an advance, and says so', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ balance: 0 })));
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByRole('button', { name: /record payment/i })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /record payment/i }));
    const form = modalForm('Record Payment');
    expect(screen.getByText('Nothing is owed. Anything collected is kept as an advance.')).toBeInTheDocument();
    expect(within(form).queryByRole('button', { name: /full amount/i })).not.toBeInTheDocument(); // nothing to fill in

    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '300' } });
    expect(within(form).getByText('Nothing is owed. The whole ₹300.00 will be saved as advance.')).toBeInTheDocument();
    expect(within(form).queryByRole('checkbox')).not.toBeInTheDocument(); // no option to tick: it simply becomes an advance
    expect(within(form).getByRole('button', { name: 'Save' })).toBeEnabled();
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers/7/entries', expect.objectContaining({ type: 'PAYMENT', amount: 300, allow_excess: true })));
  });

  it('shows what is owed, does not cap the amount (any excess becomes an advance) and defaults the date to today (India)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-03T20:00:00Z')); // already 4 April in India
    const form = await open();
    expect(screen.getByText('Currently owed: ₹700.00')).toBeInTheDocument();
    expect(fieldByLabel(form, 'Amount')).not.toHaveAttribute('max');
    expect(fieldByLabel(form, 'Date')).toHaveValue('2026-04-04');
    expect(fieldByLabel(form, 'Date')).toHaveAttribute('max', '2026-04-04');
    expect(fieldByLabel(form, 'Payment mode')).toHaveValue('CASH');
  });

  it('the Full amount button overwrites a partly typed amount and keeps pence', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ balance: 1234.5 })));
    const form = await open();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '50' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Full amount ₹1,234.50' }));
    expect(fieldByLabel(form, 'Amount')).toHaveValue(1234.5);
  });

  it('has 50% and 75% buttons that fill in that share of what is owed (₹700 → 350 / 525)', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await open();
    fireEvent.click(within(form).getByRole('button', { name: '50%' }));
    expect(fieldByLabel(form, 'Amount')).toHaveValue(350);
    fireEvent.click(within(form).getByRole('button', { name: '75%' }));
    expect(fieldByLabel(form, 'Amount')).toHaveValue(525);
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).toMatchObject({ type: 'PAYMENT', amount: 525 });
  });

  it('shows no 50% / 75% buttons on an Add Credit form', async () => {
    render(<MemoryRouter initialEntries={['/customers/7']}><Routes><Route path="/customers/:id" element={<CustomerLedger />} /></Routes></MemoryRouter>);
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    expect(screen.queryByRole('button', { name: '50%' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '75%' })).not.toBeInTheDocument();
  });

  it('omits an empty note', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await open();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '10' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].note).toBeUndefined();
  });

  it('the notice follows the amount and goes away at exactly what is owed', async () => {
    const form = await open();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '1000' } });
    expect(within(form).getByText(/The extra ₹300\.00 will be saved as advance/)).toBeInTheDocument();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '1100' } }); // 400 extra
    expect(within(form).getByText(/The extra ₹400\.00 will be saved as advance/)).toBeInTheDocument();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '700' } }); // exactly what is owed: no extra at all
    expect(within(form).queryByText(/saved as advance/i)).not.toBeInTheDocument();
  });

  it('paying exactly what is owed (or less) never sends allow_excess', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await open();
    fireEvent.click(within(form).getByRole('button', { name: 'Full amount ₹700.00' }));
    expect(within(form).queryByText(/is more than the/i)).not.toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('allow_excess');
  });

  it('shows the server reason when it still refuses (e.g. a backdated date that overdraws an earlier day)', async () => {
    api.post.mockImplementation(() => rejected('Payment exceeds the amount owed by this customer'));
    const form = await open();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '100' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Payment exceeds the amount owed by this customer')).toBeInTheDocument();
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

  it('shows the quantity and unit on the product chip in the history', async () => {
    api.get.mockImplementation((url) => resolved(url === '/api/products' ? PRODUCTS : ledger({
      entries: [entry({ id: 2, type: 'CREDIT_GIVEN', amount: 90, signed_amount: 90, note: 'x', products: [{ id: 10, name: 'Milk 500ml', unit: 'Packets', quantity: 4 }, { id: 11, name: 'Curd 1kg', unit: null, quantity: 1.5 }, { id: 12, name: 'Paneer', unit: 'kg', quantity: null }], running_balance: 90 })],
    })));
    mount();
    await screen.findByText('Ravi Kumar');
    const cell = within(screen.getAllByRole('row')[1]);
    expect(cell.getByText('× 4 Packets')).toBeInTheDocument();
    expect(cell.getByText('× 1.5')).toBeInTheDocument(); // no unit on the product
    expect(cell.getByText('Paneer')).toBeInTheDocument(); // older entry: no quantity shown
    expect(cell.queryByText(/× .* kg/)).not.toBeInTheDocument();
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
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('products');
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

describe('CustomerLedger — one scrolling table (no pages)', () => {
  const many = Array.from({ length: 230 }, (_, i) => entry({ id: i + 1, note: `row ${i + 1}` }));
  const serveMany = () => api.get.mockImplementation((url, cfg) => {
    if (url === '/api/products') return resolved(PRODUCTS);
    const { page = 1, limit = 25 } = cfg.params;
    return resolved(ledger({ ...paged(many.slice().reverse().slice((page - 1) * limit, page * limit), page, limit, many.length) , entries: many.slice().reverse().slice((page - 1) * limit, page * limit) }));
  });
  const ledgerPages = () => api.get.mock.calls.filter(([u]) => /ledger$/.test(u)).map(([, c]) => c.params.page);

  it('has no pager: every entry is in one scrolling table, read 100 at a time', async () => {
    serveMany();
    mount();
    expect(await screen.findByText('row 1')).toBeInTheDocument();
    expect(screen.getByText('row 230')).toBeInTheDocument();
    expect(ledgerPages()).toEqual([1, 2, 3]);
    expect(screen.getAllByRole('row')).toHaveLength(231); // header + 230 entries
    expect(screen.getByLabelText('Ledger entries')).toHaveClass('overflow-auto');
    expect(screen.queryByRole('button', { name: /next/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /prev/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
  });

  it('keeps the column headings in view while the table scrolls', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getAllByRole('columnheader')[0].closest('thead')).toHaveClass('sticky');
  });

  it('shows the server message when a later page fails to load', async () => {
    api.get.mockImplementation((url, cfg) => {
      if (url === '/api/products') return resolved(PRODUCTS);
      return cfg.params.page === 2 ? rejected('Could not load more entries', 500) : resolved(ledger({ ...paged(many.slice(0, 100), 1, 100, 230) }));
    });
    mount();
    expect(await screen.findByText('Could not load more entries')).toBeInTheDocument();
  });

  it('shows no entries message for an empty ledger', async () => {
    api.get.mockImplementation((url) => url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ entries: [], balance: 0 })));
    mount();
    expect(await screen.findByText('No entries yet')).toBeInTheDocument();
  });

  it('reloads the whole ledger after adding an entry so the new one shows', async () => {
    serveMany();
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('row 230');
    api.get.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    const form = modalForm('Add Credit');
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '5' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await screen.findByText('Credit recorded');
    await waitFor(() => expect(ledgerPages()).toEqual([1, 2, 3]));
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

  it('sends one request for a burst of keystrokes', async () => {
    api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(withOptions())));
    await openFilters();
    const before = ledgerCalls();
    ['w', 'we', 'wed'].forEach((v) => fireEvent.change(screen.getByLabelText('Note contains'), { target: { value: v } }));
    await waitFor(() => expect(lastLedgerParams().q).toBe('wed'));
    expect(ledgerCalls()).toBe(before + 1);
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

describe('CustomerLedger — edit and delete entries', () => {
  // default ledger: opening ₹1,000 (id 1) and a ₹300 UPI payment "Part payment" (id 2), balance ₹700
  const CREDIT = entry({ id: 3, type: 'CREDIT_GIVEN', amount: 90, signed_amount: 90, note: 'Two packets', products: [{ id: 10, name: 'Milk 500ml' }, { id: 12, name: 'Old Curd' }], running_balance: 790, entry_date: '2026-03-07' });
  const withCredit = () => api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ entries: [...DEFAULT_ENTRIES, CREDIT] }))));
  const rows = () => screen.getAllByRole('row'); // [0] header, then newest first
  const row = (text) => rows().find((r) => within(r).queryByText(text));
  const editIn = (r) => within(r).getByLabelText('Edit entry');
  const deleteIn = (r) => within(r).getByLabelText('Delete entry');

  it('puts the same Edit and Delete icons on every live row — payment, credit and opening balance — and no Reverse', async () => {
    withCredit();
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getAllByLabelText('Edit entry')).toHaveLength(3);
    expect(screen.getAllByLabelText('Delete entry')).toHaveLength(3);
    for (const r of rows().slice(1)) {
      expect(within(r).getByLabelText('Edit entry')).toBeInTheDocument();
      expect(within(r).getByLabelText('Delete entry')).toBeInTheDocument();
    }
    expect(screen.queryByLabelText(/reverse/i)).not.toBeInTheDocument();
  });

  it('offers nothing on an old reversed entry, a reversal row, or for a deleted customer', async () => {
    api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({
      entries: [
        entry({ id: 1 }),
        entry({ id: 2, type: 'PAYMENT', amount: 300, signed_amount: -300, payment_mode: 'UPI', is_reversed: true, running_balance: 700, entry_date: '2026-03-05' }),
        entry({ id: 3, type: 'REVERSAL', amount: 300, signed_amount: 300, running_balance: 1000, entry_date: '2026-03-06' }),
      ],
    }))));
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getAllByLabelText('Edit entry')).toHaveLength(1); // only the live opening balance
    expect(screen.getAllByLabelText('Delete entry')).toHaveLength(1);
  });

  it('hides Edit and Delete for a deleted customer', async () => {
    api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : resolved(ledger({ customer: { id: 7, name: 'Old One', mobile: null, is_active: false } }))));
    mount();
    await screen.findByText('Old One');
    expect(screen.queryByLabelText('Edit entry')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Delete entry')).not.toBeInTheDocument();
  });

  // ── editing a payment ──
  it('edits a payment: form prefilled, room for its own amount, no product field', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(editIn(row('Part payment')));
    const form = modalForm('Edit Payment');
    expect(fieldByLabel(form, 'Amount')).toHaveValue(300);
    expect(fieldByLabel(form, 'Amount')).not.toHaveAttribute('max');
    fireEvent.click(within(form).getByRole('button', { name: 'Full amount ₹1,000.00' })); // editing: the most it can be
    expect(fieldByLabel(form, 'Amount')).toHaveValue(1000);
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '300' } });
    expect(fieldByLabel(form, 'Date')).toHaveValue('2026-03-05');
    expect(fieldByLabel(form, 'Payment mode')).toHaveValue('UPI');
    expect(fieldByLabel(form, 'Note')).toHaveValue('Part payment');
    expect(within(form).queryByPlaceholderText(/search and add products/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Record Payment' })).not.toBeInTheDocument();
  });

  // ── editing a credit ──
  it('edits a credit: prefilled with its products (even a switched-off one), no payment mode, no balance cap', async () => {
    withCredit();
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(editIn(row('Two packets')));
    const form = modalForm('Edit Credit');
    expect(fieldByLabel(form, 'Amount')).toHaveValue(90);
    expect(fieldByLabel(form, 'Amount')).not.toHaveAttribute('max');
    expect(within(form).queryByText('Payment mode')).not.toBeInTheDocument();
    expect(within(form).queryByText(/currently owed/i)).not.toBeInTheDocument();
    expect(within(form).getByText('Milk 500ml')).toBeInTheDocument();
    expect(within(form).getByText('Old Curd')).toBeInTheDocument(); // not in the active list, but already on the entry
  });

  it('prefills the saved quantities when editing and sends changed ones', async () => {
    api.put.mockResolvedValue({ data: {} });
    api.get.mockImplementation((url) => resolved(url === '/api/products' ? PRODUCTS : ledger({
      entries: [entry(), entry({ ...CREDIT, products: [{ id: 10, name: 'Milk 500ml', unit: 'Packets', quantity: 4 }, { id: 12, name: 'Old Curd', unit: 'cup', quantity: null }] })],
    })));
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(editIn(row('Two packets')));
    const form = modalForm('Edit Credit');
    expect(within(form).getByLabelText('Quantity of Milk 500ml')).toHaveValue(4);
    expect(within(form).getByLabelText('Quantity of Old Curd')).toHaveValue(null); // blank
    fireEvent.change(within(form).getByLabelText('Quantity of Milk 500ml'), { target: { value: '6' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].products).toEqual([{ product_id: 10, quantity: 6 }, { product_id: 12 }]);
  });

  it('clearing all products sends an empty list so the server clears them', async () => {
    api.put.mockResolvedValue({ data: {} });
    withCredit();
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(editIn(row('Two packets')));
    const form = modalForm('Edit Credit');
    fireEvent.click(within(form).getByRole('button', { name: 'Remove Milk 500ml' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Remove Old Curd' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].products).toEqual([]);
  });

  // ── editing the opening balance ──
  it('edits the opening balance with the same form', async () => {
    api.put.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(editIn(rows()[2])); // oldest = the opening balance
    const form = modalForm('Edit Opening Balance');
    expect(fieldByLabel(form, 'Amount')).toHaveValue(1000);
    expect(within(form).queryByText('Payment mode')).not.toBeInTheDocument();
    expect(within(form).queryByRole('button', { name: /full amount/i })).not.toBeInTheDocument(); // payments only
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '1200' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/customers/7/entries/1', { amount: 1200, entry_date: '2026-03-01', note: 'Opening balance', products: [] }));
    expect(await screen.findByText('Opening Balance updated')).toBeInTheDocument();
  });

  it('an emptied note is sent as an empty string so the server clears it', async () => {
    api.put.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(editIn(row('Part payment')));
    const form = modalForm('Edit Payment');
    fireEvent.change(fieldByLabel(form, 'Note'), { target: { value: '' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].note).toBe('');
  });

  it('shows the server reason and keeps the edit form open when the change is refused', async () => {
    api.put.mockImplementation(() => rejected('This change would leave a payment larger than the amount owed at that date. Adjust or delete that payment first.'));
    withCredit();
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(editIn(row('Two packets')));
    const form = modalForm('Edit Credit');
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '1' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/payment larger than the amount owed/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Edit Credit' })).toBeInTheDocument();
  });

  it('Cancel closes without saving, and the next Record Payment starts blank (not editing)', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(editIn(row('Part payment')));
    fireEvent.click(within(modalForm('Edit Payment')).getByRole('button', { name: 'Cancel' }));
    expect(api.put).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /record payment/i }));
    const form = modalForm('Record Payment');
    expect(fieldByLabel(form, 'Amount')).toHaveValue(null);
    expect(screen.getByText('Currently owed: ₹700.00')).toBeInTheDocument();
  });

  it('after editing a credit, the next Add Credit starts with no products', async () => {
    withCredit();
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(editIn(row('Two packets')));
    fireEvent.click(within(modalForm('Edit Credit')).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /add credit/i }));
    expect(within(modalForm('Add Credit')).queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument();
  });

  // ── deleting ──

  it('deleting a credit or the opening balance says the balance goes down', async () => {
    withCredit();
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(deleteIn(row('Two packets')));
    expect(screen.getByText(/Delete this credit given of ₹90\.00\? The balance owed will go down by ₹90\.00\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(deleteIn(rows().at(-1))); // the opening balance
    expect(screen.getByText(/Delete this opening balance of ₹1,000\.00\? The balance owed will go down by ₹1,000\.00\./)).toBeInTheDocument();
  });

  it('cancelling the delete confirmation does nothing', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(deleteIn(row('Part payment')));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('falls back to a generic message when a failure has no server text', async () => {
    api.delete.mockRejectedValue(new Error('network'));
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(deleteIn(row('Part payment')));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Failed to delete entry.')).toBeInTheDocument();
  });

  it('reloads the whole ledger after editing or deleting', async () => {
    api.put.mockResolvedValue({ data: {} });
    api.delete.mockResolvedValue({ data: {} });
    api.get.mockImplementation((url, cfg) => (url === '/api/products'
      ? resolved(PRODUCTS)
      : resolved(ledger({ ...paged([entry({ id: 40 + cfg.params.page, type: 'PAYMENT', amount: 5, signed_amount: -5, payment_mode: 'CASH', note: `page ${cfg.params.page} row` })], cfg.params.page, 100, 250) }))));
    mount();
    await screen.findByText('page 3 row');
    const ledgerPages = () => api.get.mock.calls.filter(([u]) => /ledger$/.test(u)).map(([, c]) => c.params.page);

    api.get.mockClear();
    fireEvent.click(screen.getAllByLabelText('Edit entry')[0]);
    fireEvent.click(within(modalForm('Edit Payment')).getByRole('button', { name: 'Save' }));
    await screen.findByText('Payment updated');
    await waitFor(() => expect(ledgerPages()).toEqual([1, 2, 3]));

    api.get.mockClear();
    fireEvent.click(screen.getAllByLabelText('Delete entry')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await screen.findByText('Entry deleted');
    await waitFor(() => expect(ledgerPages()).toEqual([1, 2, 3]));
  });
});

describe('CustomerLedger — advance (excess amount)', () => {
  // Credit 1000, then a payment of 1500: the customer holds an advance of 500.
  const ADVANCE = {
    balance: -500,
    entries: [
      entry({ id: 1, type: 'CREDIT_GIVEN', amount: 1000, signed_amount: 1000, note: 'Milk', entry_date: '2026-03-01', running_balance: 1000 }),
      entry({ id: 2, type: 'PAYMENT', amount: 1500, signed_amount: -1500, payment_mode: 'CASH', note: 'Paid ahead', entry_date: '2026-03-05', running_balance: -500 }),
    ],
  };
  const serve = () => api.get.mockImplementation((url) => resolved(url === '/api/products' ? PRODUCTS : ledger(ADVANCE)));
  const row = (text) => screen.getAllByRole('row').find((r) => within(r).queryByText(text));

  it('colours balances: red when owed, green when settled', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByText('Balance owed').nextElementSibling).toHaveClass('text-red-600');
    api.get.mockImplementation((url) => resolved(url === '/api/products' ? PRODUCTS : ledger({ balance: 0 })));
    cleanup();
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByText('Balance owed').nextElementSibling).toHaveClass('text-green-600');
  });

  it('editing only the note of a payment that already holds an advance announces nothing and sends no allow_excess', async () => {
    serve();
    api.put.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(within(row('Paid ahead')).getByLabelText('Edit entry'));
    const form = modalForm('Edit Payment');
    expect(within(form).queryByText(/saved as advance/i)).not.toBeInTheDocument();
    fireEvent.change(fieldByLabel(form, 'Note'), { target: { value: 'Paid ahead for March' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1]).toMatchObject({ amount: 1500, note: 'Paid ahead for March' });
    expect(api.put.mock.calls[0][1]).not.toHaveProperty('allow_excess');
  });
});
