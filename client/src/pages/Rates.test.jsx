/**
 * Rates page tests — role-based columns, grouping, search, add/edit/delete.
 */
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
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

describe('Rates — scheduled price', () => {
  it('is labelled, and editing it keeps its own day', async () => {
    const later = { ...rates[0], id: 20, selling_price: '55.00', effective_date: '2026-05-01T00:00:00.000Z', is_scheduled: true };
    api.get.mockImplementation((url) => resolved(url.startsWith('/api/rates') ? [rates[0], later] : products));
    mount();
    await screen.findByText('Scheduled');
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit rate for Toned Milk' })[1]);
    const date = fieldByLabel(form('Edit Rate'), 'Effective Date');
    expect(date.value).toBe('2026-05-01');
    expect(date).not.toHaveAttribute('max', '2026-04-03');
  });
});

describe('Rates — list', () => {
  it('loads rates and active products and groups by category', async () => {
    mount();
    await screen.findByText('Toned Milk', { selector: 'td' });
    expect(api.get).toHaveBeenCalledWith('/api/rates');
    expect(api.get).toHaveBeenCalledWith('/api/products?active=true');
    const groups = screen.getAllByRole('row').filter((r) => r.className.includes('border-blue-500')).map((r) => r.textContent.trim());
    expect(groups).toEqual(['Milk', 'Curd', 'Uncategorized']);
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

  it('shows the server message on failure', async () => {
    api.post.mockImplementation(() => rejected('Only super administrators can set effective dates in the past', 403));
    const f = await open();
    fireEvent.change(fieldByLabel(f, 'Purchase Price'), { target: { value: '1' } });
    fireEvent.change(fieldByLabel(f, 'Selling Price'), { target: { value: '2' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Only super administrators/)).toBeInTheDocument();
  });
});

describe('Rates — edit and delete', () => {

  it('reports a failed delete', async () => {
    api.delete.mockRejectedValue(new Error('x'));
    mount();
    await screen.findByText('Set Curd', { selector: 'td' });
    fireEvent.click(within(rowOf('Set Curd')).getAllByRole('button')[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Failed to delete rate')).toBeInTheDocument();
  });
});
