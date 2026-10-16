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

const ravi = { id: 1, name: 'Ravi Kumar', mobile: '9876543210', is_active: true, balance: 1500 };
const sita = { id: 2, name: 'Sita Devi', mobile: null, is_active: true, balance: 0 };
const old = { id: 3, name: 'Old Customer', mobile: '1111111111', is_active: false, balance: 0 };

const PRODUCTS = [
  { id: 10, name: 'Milk 500ml', unit: 'pkt' },
  { id: 11, name: 'Curd 1kg', unit: 'cup' },
];

const listResponse = (customers, total = 1500) => resolved({ customers, total_outstanding: total });
const mount = () => render(<MemoryRouter><Customers /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation((url) => (url === '/api/products' ? resolved(PRODUCTS) : listResponse([ravi, sita])));
});

describe('Customers — list', () => {
  it('shows each customer with balance, a ledger link, and the total outstanding', async () => {
    mount();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('Sita Devi')).toBeInTheDocument();
    expect(screen.getAllByText('₹1,500.00').length).toBeGreaterThanOrEqual(2); // total + row
    expect(screen.getByText('₹0.00')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /ledger/i })[0]).toHaveAttribute('href', '/customers/1');
    expect(api.get).toHaveBeenCalledWith('/api/customers', { params: { include_inactive: false } });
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

describe('Customers — search and inactive toggle', () => {
  it('filters by name or mobile as you type', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    const box = screen.getByPlaceholderText(/search by name or mobile/i);
    fireEvent.change(box, { target: { value: 'sita' } });
    expect(screen.queryByText('Ravi Kumar')).not.toBeInTheDocument();
    expect(screen.getByText('Sita Devi')).toBeInTheDocument();
    fireEvent.change(box, { target: { value: '98765' } });
    expect(screen.getByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.queryByText('Sita Devi')).not.toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText('No customers found')).toBeInTheDocument();
  });

  it('reloads with include_inactive and offers Restore (not Delete) for deleted customers', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    api.get.mockImplementation(() => listResponse([ravi, old]));
    fireEvent.click(screen.getByLabelText('Show deleted customers'));
    expect(await screen.findByText('Old Customer')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: true } });
    expect(screen.getByText('Deleted')).toBeInTheDocument();
    expect(screen.getByLabelText('Restore Old Customer')).toBeInTheDocument();
    expect(screen.queryByLabelText('Delete Old Customer')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Delete Ravi Kumar')).toBeInTheDocument();
  });
});

describe('Customers — create', () => {
  const openForm = async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add customer/i }));
    return screen.getByText('Add New Customer').parentElement.querySelector('form');
  };

  it('sends name, mobile and a numeric opening balance, closes the form and reloads', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: 'New Person' } });
    fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: '9000000000' } });
    fireEvent.change(fieldByLabel(form, 'Opening balance'), { target: { value: '250.50' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers', { name: 'New Person', mobile: '9000000000', opening_balance: 250.5 }));
    expect(await screen.findByText('Customer created successfully')).toBeInTheDocument();
    expect(screen.queryByText('Add New Customer')).not.toBeInTheDocument();
    expect(api.get.mock.calls.length).toBeGreaterThanOrEqual(2); // initial + reload
  });

  it('offers products only once an opening balance is entered, and sends several', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await openForm();
    expect(within(form).queryByPlaceholderText(/search and add products/i)).not.toBeInTheDocument();

    fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: 'With Goods' } });
    fireEvent.change(fieldByLabel(form, 'Opening balance'), { target: { value: '300' } });
    const search = within(form).getByPlaceholderText(/search and add products/i);
    fireEvent.change(search, { target: { value: 'milk' } });
    fireEvent.mouseDown(screen.getByText('Milk 500ml'));
    fireEvent.change(search, { target: { value: 'curd' } });
    fireEvent.mouseDown(screen.getByText('Curd 1kg'));
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers', {
      name: 'With Goods', mobile: undefined, opening_balance: 300, product_ids: [10, 11],
    }));
  });

  it('does not send chosen products if the opening balance is cleared again', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: 'Changed Mind' } });
    fireEvent.change(fieldByLabel(form, 'Opening balance'), { target: { value: '300' } });
    fireEvent.change(within(form).getByPlaceholderText(/search and add products/i), { target: { value: 'milk' } });
    fireEvent.mouseDown(screen.getByText('Milk 500ml'));
    fireEvent.change(fieldByLabel(form, 'Opening balance'), { target: { value: '' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers', { name: 'Changed Mind', mobile: undefined }));
  });

  it('still works when the products cannot be loaded', async () => {
    api.get.mockImplementation((url) => (url === '/api/products' ? rejected('nope') : listResponse([ravi])));
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Opening balance'), { target: { value: '300' } });
    fireEvent.change(within(form).getByPlaceholderText(/search and add products/i), { target: { value: 'a' } });
    expect(screen.getByText('No matching products')).toBeInTheDocument();
  });

  it('omits an empty mobile and an empty opening balance', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: 'Only Name' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers', { name: 'Only Name', mobile: undefined }));
  });

  it('shows the server message and keeps the form open when creation fails', async () => {
    api.post.mockImplementation(() => rejected('An active customer with this name already exists'));
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: 'Ravi Kumar' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('An active customer with this name already exists')).toBeInTheDocument();
    expect(screen.getByText('Add New Customer')).toBeInTheDocument();
  });

  it('Cancel closes the form without calling the API', async () => {
    const form = await openForm();
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Add New Customer')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('starts blank each time it is opened', async () => {
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: 'Typed' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /add customer/i }));
    expect(fieldByLabel(screen.getByText('Add New Customer').parentElement.querySelector('form'), 'Name')).toHaveValue('');
  });

  it('constrains the opening balance input to positive money amounts', async () => {
    const form = await openForm();
    const input = fieldByLabel(form, 'Opening balance');
    expect(input).toHaveAttribute('type', 'number');
    expect(input).toHaveAttribute('min', '0.01');
    expect(input).toHaveAttribute('step', '0.01');
    expect(fieldByLabel(form, 'Name')).toBeRequired();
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
