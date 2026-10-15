/**
 * Products page tests — grouping, category-aware pagination, create, edit, archive.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockApi, resolved, rejected, fieldByLabel } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: Products } = await import('./Products');

const milk = { id: 1, name: 'Milk', display_order: 1 };
const curd = { id: 2, name: 'Curd', display_order: 2 };
const product = (id, name, category, over = {}) => ({
  id, name, type: `${name} type`, unit: 'Liters', is_active: true, display_order: id,
  category_id: category?.id ?? null, category: category ?? null, ...over,
});

const catalog = () => [
  product(1, 'Toned Milk', milk),
  product(2, 'Full Cream', milk),
  product(3, 'Set Curd', curd),
  product(4, 'Loose Item', null),
];

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation((url) => resolved(url.startsWith('/api/products') ? catalog() : [
    { ...milk, is_active: true }, { ...curd, is_active: true }, { id: 9, name: 'Hidden', is_active: false },
  ]));
});

const mount = () => render(<Products />);
const rowOf = (name) => screen.getByText(name).closest('tr');
const form = (title) => screen.getByRole('heading', { name: title }).parentElement.querySelector('form');

describe('Products — list', () => {
  it('groups products under their category headers, ordered by category display order', async () => {
    mount();
    await screen.findByText('Toned Milk');
    const headers = screen.getAllByRole('row').filter((r) => r.className.includes('border-blue-500')).map((r) => r.textContent.trim());
    expect(headers).toEqual(['Milk', 'Curd', 'Uncategorized']);
    expect(within(rowOf('Loose Item')).getByText('-')).toBeInTheDocument(); // no category
  });

  it('shows type, unit and status', async () => {
    mount();
    await screen.findByText('Set Curd');
    const row = rowOf('Set Curd');
    expect(within(row).getByText('Set Curd type')).toBeInTheDocument();
    expect(within(row).getByText('Liters')).toBeInTheDocument();
    expect(within(row).getByText('Active')).toBeInTheDocument();
  });

  it('shows an error if loading fails', async () => {
    api.get.mockImplementation(() => rejected('x', 500));
    mount();
    expect(await screen.findByText('Failed to load data. Please refresh.')).toBeInTheDocument();
  });

  it('searches by name, type or category', async () => {
    mount();
    await screen.findByText('Toned Milk');
    const box = screen.getByPlaceholderText(/search by name, type, or category/i);

    fireEvent.change(box, { target: { value: 'curd' } });
    expect(screen.getByText('Set Curd')).toBeInTheDocument();
    expect(screen.queryByText('Toned Milk')).not.toBeInTheDocument();

    fireEvent.change(box, { target: { value: 'milk' } }); // matches the category name too
    expect(screen.getByText('Toned Milk')).toBeInTheDocument();
    expect(screen.getByText('Full Cream')).toBeInTheDocument();

    fireEvent.change(box, { target: { value: 'loose item type' } });
    expect(screen.getByText('Loose Item')).toBeInTheDocument();
  });
});

describe('Products — category-aware pagination', () => {
  it('never splits a category across pages', async () => {
    const big = Array.from({ length: 8 }, (_, i) => product(100 + i, `Milk ${i + 1}`, milk, { display_order: i }));
    const small = Array.from({ length: 4 }, (_, i) => product(200 + i, `Curd ${i + 1}`, curd, { display_order: i }));
    api.get.mockImplementation((url) => resolved(url.startsWith('/api/products') ? [...big, ...small] : [milk, curd]));
    mount();
    await screen.findByText('Milk 1');
    // 8 + 4 > 10, so Curd moves to page 2 as a whole
    expect(screen.queryByText('Curd 1')).not.toBeInTheDocument();
    expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 1 to 8 of 12 results/);
    expect(screen.getByText(/Page/).textContent).toMatch(/Page 1 of 2/);

    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByText('Curd 4')).toBeInTheDocument();
    expect(screen.queryByText('Milk 1')).not.toBeInTheDocument();
    expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 9 to 12 of 12 results/);
  });
});

describe('Products — create', () => {
  const open = async () => {
    mount();
    await screen.findByText('Toned Milk');
    fireEvent.click(screen.getByRole('button', { name: /add product/i }));
    return form('Add New Product');
  };

  it('only offers active categories and defaults the unit to Liters', async () => {
    const f = await open();
    const options = within(fieldByLabel(f, 'Category')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Select a category', 'Milk', 'Curd']);
    expect(fieldByLabel(f, 'Unit')).toHaveValue('Liters');
    expect(within(f).queryByText('Active')).not.toBeInTheDocument();
  });

  it('posts the product with a numeric category id and reloads', async () => {
    api.post.mockResolvedValue({ data: {} });
    const f = await open();
    fireEvent.change(fieldByLabel(f, 'Name'), { target: { value: 'Buttermilk' } });
    fireEvent.change(fieldByLabel(f, 'Category'), { target: { value: '2' } });
    fireEvent.change(fieldByLabel(f, 'Type'), { target: { value: 'Masala' } });
    fireEvent.change(fieldByLabel(f, 'Unit'), { target: { value: 'Packets' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/products', { name: 'Buttermilk', category_id: 2, type: 'Masala', unit: 'Packets' }));
    expect(await screen.findByText('Product created successfully')).toBeInTheDocument();
  });

  it('sends category_id null when no category is chosen', async () => {
    api.post.mockResolvedValue({ data: {} });
    const f = await open();
    fireEvent.change(fieldByLabel(f, 'Name'), { target: { value: 'Loose' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].category_id).toBeNull();
  });

  it('shows the server message on failure', async () => {
    api.post.mockImplementation(() => rejected('A product with that name already exists'));
    const f = await open();
    fireEvent.change(fieldByLabel(f, 'Name'), { target: { value: 'Toned Milk' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('A product with that name already exists')).toBeInTheDocument();
  });
});

describe('Products — edit', () => {
  it('prefills the form and PUTs the changes including the Active flag', async () => {
    api.put.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Set Curd');
    fireEvent.click(within(rowOf('Set Curd')).getAllByRole('button')[0]);

    const f = form('Edit Product');
    expect(fieldByLabel(f, 'Name')).toHaveValue('Set Curd');
    expect(fieldByLabel(f, 'Category')).toHaveValue('2');
    expect(fieldByLabel(f, 'Type')).toHaveValue('Set Curd type');
    const active = within(f).getByRole('checkbox');
    expect(active).toBeChecked();

    fireEvent.change(fieldByLabel(f, 'Unit'), { target: { value: 'Grams' } });
    fireEvent.click(active);
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/products/3', {
      name: 'Set Curd', category_id: 2, type: 'Set Curd type', unit: 'Grams', is_active: false,
    }));
    expect(await screen.findByText('Product updated successfully')).toBeInTheDocument();
  });

  it('an uncategorised product edits with an empty category', async () => {
    mount();
    await screen.findByText('Loose Item');
    fireEvent.click(within(rowOf('Loose Item')).getAllByRole('button')[0]);
    expect(fieldByLabel(form('Edit Product'), 'Category')).toHaveValue('');
  });
});

describe('Products — archive', () => {
  it('confirms, archives and reloads', async () => {
    api.delete.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Set Curd');
    fireEvent.click(within(rowOf('Set Curd')).getAllByRole('button')[1]);
    expect(screen.getByText(/archive "Set Curd"/i)).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/products/3'));
    expect(await screen.findByText('Product archived successfully')).toBeInTheDocument();
  });

  it('reports a failed archive and hides the button on archived products', async () => {
    api.delete.mockRejectedValue(new Error('x'));
    mount();
    await screen.findByText('Set Curd');
    fireEvent.click(within(rowOf('Set Curd')).getAllByRole('button')[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(await screen.findByText('Failed to delete product')).toBeInTheDocument();
  });

  it('archived products show an Archived badge and no archive button', async () => {
    api.get.mockImplementation((url) => resolved(url.startsWith('/api/products') ? [product(1, 'Old', milk, { is_active: false })] : [milk]));
    mount();
    await screen.findByText('Old');
    expect(within(rowOf('Old')).getByText('Archived')).toBeInTheDocument();
    expect(within(rowOf('Old')).getAllByRole('button')).toHaveLength(1);
  });
});
