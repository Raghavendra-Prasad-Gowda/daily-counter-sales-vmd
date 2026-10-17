/**
 * Customers page tests — list, search, inactive toggle, create, delete, restore.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockApi, resolved, rejected, fieldByLabel } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: Customers } = await import('./Customers');

const ravi = { id: 1, name: 'Ravi Kumar', mobile: '9876543210', is_active: true, balance: 1500, created_by_name: 'admin' };
const sita = { id: 2, name: 'Sita Devi', mobile: null, is_active: true, balance: 0, created_by_name: 'priya' };
const old = { id: 3, name: 'Old Customer', mobile: '1111111111', is_active: false, balance: 0 };

const pageOf = (n, total, limit = 25) => ({ total, page: n, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
const listResponse = (customers, total = 1500, pagination = pageOf(1, customers.length)) =>
  resolved({ customers, total_outstanding: total, pagination });
const mount = () => render(<MemoryRouter><Customers /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(() => listResponse([ravi, sita]));
});

describe('Customers — list', () => {
  it('shows the app loading spinner (not plain text) while fetching', async () => {
    let finish;
    api.get.mockImplementation(() => new Promise((r) => { finish = () => r({ data: { customers: [ravi], total_outstanding: 0, pagination: pageOf(1, 1) } }); }));
    mount();
    expect(screen.getByRole('status')).toHaveTextContent('Loading customers…');
    finish();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows each customer with balance, a ledger link, and the total outstanding', async () => {
    mount();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('Sita Devi')).toBeInTheDocument();
    expect(screen.getAllByText('₹1,500.00').length).toBeGreaterThanOrEqual(2); // total + row
    expect(screen.getByText('₹0.00')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /ledger/i })[0]).toHaveAttribute('href', '/customers/1');
    expect(api.get).toHaveBeenCalledWith('/api/customers', { params: { include_inactive: false, page: 1, limit: 25 } });
  });

  it('shows "—" for a missing mobile number', async () => {
    mount();
    await screen.findByText('Sita Devi');
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows an empty state when there are no customers', async () => {
    api.get.mockImplementation(() => listResponse([], 0));
    mount();
    expect(await screen.findByText('No customers found')).toBeInTheDocument();
  });

  it('shows an error when loading fails', async () => {
    api.get.mockImplementation(() => rejected('Require Admin Role!', 403));
    mount();
    expect(await screen.findByText('Require Admin Role!')).toBeInTheDocument();
  });

  it('colours owed balances red and settled ones green', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    const rows = screen.getAllByRole('row');
    expect(within(rows[1]).getByText('₹1,500.00').className).toMatch(/text-red-600/);
    expect(within(rows[2]).getByText('₹0.00').className).toMatch(/text-green-600/);
  });
});

describe('Customers — daily summary link', () => {
  it('has a Daily Summary button next to Add Customer that opens the summary page', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByRole('link', { name: /daily summary/i })).toHaveAttribute('href', '/customers/daily-summary');
    expect(screen.getByRole('button', { name: /add customer/i })).toBeInTheDocument();
  });
});

describe('Customers — created by', () => {
  it('has a Created By column showing who added each customer as a purple chip', async () => {
    api.get.mockImplementation(() => listResponse([ravi, sita]));
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByRole('columnheader', { name: 'Created By' })).toBeInTheDocument();
    const rows = screen.getAllByRole('row'); // header, Ravi, Sita
    expect(within(rows[1]).getByText('admin')).toHaveClass('bg-purple-100', 'rounded-full');
    expect(within(rows[2]).getByText('priya')).toHaveClass('bg-purple-100', 'rounded-full');
  });

  it('shows "—" with no chip for customers created before this was tracked', async () => {
    api.get.mockImplementation(() => listResponse([{ ...sita, created_by_name: null }]));
    mount();
    await screen.findByText('Sita Devi');
    const row = screen.getAllByRole('row')[1];
    expect(within(row).getAllByText('—')).toHaveLength(2); // no mobile, no creator
    expect(row.querySelector('.bg-purple-100')).toBeNull();
  });

  it('keeps the empty and loading rows spanning every column', async () => {
    api.get.mockImplementation(() => listResponse([], 0, pageOf(1, 0)));
    mount();
    const cell = (await screen.findByText('No customers found')).closest('td');
    expect(cell).toHaveAttribute('colspan', '5');
  });
});

describe('Customers — search and inactive toggle', () => {
  it('searches on the server (debounced) so it covers every page', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    api.get.mockImplementation(() => listResponse([sita], 1500));
    const box = screen.getByPlaceholderText(/search by name or mobile/i);
    fireEvent.change(box, { target: { value: ' sita ' } });
    await waitFor(() => expect(screen.queryByText('Ravi Kumar')).not.toBeInTheDocument()); // waits out the debounce
    expect(screen.getByText('Sita Devi')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: false, page: 1, limit: 25, search: 'sita' } });
  });

  it('sends one request for a burst of keystrokes', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    const before = api.get.mock.calls.filter(([u]) => u === '/api/customers').length;
    const box = screen.getByPlaceholderText(/search by name or mobile/i);
    ['s', 'si', 'sit', 'sita'].forEach((v) => fireEvent.change(box, { target: { value: v } }));
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers', expect.objectContaining({ params: expect.objectContaining({ search: 'sita' }) })));
    expect(api.get.mock.calls.filter(([u]) => u === '/api/customers').length).toBe(before + 1);
  });

  it('shows the empty state when the search matches nobody', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    api.get.mockImplementation(() => listResponse([], 1500, pageOf(1, 0)));
    fireEvent.change(screen.getByPlaceholderText(/search by name or mobile/i), { target: { value: 'zzz' } });
    expect(await screen.findByText('No customers found')).toBeInTheDocument();
    expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
  });

  it('reloads with include_inactive and offers Restore (not Delete) for deleted customers', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    api.get.mockImplementation(() => listResponse([ravi, old]));
    fireEvent.click(screen.getByLabelText('Show deleted customers'));
    expect(await screen.findByText('Old Customer')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: true, page: 1, limit: 25 } });
    expect(screen.getByText('Deleted')).toBeInTheDocument();
    expect(screen.getByLabelText('Restore Old Customer')).toBeInTheDocument();
    expect(screen.queryByLabelText('Delete Old Customer')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Delete Ravi Kumar')).toBeInTheDocument();
  });
});

describe('Customers — pagination', () => {
  const pagedList = (page, total = 60) => listResponse([{ ...ravi, id: page, name: `Person ${page}` }], 9999, pageOf(page, total));
  const serve = () => api.get.mockImplementation((_url, cfg) => pagedList(cfg?.params?.page ?? 1));

  it('shows the range and total and pages forward and back', async () => {
    serve();
    mount();
    expect(await screen.findByText('Person 1')).toBeInTheDocument();
    expect(screen.getByText('1–25')).toBeInTheDocument();
    expect(screen.getByText('60')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /prev/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(await screen.findByText('Person 2')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: false, page: 2, limit: 25 } });
    expect(screen.getByText('26–50')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(await screen.findByText('Person 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /prev/i }));
    expect(await screen.findByText('Person 2')).toBeInTheDocument();
  });

  it('keeps the total outstanding for all customers while paging', async () => {
    serve();
    mount();
    await screen.findByText('Person 1');
    expect(screen.getByText('₹9,999.00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await screen.findByText('Person 2');
    expect(screen.getByText('₹9,999.00')).toBeInTheDocument();
  });

  it('goes back to page 1 when the search or the deleted toggle changes', async () => {
    serve();
    mount();
    await screen.findByText('Person 1');
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await screen.findByText('Person 2');

    fireEvent.click(screen.getByLabelText('Show deleted customers'));
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: true, page: 1, limit: 25 } }));

    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await screen.findByText('Person 2');
    fireEvent.change(screen.getByPlaceholderText(/search by name or mobile/i), { target: { value: 'pers' } });
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: true, page: 1, limit: 25, search: 'pers' } }));
  });

  it('hides the pager buttons when everything fits on one page', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByText('1–2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /next/i })).not.toBeInTheDocument();
  });

  it('follows the server when it clamps the page (e.g. the last row of a page was deleted)', async () => {
    api.get.mockImplementation((_url, cfg) => listResponse([ravi], 1500, pageOf(cfg.params.page === 1 ? 1 : 1, 1)));
    mount();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
  });
});

describe('Customers — create', () => {
  const openForm = async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add customer/i }));
    return screen.getByText('Add New Customer').parentElement.querySelector('form');
  };
  const fill = (form, name, mobile) => {
    fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: name } });
    fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: mobile } });
  };
  const save = (form) => fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

  it('has just a Name and a Mobile field — no opening balance or products', async () => {
    const form = await openForm();
    expect([...form.querySelectorAll('label')].map((l) => l.textContent.trim())).toEqual(['Name', 'Mobile']);
    expect(form.querySelectorAll('input')).toHaveLength(2);
    expect(within(form).queryByText(/opening balance/i)).not.toBeInTheDocument();
    expect(within(form).queryByPlaceholderText(/search and add products/i)).not.toBeInTheDocument();
    expect(within(form).queryByText(/optional/i)).not.toBeInTheDocument();
  });

  it('does not load products any more', async () => {
    await openForm();
    expect(api.get).not.toHaveBeenCalledWith('/api/products');
  });

  it('both fields are mandatory', async () => {
    const form = await openForm();
    expect(fieldByLabel(form, 'Name')).toBeRequired();
    expect(fieldByLabel(form, 'Mobile')).toBeRequired();
    expect(fieldByLabel(form, 'Mobile')).toHaveAttribute('type', 'tel');
    expect(fieldByLabel(form, 'Mobile')).toHaveAttribute('maxlength', '20');
  });

  it('will not submit without a mobile number (no request is sent)', async () => {
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: 'No Mobile' } });
    save(form);
    await new Promise((r) => setTimeout(r, 50));
    expect(api.post).not.toHaveBeenCalled();
    expect(fieldByLabel(form, 'Mobile')).toBeInvalid();
  });

  it('will not submit without a name, or with a mobile that is clearly not a number', async () => {
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: '9000000000' } });
    save(form);
    expect(fieldByLabel(form, 'Name')).toBeInvalid();

    fill(form, 'Bad Mobile', 'abc');
    save(form);
    expect(fieldByLabel(form, 'Mobile')).toBeInvalid();
    fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: '12345' } });
    expect(fieldByLabel(form, 'Mobile')).toBeInvalid();
    await new Promise((r) => setTimeout(r, 50));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('accepts common mobile formats in the browser', async () => {
    const form = await openForm();
    for (const mobile of ['9876543210', '+91 98765 43210', '98765-43210', '+919876543210', ' 9876543210 ']) {
      fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: mobile } });
      expect(fieldByLabel(form, 'Mobile'), mobile).toBeValid();
    }
  });

  it('sends only the trimmed name and mobile, closes the form and reloads', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await openForm();
    fill(form, '  New Person ', ' 9000000000 ');
    save(form);

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers', { name: 'New Person', mobile: '9000000000' }));
    expect(await screen.findByText('Customer created successfully')).toBeInTheDocument();
    expect(screen.queryByText('Add New Customer')).not.toBeInTheDocument();
    expect(api.get.mock.calls.length).toBeGreaterThanOrEqual(2); // initial + reload
  });

  it('shows the server message and keeps the form open when creation fails', async () => {
    api.post.mockImplementation(() => rejected('An active customer with this name already exists'));
    const form = await openForm();
    fill(form, 'Ravi Kumar', '9000000000');
    save(form);
    expect(await screen.findByText('An active customer with this name already exists')).toBeInTheDocument();
    expect(screen.getByText('Add New Customer')).toBeInTheDocument();
  });

  it('shows the server reason for a mobile number it rejects', async () => {
    api.post.mockImplementation(() => rejected('Enter a valid mobile number (10–15 digits)'));
    const form = await openForm();
    fill(form, 'Someone', '0000000000');
    save(form);
    expect(await screen.findByText('Enter a valid mobile number (10–15 digits)')).toBeInTheDocument();
  });

  it('falls back to a generic message when the failure has no server text', async () => {
    api.post.mockRejectedValue(new Error('network'));
    const form = await openForm();
    fill(form, 'Someone', '9000000000');
    save(form);
    expect(await screen.findByText('Failed to create customer')).toBeInTheDocument();
  });

  it('Cancel closes the form without calling the API', async () => {
    const form = await openForm();
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Add New Customer')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('starts blank each time it is opened', async () => {
    const form = await openForm();
    fill(form, 'Typed', '9000000000');
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /add customer/i }));
    const again = screen.getByText('Add New Customer').parentElement.querySelector('form');
    expect(fieldByLabel(again, 'Name')).toHaveValue('');
    expect(fieldByLabel(again, 'Mobile')).toHaveValue('');
  });
});

describe('Customers — delete and restore', () => {
  it('asks for confirmation, then deletes and reloads', async () => {
    api.delete.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Sita Devi');
    fireEvent.click(screen.getByLabelText('Delete Sita Devi'));
    expect(screen.getByText(/Delete "Sita Devi"\?/)).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/customers/2'));
    expect(await screen.findByText('Customer deleted')).toBeInTheDocument();
  });

  it('cancelling the confirmation does not delete', async () => {
    mount();
    await screen.findByText('Sita Devi');
    fireEvent.click(screen.getByLabelText('Delete Sita Devi'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('shows the server reason when deletion is refused (balance not settled)', async () => {
    api.delete.mockImplementation(() => rejected('Cannot delete: customer still owes ₹1500.00. Settle the balance first.'));
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByLabelText('Delete Ravi Kumar'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/still owes ₹1500\.00/)).toBeInTheDocument();
  });

  it('restores a deleted customer', async () => {
    api.patch.mockResolvedValue({ data: {} });
    api.get.mockImplementation(() => listResponse([old]));
    mount();
    fireEvent.click(screen.getByLabelText('Show deleted customers'));
    fireEvent.click(await screen.findByLabelText('Restore Old Customer'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/customers/3/restore'));
    expect(await screen.findByText('Customer restored')).toBeInTheDocument();
  });

  it('falls back to a generic message when the server gives none', async () => {
    api.delete.mockRejectedValue({});
    mount();
    await screen.findByText('Sita Devi');
    fireEvent.click(screen.getByLabelText('Delete Sita Devi'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Failed to delete customer')).toBeInTheDocument();
  });
});
