/**
 * SalesCredit page tests — a salesperson finds a customer, reads the ledger and records a
 * payment or credit. There is no edit, delete or add-customer anywhere on this page.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { mockApi, resolved, rejected, fieldByLabel } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: SalesCredit } = await import('./SalesCredit');
const { getIndiaDate } = await import('../utils/dateUtils');
const TODAY = getIndiaDate();

const CUSTOMERS = [{ id: 7, name: 'Ravi Kumar', mobile: '98765 43210', balance: 700 }, { id: 8, name: 'Asha', mobile: null, balance: 0 }];
const PRODUCTS = [{ id: 10, name: 'Milk 500ml', unit: 'Packets' }];
const entry = (over) => ({
  id: 1, type: 'CREDIT_GIVEN', amount: 1000, signed_amount: 1000, payment_mode: null, note: null, products: [],
  entry_date: '2026-03-01', is_reversed: false, running_balance: 1000, created_by_name: 'admin', ...over,
});
const LEDGER = {
  customer: { id: 7, name: 'Ravi Kumar' }, balance: 700,
  entries: [entry({ id: 2, type: 'PAYMENT', amount: 300, signed_amount: -300, payment_mode: 'UPI', note: 'Part', running_balance: 700 }), entry()],
  pagination: { total: 2, page: 1, limit: 25, totalPages: 1 },
};

const route = (url, { ledger = LEDGER, customers = CUSTOMERS } = {}) => {
  if (url === '/api/products') return resolved(PRODUCTS);
  if (url === '/api/sales-credit/customers') return resolved({ customers, pagination: {} });
  if (url === '/api/sales-credit/customers/7/ledger') return resolved(ledger);
  return rejected('unexpected ' + url);
};

const openRavi = async () => {
  render(<MemoryRouter><SalesCredit /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: /Ravi Kumar/ }));
  await screen.findByTestId('balance');
  await waitFor(() => expect(screen.getByRole('button', { name: /Record Payment/ })).toBeEnabled());
};
const modalForm = (title) => screen.getByRole('heading', { name: title }).parentElement.querySelector('form');

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation((url) => route(url));
  api.post.mockImplementation(() => resolved({ id: 9 }));
});

describe('SalesCredit — customer list', () => {
  it('lists customers with their balance and offers no add / edit / delete customer controls', async () => {
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('₹700.00')).toBeInTheDocument();
    expect(screen.queryByText(/add new customer|delete customer|restore/i)).not.toBeInTheDocument();
  });

  it('shows each customer\'s mobile number, and nothing for a customer without one', async () => {
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    await screen.findByText('Ravi Kumar');
    expect(screen.getByText('98765 43210')).toBeInTheDocument();
    expect(screen.getAllByText(/\d{5} \d{5}/)).toHaveLength(1);
  });

  it('has no pages: every customer is in one scrolling list, read 100 at a time', async () => {
    const many = Array.from({ length: 230 }, (_, i) => ({ id: 100 + i, name: `Person ${i + 1}`, mobile: null, balance: 0 }));
    api.get.mockImplementation((url, cfg) => {
      if (url === '/api/sales-credit/customers') {
        const { page = 1, limit = 25 } = cfg.params;
        return resolved({ customers: many.slice((page - 1) * limit, page * limit), pagination: { total: 230, page, limit, totalPages: 3 } });
      }
      return route(url);
    });
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    expect(await screen.findByText('Person 230')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Customer list' })).toHaveClass('overflow-y-auto');
    expect(screen.getAllByRole('listitem')).toHaveLength(230);
    expect(api.get.mock.calls.filter(([u]) => u === '/api/sales-credit/customers').map(([, c]) => c.params.page)).toEqual([1, 2, 3]);
  });

  it('shows the ledger as one scrolling table: every entry, read 100 at a time, no pager', async () => {
    const many = Array.from({ length: 230 }, (_, i) => entry({ id: i + 1, note: `row ${i + 1}`, running_balance: 100 }));
    api.get.mockImplementation((url, cfg) => {
      if (url === '/api/sales-credit/customers/7/ledger') {
        const { page = 1, limit = 25 } = cfg.params;
        return resolved({ ...LEDGER, entries: many.slice((page - 1) * limit, page * limit), pagination: { total: 230, page, limit, totalPages: 3 } });
      }
      return route(url);
    });
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /Ravi Kumar/ }));
    expect(await screen.findByText('row 230')).toBeInTheDocument();
    expect(api.get.mock.calls.filter(([u]) => u.endsWith('/ledger')).map(([, c]) => c.params.page)).toEqual([1, 2, 3]);
    expect(screen.getByLabelText('Ledger entries')).toHaveClass('overflow-auto');
    expect(screen.queryByRole('button', { name: /next/i })).not.toBeInTheDocument();
  });

  it('searches on the server after a pause', async () => {
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    await screen.findByText('Ravi Kumar');
    fireEvent.change(screen.getByLabelText('Search customers'), { target: { value: 'ash' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/sales-credit/customers', { params: { search: 'ash', limit: 100, page: 1 } }));
  });

  it('explains that entries for today are closed when the day is locked', async () => {
    api.get.mockImplementation((url) => (url.startsWith('/api/inventory/lock/') && !url.includes('shift-lock')
      ? resolved({ is_locked: true }) : route(url)));
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    expect(await screen.findByText(/Customer credit is locked for your shift today/)).toBeInTheDocument();
  });

  it('shows no lock banner when nothing is locked', async () => {
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    await screen.findByRole('button', { name: /Ravi Kumar/ });
    expect(screen.queryByText(/Customer credit is locked/)).not.toBeInTheDocument();
  });

  it('shows an empty state', async () => {
    api.get.mockImplementation((url) => route(url, { customers: [] }));
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    expect(await screen.findByText('No customers yet')).toBeInTheDocument();
  });

  it('shows the server message when the list fails', async () => {
    api.get.mockImplementation((url) => (url === '/api/sales-credit/customers' ? rejected('Require Salesperson Role!', 403) : route(url)));
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    expect(await screen.findByText('Require Salesperson Role!')).toBeInTheDocument();
  });
});

describe('SalesCredit — ledger', () => {
  it('shows the balance and a read-only history with no edit or delete actions', async () => {
    await openRavi();
    expect(screen.getByTestId('balance')).toHaveTextContent('₹700.00');
    expect(screen.getByText('Payment received')).toBeInTheDocument();
    expect(screen.getByText('Part')).toBeInTheDocument();
    expect(screen.queryByLabelText(/edit entry|delete entry/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /action/i })).not.toBeInTheDocument();
  });

  it('shows the mobile number in the ledger header as a call link', async () => {
    await openRavi();
    expect(screen.getByRole('link', { name: '98765 43210' })).toHaveAttribute('href', 'tel:9876543210');
  });

  it('shows "Advance held" for a customer who has paid ahead', async () => {
    api.get.mockImplementation((url) => route(url, { ledger: { ...LEDGER, balance: -50 } }));
    await openRavi();
    expect(screen.getByText('Advance held')).toBeInTheDocument();
    expect(screen.getByTestId('balance')).toHaveTextContent('Adv ₹50.00');
  });

  it('shows an empty ledger message', async () => {
    api.get.mockImplementation((url) => route(url, { ledger: { ...LEDGER, entries: [], balance: 0 } }));
    await openRavi();
    expect(screen.getByText('No entries yet')).toBeInTheDocument();
  });

  it('keeps the customer list beside the ledger and marks the open customer', async () => {
    await openRavi();
    expect(screen.getByLabelText('Search customers')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ravi Kumar/ })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: /Asha/ })).not.toHaveAttribute('aria-current');
  });

  it('asks to select a customer before anything is open, so a payment cannot land on the wrong person', async () => {
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    expect(await screen.findByText('Select a customer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Record Payment/ })).not.toBeInTheDocument();
  });

  it('switches to another customer straight from the list', async () => {
    api.get.mockImplementation((url) => (url === '/api/sales-credit/customers/8/ledger'
      ? resolved({ ...LEDGER, customer: { id: 8, name: 'Asha' }, balance: 0, entries: [] }) : route(url)));
    await openRavi();
    fireEvent.click(screen.getByRole('button', { name: /Asha/ }));
    expect(await screen.findByText('No entries yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Asha/ })).toHaveAttribute('aria-current', 'true');
  });

  it('collapses and expands the customer list', async () => {
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse customer list' }));
    expect(screen.getByRole('button', { name: 'Expand customer list' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand customer list' }));
    expect(screen.queryByRole('button', { name: 'Expand customer list' })).not.toBeInTheDocument();
  });

  it('shows the server message when the ledger fails to load', async () => {
    api.get.mockImplementation((url) => (url.endsWith('/ledger') ? rejected('Customer not found', 404) : route(url)));
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /Ravi Kumar/ }));
    expect(await screen.findByText('Customer not found')).toBeInTheDocument();
  });
});

describe('SalesCredit — excess payment', () => {
  const openPayment = async () => {
    await openRavi();
    fireEvent.click(screen.getByRole('button', { name: /Record Payment/ }));
    return modalForm('Record Payment');
  };

  it('a payment within what is owed shows no notice and sends no allow_excess', async () => {
    const form = await openPayment();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '700' } });
    expect(screen.queryByText(/saved as advance/)).not.toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/sales-credit/customers/7/entries', { entry_date: TODAY, type: 'PAYMENT', amount: 700, payment_mode: 'CASH' }));
  });

  it('a payment above what is owed shows the advance notice and sends allow_excess', async () => {
    const form = await openPayment();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '1000' } });
    expect(screen.getByText('₹300.00 is more than the ₹700.00 owed. The extra ₹300.00 will be saved as advance.')).toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/sales-credit/customers/7/entries', { entry_date: TODAY, type: 'PAYMENT', amount: 1000, payment_mode: 'CASH', allow_excess: true }));
  });

  it('when nothing is owed the whole payment is an advance', async () => {
    api.get.mockImplementation((url) => route(url, { ledger: { ...LEDGER, balance: 0 } }));
    const form = await openPayment();
    expect(screen.getByText(/owes nothing/)).toBeInTheDocument();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '50' } });
    expect(screen.getByText('Nothing is owed. The whole ₹50.00 will be saved as advance.')).toBeInTheDocument();
  });

  it('a customer already holding an advance: more payments are advance again', async () => {
    api.get.mockImplementation((url) => route(url, { ledger: { ...LEDGER, balance: -100 } }));
    const form = await openPayment();
    expect(screen.getByText(/advance held ₹100.00/)).toBeInTheDocument();
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '20' } });
    expect(screen.getByText(/whole ₹20.00 will be saved as advance/)).toBeInTheDocument();
  });

  it('a credit never shows the advance notice', async () => {
    await openRavi();
    fireEvent.click(screen.getByRole('button', { name: /Add Credit/ }));
    const form = modalForm('Add Credit');
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '5000' } });
    expect(screen.queryByText(/saved as advance/)).not.toBeInTheDocument();
  });
});

describe('SalesCredit — recording entries', () => {
  it('records a payment: sends type, amount, mode and the date (today by default)', async () => {
    await openRavi();
    fireEvent.click(screen.getByRole('button', { name: /Record Payment/ }));
    const form = modalForm('Record Payment');
    expect(screen.getByText(/owes ₹700.00/)).toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: /Full amount/ }));
    expect(fieldByLabel(form, 'Amount')).toHaveValue(700);
    fireEvent.change(fieldByLabel(form, 'Payment mode'), { target: { value: 'UPI' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/sales-credit/customers/7/entries', { entry_date: TODAY, type: 'PAYMENT', amount: 700, payment_mode: 'UPI' }));
    expect(await screen.findByText('Payment recorded')).toBeInTheDocument();
  });

  it('records a credit with a note (no products)', async () => {
    await openRavi();
    fireEvent.click(screen.getByRole('button', { name: /Add Credit/ }));
    const form = modalForm('Add Credit');
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '120.5' } });
    fireEvent.change(fieldByLabel(form, 'Note'), { target: { value: ' Milk ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/sales-credit/customers/7/entries', { entry_date: TODAY, type: 'CREDIT_GIVEN', amount: 120.5, note: 'Milk' }));
    expect(await screen.findByText('Credit recorded')).toBeInTheDocument();
  });

  it('shows the server refusal (e.g. payment above what is owed) and keeps the form open', async () => {
    api.post.mockImplementation(() => rejected('Payment exceeds the amount owed by this customer'));
    await openRavi();
    fireEvent.click(screen.getByRole('button', { name: /Record Payment/ }));
    const form = modalForm('Record Payment');
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '9999' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Payment exceeds the amount owed by this customer')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Record Payment' })).toBeInTheDocument();
  });

  it('lets the salesperson pick an earlier date, and never a future one', async () => {
    await openRavi();
    fireEvent.click(screen.getByRole('button', { name: /Add Credit/ }));
    const form = modalForm('Add Credit');
    const date = fieldByLabel(form, 'Date');
    expect(date).toHaveValue(TODAY);
    expect(date).toHaveAttribute('max', TODAY);
    fireEvent.change(date, { target: { value: '2026-03-02' } });
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '50' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/sales-credit/customers/7/entries', { entry_date: '2026-03-02', type: 'CREDIT_GIVEN', amount: 50 }));
  });

  it('is read-only when today is locked: both entry buttons are disabled and no form can open', async () => {
    api.get.mockImplementation((url) => (url.startsWith('/api/inventory/lock/') && !url.includes('shift-lock')
      ? resolved({ is_locked: true }) : route(url)));
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /Ravi Kumar/ }));
    await screen.findByTestId('balance');
    await screen.findByText(/Customer credit is locked for your shift today/);
    const pay = screen.getByRole('button', { name: /Record Payment/ });
    const credit = screen.getByRole('button', { name: /Add Credit/ });
    expect(pay).toBeDisabled();
    expect(credit).toBeDisabled();
    fireEvent.click(pay);
    fireEvent.click(credit);
    expect(screen.queryByRole('heading', { name: 'Record Payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Add Credit' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('a locked past date shows a warning and blocks Save; an open date saves', async () => {
    api.get.mockImplementation((url) => (url === '/api/inventory/lock/2026-03-01' ? resolved({ is_locked: true }) : route(url)));
    await openRavi();
    fireEvent.click(screen.getByRole('button', { name: /Add Credit/ }));
    const form = modalForm('Add Credit');
    fireEvent.change(fieldByLabel(form, 'Date'), { target: { value: '2026-03-01' } });
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '50' } });
    expect(await screen.findByText(/This date is locked/)).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.submit(form);
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(fieldByLabel(form, 'Date'), { target: { value: '2026-03-02' } });
    await waitFor(() => expect(within(form).getByRole('button', { name: 'Save' })).toBeEnabled());
    expect(screen.queryByText(/This date is locked/)).not.toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/sales-credit/customers/7/entries', { entry_date: '2026-03-02', type: 'CREDIT_GIVEN', amount: 50 }));
  });

  it('cancel closes the form without saving', async () => {
    await openRavi();
    fireEvent.click(screen.getByRole('button', { name: /Add Credit/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('heading', { name: 'Add Credit' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('disables Save while a submit is in flight so a double tap sends one request', async () => {
    let finish;
    api.post.mockImplementation(() => new Promise((r) => { finish = r; }));
    await openRavi();
    fireEvent.click(screen.getByRole('button', { name: /Record Payment/ }));
    const form = modalForm('Record Payment');
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '100' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(within(form).getByRole('button', { name: 'Save' })).toBeDisabled();
    finish({ data: {} });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Record Payment' })).not.toBeInTheDocument());
  });

  it('links to the salesperson Daily Summary', async () => {
    render(<MemoryRouter><SalesCredit /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: /Daily Summary/ })).toHaveAttribute('href', '/sales-credit/daily-summary');
  });
});
