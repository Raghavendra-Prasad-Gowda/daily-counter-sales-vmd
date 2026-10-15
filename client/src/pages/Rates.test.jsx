/**
 * Rates page tests — role-based columns, grouping, search, add/edit/delete.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected, fieldByLabel } from '../test/helpers';

const api = mockApi();
let currentUser;
vi.mock('../api/axios', () => ({ default: api }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: currentUser }) }));

const { default: Rates } = await import('./Rates');

const milkCat = { name: 'Milk', display_order: 1 };
const curdCat = { name: 'Curd', display_order: 2 };
const products = [
  { id: 1, name: 'Toned Milk', type: 'TM', display_order: 1, category: milkCat },
  { id: 2, name: 'Set Curd', type: 'SC', display_order: 1, category: curdCat },
  { id: 3, name: 'No Category', type: 'NC', display_order: 1, category: null },
];
const rates = [
  { id: 10, product_id: 1, product: products[0], purchase_price: '40.00', selling_price: '50.00', profit: 10, effective_date: '2026-03-01T00:00:00.000Z', is_current: true },
  { id: 11, product_id: 2, product: products[1], purchase_price: '20.00', selling_price: '30.00', profit: 10, effective_date: '2026-03-01T00:00:00.000Z', is_current: true },
  { id: 12, product_id: 3, product: products[2], purchase_price: '5.00', selling_price: '8.00', profit: 3, effective_date: '2026-03-01T00:00:00.000Z', is_current: true },
];

const admin = { role: 'admin', username: 'm' };
const superAdmin = { role: 'admin', isSuperAdmin: true, username: 'b' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-03T06:00:00Z'));
  currentUser = admin;
  api.get.mockImplementation((url) => resolved(url.startsWith('/api/rates') ? rates : products));
});
afterEach(() => vi.useRealTimers());

const mount = () => render(<Rates />);
const rowOf = (name) => screen.getByText(name, { selector: 'td' }).closest('tr');
const form = (title) => screen.getByRole('heading', { name: title }).parentElement.querySelector('form');

describe('Rates — list', () => {
  it('loads rates and active products and groups by category', async () => {
    mount();
    await screen.findByText('Toned Milk', { selector: 'td' });
    expect(api.get).toHaveBeenCalledWith('/api/rates');
    expect(api.get).toHaveBeenCalledWith('/api/products?active=true');
    const groups = screen.getAllByRole('row').filter((r) => r.className.includes('border-blue-500')).map((r) => r.textContent.trim());
    expect(groups).toEqual(['Milk', 'Curd', 'Uncategorized']);
  });

  it('admin sees purchase price, selling price and profit', async () => {
    mount();
    await screen.findByText('Toned Milk', { selector: 'td' });
    const row = rowOf('Toned Milk');
    expect(within(row).getByText('₹40.00')).toBeInTheDocument();
    expect(within(row).getByText('₹50.00')).toBeInTheDocument();
    expect(within(row).getByText('₹10.00')).toBeInTheDocument();
    expect(screen.getByText('Purchase Price')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /update rates/i })).toBeInTheDocument();
  });

  it('a non-admin never sees purchase price, profit or edit controls', async () => {
    currentUser = { role: 'salesperson', username: 'r' };
    api.get.mockImplementation((url) => resolved(url.startsWith('/api/rates')
      ? rates.map((r) => { const safe = { ...r }; delete safe.purchase_price; delete safe.profit; return safe; }) : products));
    mount();
    await screen.findByText('Toned Milk', { selector: 'td' });
    expect(screen.queryByText('Purchase Price')).not.toBeInTheDocument();
    expect(screen.queryByText('Profit')).not.toBeInTheDocument();
    expect(screen.queryByText('Actions')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /update rates/i })).not.toBeInTheDocument();
    expect(screen.getByText('₹50.00')).toBeInTheDocument();
    expect(screen.queryByText('₹40.00')).not.toBeInTheDocument();
  });

  it('skips rates whose product could not be resolved', async () => {
    api.get.mockImplementation((url) => resolved(url.startsWith('/api/rates')
      ? [...rates, { id: 99, product_id: 777, product: null, purchase_price: '1', selling_price: '2', effective_date: '2026-03-01' }] : products));
    mount();
    await screen.findByText('Toned Milk', { selector: 'td' });
    expect(screen.queryByText('₹2')).not.toBeInTheDocument();
  });

  it('shows an error when loading fails', async () => {
    api.get.mockImplementation(() => rejected('x', 500));
    mount();
    expect(await screen.findByText('Failed to load rates. Please refresh.')).toBeInTheDocument();
  });

  it('searches by product name or type', async () => {
    mount();
    await screen.findByText('Toned Milk', { selector: 'td' });
    const box = screen.getByPlaceholderText('Search by product name...');
    fireEvent.change(box, { target: { value: 'curd' } });
    expect(screen.queryByText('Toned Milk', { selector: 'td' })).not.toBeInTheDocument();
    expect(screen.getByText('Set Curd', { selector: 'td' })).toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'nc' } }); // product type
    expect(screen.getByText('No Category', { selector: 'td' })).toBeInTheDocument();
  });
});

describe('Rates — add', () => {
  const open = async () => {
    mount();
    await screen.findByText('Toned Milk', { selector: 'td' });
    fireEvent.click(screen.getByRole('button', { name: /update rates/i }));
    return form('Add New Rate');
  };

  it('preselects the first product, defaults the date to today (India) and blocks future dates', async () => {
    const f = await open();
    expect(fieldByLabel(f, 'Product')).toHaveValue('1');
    expect(fieldByLabel(f, 'Effective Date')).toHaveValue('2026-04-03');
    expect(fieldByLabel(f, 'Effective Date')).toHaveAttribute('max', '2026-04-03');
  });

  it('regular admins cannot pick past dates; super admins can', async () => {
    let f = await open();
    expect(fieldByLabel(f, 'Effective Date')).toHaveAttribute('min', '2026-04-03');
    expect(screen.getByText('Only super admins can set past dates')).toBeInTheDocument();
    fireEvent.click(within(f).getByRole('button', { name: 'Cancel' }));
    document.body.innerHTML = '';

    currentUser = superAdmin;
    mount();
    await screen.findByText('Toned Milk', { selector: 'td' });
    fireEvent.click(screen.getByRole('button', { name: /update rates/i }));
    f = form('Add New Rate');
    expect(fieldByLabel(f, 'Effective Date')).not.toHaveAttribute('min');
    expect(screen.queryByText('Only super admins can set past dates')).not.toBeInTheDocument();
  });

  it('posts numeric product id and prices, then confirms and reloads', async () => {
    api.post.mockResolvedValue({ data: {} });
    const f = await open();
    fireEvent.change(fieldByLabel(f, 'Product'), { target: { value: '2' } });
    fireEvent.change(fieldByLabel(f, 'Purchase Price'), { target: { value: '21.5' } });
    fireEvent.change(fieldByLabel(f, 'Selling Price'), { target: { value: '31.25' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/rates', {
      product_id: 2, purchase_price: 21.5, selling_price: 31.25, effective_date: '2026-04-03',
    }));
    expect(await screen.findByText('Rate added successfully')).toBeInTheDocument();
  });

  it('shows the server message on failure', async () => {
    api.post.mockImplementation(() => rejected('Only super administrators can set effective dates in the past', 403));
    const f = await open();
    fireEvent.change(fieldByLabel(f, 'Purchase Price'), { target: { value: '1' } });
    fireEvent.change(fieldByLabel(f, 'Selling Price'), { target: { value: '2' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Only super administrators/)).toBeInTheDocument();
  });

  it('falls back to a generic error message', async () => {
    api.post.mockRejectedValue({});
    const f = await open();
    fireEvent.change(fieldByLabel(f, 'Purchase Price'), { target: { value: '1' } });
    fireEvent.change(fieldByLabel(f, 'Selling Price'), { target: { value: '2' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Failed to save rate')).toBeInTheDocument();
  });
});

describe('Rates — edit and delete', () => {
  it('editing locks the product, prefills prices and PUTs the change', async () => {
    api.put.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Set Curd', { selector: 'td' });
    fireEvent.click(within(rowOf('Set Curd')).getAllByRole('button')[0]);

    const f = form('Edit Rate');
    expect(fieldByLabel(f, 'Product')).toBeDisabled();
    expect(fieldByLabel(f, 'Product')).toHaveValue('2');
    expect(fieldByLabel(f, 'Purchase Price')).toHaveValue(20);
    fireEvent.change(fieldByLabel(f, 'Selling Price'), { target: { value: '33' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/rates/11', expect.objectContaining({
      product_id: 2, purchase_price: 20, selling_price: 33, effective_date: '2026-04-03', is_current: true,
    })));
    expect(await screen.findByText('Rate updated successfully')).toBeInTheDocument();
  });

  it('deleting confirms first, then removes the rate', async () => {
    api.delete.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Set Curd', { selector: 'td' });
    fireEvent.click(within(rowOf('Set Curd')).getAllByRole('button')[1]);
    expect(screen.getByText('Are you sure you want to remove the rate for "Set Curd"?')).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/rates/11'));
    expect(await screen.findByText('Rate deleted successfully')).toBeInTheDocument();
  });

  it('reports a failed delete', async () => {
    api.delete.mockRejectedValue(new Error('x'));
    mount();
    await screen.findByText('Set Curd', { selector: 'td' });
    fireEvent.click(within(rowOf('Set Curd')).getAllByRole('button')[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Failed to delete rate')).toBeInTheDocument();
  });
});
