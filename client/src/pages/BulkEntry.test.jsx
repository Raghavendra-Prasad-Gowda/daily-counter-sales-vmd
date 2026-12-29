/**
 * BulkEntry page tests — add customers, type credit or recovery amounts, review and save them together.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { shift: { id: 2 } } }) }));

const { default: BulkEntry } = await import('./BulkEntry');
const { getIndiaDate } = await import('../utils/dateUtils');
const TODAY = getIndiaDate();

const CUSTOMERS = [
  { id: 1, name: 'Ganesh', mobile: '9000000001', balance: 1200 },
  { id: 2, name: 'Lakshmi', mobile: null, balance: 3400 },
  { id: 3, name: 'Ravi', mobile: null, balance: 0 },
];
const PRODUCTS = [{ id: 10, name: 'Milk', unit: 'Packets' }, { id: 11, name: 'Curd', unit: 'Packets' }, { id: 12, name: 'Ghee', unit: null }];
let dayLock;

beforeEach(() => {
  vi.clearAllMocks();
  dayLock = { is_locked: false };
  api.get.mockImplementation((url) => {
    if (url === '/api/products') return resolved(PRODUCTS);
    if (url.endsWith('/customers')) return resolved({ customers: CUSTOMERS, pagination: {} });
    if (url.startsWith('/api/inventory/lock/shift-lock/')) return resolved([]);
    if (url.startsWith('/api/inventory/lock/')) return resolved(dayLock);
    return rejected('unexpected ' + url);
  });
  api.post.mockImplementation(() => resolved({ entries: [] }));
});

const mount = (props = { salesperson: true }) => render(<MemoryRouter><BulkEntry {...props} /></MemoryRouter>);
const add = async (...names) => {
  for (const name of names) {
    fireEvent.change(screen.getByLabelText('Search customer to add'), { target: { value: name } });
    fireEvent.click(await within(screen.getByRole('list', { name: 'Customers to add' })).findByRole('button', { name: new RegExp(name) }));
  }
};
const type = (name, value) => fireEvent.change(screen.getByLabelText(`Amount for ${name}`), { target: { value } });
const review = () => screen.getByRole('button', { name: 'Review' });
const save = () => { fireEvent.click(review()); fireEvent.click(screen.getByRole('button', { name: /Save all/ })); };
const total = () => screen.getByTestId('bulk-total');

describe('BulkEntry — choosing customers', () => {
  it('starts empty, searches by name or mobile, and offers each customer once', async () => {
    mount();
    expect(screen.getByText('Search above and tap a customer to add them.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search customer to add'), { target: { value: '9000000001' } });
    const found = () => screen.getByRole('list', { name: 'Customers to add' });
    fireEvent.click(await within(found()).findByRole('button', { name: /Ganesh/ }));
    expect(screen.getByLabelText('Amount for Ganesh')).toBeInTheDocument();
    // Adding empties the box, closes the list and keeps the box ready.
    expect(screen.getByLabelText('Search customer to add')).toHaveValue('');
    expect(screen.getByLabelText('Search customer to add')).toHaveFocus();
    expect(screen.queryByRole('list', { name: 'Customers to add' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search customer to add'), { target: { value: 'ganesh' } });
    expect(within(found()).queryByRole('button', { name: /Ganesh/ })).not.toBeInTheDocument();
  });

  it('lists no customer until something is typed', async () => {
    mount();
    fireEvent.focus(screen.getByLabelText('Search customer to add'));
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByRole('list', { name: 'Customers to add' })).not.toBeInTheDocument();
  });

  it('cannot be reviewed while a customer has no amount; removing them unblocks it', async () => {
    mount();
    expect(review()).toBeDisabled();
    await add('Ganesh', 'Ravi');
    type('Ganesh', '450');
    expect(screen.getByText('1 without an amount. Enter it or remove the customer.')).toBeInTheDocument();
    expect(review()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ravi' }));
    expect(review()).toBeEnabled();
  });

  it('moves to the next amount on Enter', async () => {
    mount();
    await add('Ganesh', 'Ravi');
    const first = screen.getByLabelText('Amount for Ganesh');
    first.focus();
    fireEvent.keyDown(first, { key: 'Enter' });
    expect(screen.getByLabelText('Amount for Ravi')).toHaveFocus();
    fireEvent.keyDown(screen.getByLabelText('Amount for Ravi'), { key: 'Enter' });
    expect(document.body).toHaveFocus();
  });

  it('keeps only digits and two decimals in an amount', async () => {
    mount();
    await add('Ganesh');
    type('Ganesh', '-12a.345');
    expect(screen.getByLabelText('Amount for Ganesh')).toHaveValue('12.34');
  });
});

describe('BulkEntry — credit with items', () => {
  it('sends amounts, products, quantities and notes to the salesperson endpoint', async () => {
    mount();
    await add('Ganesh', 'Lakshmi');
    type('Ganesh', '450');
    fireEvent.click(within(screen.getByRole('listitem', { name: 'Lakshmi' })).getByRole('button', { name: '+ Items' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Items for Lakshmi' }));
    expect(sheet.queryByRole('button', { name: /^Add / })).not.toBeInTheDocument(); // nothing is listed until searched
    ['Milk', 'Curd', 'Ghee'].forEach((p) => {
      fireEvent.change(sheet.getByLabelText('Search product to add'), { target: { value: p.toLowerCase() } });
      fireEvent.click(sheet.getByRole('button', { name: `Add ${p}` }));
      expect(sheet.getByLabelText('Search product to add')).toHaveValue('');
    });
    fireEvent.click(sheet.getByRole('button', { name: 'More Milk' }));
    fireEvent.click(sheet.getByRole('button', { name: 'More Curd' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Less Curd' }));
    fireEvent.change(sheet.getByLabelText('Quantity of Ghee'), { target: { value: '' } });
    fireEvent.change(sheet.getByLabelText('Note'), { target: { value: ' wedding ' } });
    fireEvent.change(sheet.getByLabelText(/Amount/), { target: { value: '1000' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: '3 items' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Milk × 2, Curd × 1 +1 more' })).toBeInTheDocument();
    expect(total()).toHaveTextContent('₹1,450.00');
    save();
    expect(await screen.findByText('2 credits saved')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith('/api/sales-credit/entries/bulk', {
      type: 'CREDIT_GIVEN', entry_date: TODAY, entries: [
        { customer_id: 1, amount: 450 },
        { customer_id: 2, amount: 1000, note: 'wedding', products: [{ product_id: 10, quantity: 2 }, { product_id: 11, quantity: 1 }, { product_id: 12 }] },
      ],
    });
  });

  it('keeps the panel inside the area the keyboard leaves visible', async () => {
    const viewport = Object.assign(new EventTarget(), { height: 900, offsetTop: 0 });
    vi.stubGlobal('visualViewport', viewport);
    mount();
    await add('Ganesh');
    fireEvent.click(screen.getByRole('button', { name: '+ Items' }));
    const box = screen.getByRole('dialog').parentElement;
    expect(box).toHaveStyle({ height: '900px' });
    viewport.height = 480;
    act(() => { viewport.dispatchEvent(new Event('resize')); });
    expect(box).toHaveStyle({ height: '480px' });
    vi.unstubAllGlobals();
  });

  it('lists a product only while it is searched and not yet added', async () => {
    mount();
    await add('Ganesh');
    fireEvent.click(screen.getByRole('button', { name: '+ Items' }));
    const search = screen.getByLabelText('Search product to add');
    const find = (value) => fireEvent.change(search, { target: { value } });
    expect(screen.getByText('Search above and tap a product to add it.')).toBeInTheDocument();

    find('milk');
    fireEvent.click(screen.getByRole('button', { name: 'Add Milk' }));
    expect(search).toHaveFocus();
    find('milk');
    expect(screen.getByText('No more products match.')).toBeInTheDocument(); // already added
    fireEvent.click(screen.getByRole('button', { name: 'Less Milk' })); // below 1 takes it off
    fireEvent.click(screen.getByRole('button', { name: 'Add Milk' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Milk' }));
    expect(screen.getByText('Search above and tap a product to add it.')).toBeInTheDocument();
    find('zzz');
    expect(screen.getByText('No more products match.')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('BulkEntry — recovery', () => {
  const toRecovery = () => fireEvent.click(screen.getByRole('button', { name: 'Recovery' }));

  it('fills the full amount, takes a mode per customer and marks the excess as advance', async () => {
    mount({ salesperson: false });
    toRecovery();
    await add('Ganesh', 'Lakshmi', 'Ravi');
    expect(screen.queryByRole('button', { name: 'Full amount for Ravi' })).not.toBeInTheDocument(); // owes nothing
    fireEvent.click(screen.getByRole('button', { name: 'Full amount for Ganesh' }));
    type('Lakshmi', '4000');
    type('Ravi', '50');
    fireEvent.click(within(screen.getByRole('group', { name: 'Payment mode for Lakshmi' })).getByRole('button', { name: 'UPI' }));
    expect(screen.getByRole('listitem', { name: 'Lakshmi' })).toHaveTextContent('Adv ₹600.00');
    expect(screen.getByText('3 customers · Cash ₹1,250.00 · UPI ₹4,000.00')).toBeInTheDocument();
    save();
    await screen.findByText('3 recoveries saved');
    expect(api.post).toHaveBeenCalledWith('/api/customers/entries/bulk', {
      type: 'PAYMENT', entry_date: TODAY, entries: [
        { customer_id: 1, amount: 1200, payment_mode: 'CASH' },
        { customer_id: 2, amount: 4000, payment_mode: 'UPI', allow_excess: true },
        { customer_id: 3, amount: 50, payment_mode: 'CASH', allow_excess: true },
      ],
    });
  });

  it('asks before switching type clears the amounts, and keeps the customers', async () => {
    mount();
    await add('Ganesh');
    type('Ganesh', '450');
    toRecovery();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Amount for Ganesh')).toHaveValue('450');
    toRecovery();
    fireEvent.click(screen.getByRole('button', { name: 'Clear and switch' }));
    expect(screen.getByLabelText('Amount for Ganesh')).toHaveValue('');
    fireEvent.click(within(screen.getByRole('group', { name: 'Payment mode for all' })).getByRole('button', { name: 'Bank' }));
    type('Ganesh', '10');
    expect(screen.getByText(/1 customer · Bank/)).toBeInTheDocument();
  });
});

describe('BulkEntry — refusals and locks', () => {
  it('marks the refused customer, keeps every amount, and unblocks once that row is changed', async () => {
    api.post.mockImplementation(() => Promise.reject({ response: { status: 409, data: { message: 'You just recorded this same entry.', customer_id: 2 } } }));
    mount();
    await add('Ganesh', 'Lakshmi');
    type('Ganesh', '10');
    type('Lakshmi', '20');
    save();
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was saved.');
    expect(screen.getByRole('listitem', { name: 'Lakshmi' })).toHaveTextContent('You just recorded this same entry.');
    expect(screen.getByLabelText('Amount for Ganesh')).toHaveValue('10');
    expect(review()).toBeDisabled();
    type('Lakshmi', '21');
    expect(review()).toBeEnabled();
  });

  it('says the save is unconfirmed when the server does not answer', async () => {
    api.post.mockImplementation(() => Promise.reject(new Error('timeout')));
    mount();
    await add('Ganesh');
    type('Ganesh', '10');
    save();
    expect(await screen.findByRole('alert')).toHaveTextContent('the save is not confirmed');
  });

  it('does not allow a save on a date locked for the salesperson', async () => {
    dayLock = { is_locked: true };
    mount();
    await add('Ganesh');
    type('Ganesh', '10');
    expect(await screen.findByText(/This date is locked/)).toBeInTheDocument();
    expect(review()).toBeDisabled();
  });

  it('turns a future date into today and sends a chosen past date', async () => {
    mount({ salesperson: false });
    const date = screen.getByLabelText('Entry date');
    fireEvent.change(date, { target: { value: '2999-01-01' } });
    expect(date).toHaveValue(TODAY);
    fireEvent.change(date, { target: { value: '2026-01-02' } });
    await add('Ganesh');
    type('Ganesh', '10');
    save();
    await waitFor(() => expect(api.post.mock.calls[0][1].entry_date).toBe('2026-01-02'));
  });

  it('asks before leaving with unsaved amounts, and starts afresh after Enter more', async () => {
    mount();
    await add('Ganesh');
    type('Ganesh', '10');
    fireEvent.click(screen.getByRole('link', { name: 'Back to Customer Credit' }));
    expect(screen.getByText('Leave without saving?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    save();
    fireEvent.click(await screen.findByRole('button', { name: 'Enter more' }));
    expect(screen.getByText('Search above and tap a customer to add them.')).toBeInTheDocument();
  });
});
