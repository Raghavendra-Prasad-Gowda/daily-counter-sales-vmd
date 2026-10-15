/**
 * Categories page tests — list, search, pagination, create, edit, archive.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected, fieldByLabel } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: Categories } = await import('./Categories');

const cat = (id, name, over = {}) => ({ id, name, description: `${name} desc`, is_active: true, _count: { products: id }, ...over });

let errorSpy;
beforeEach(() => {
  vi.clearAllMocks();
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  api.get.mockImplementation(() => resolved([cat(1, 'Milk'), cat(2, 'Curd'), cat(3, 'Ghee')]));
});
afterEach(() => errorSpy.mockRestore());

const mount = () => render(<Categories />);
const rowOf = (name) => screen.getByText(name).closest('tr');
const form = (title) => screen.getByRole('heading', { name: title }).parentElement.querySelector('form');

describe('Categories — list', () => {
  it('loads active categories and shows name, description, product count and status', async () => {
    mount();
    expect(await screen.findByText('Milk')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/categories?active=true', expect.any(Object));
    const row = rowOf('Curd');
    expect(within(row).getByText('Curd desc')).toBeInTheDocument();
    expect(within(row).getByText('2')).toBeInTheDocument();
    expect(within(row).getByText('Active')).toBeInTheDocument();
  });

  it('shows an error when loading fails, and stays silent on cancellation', async () => {
    api.get.mockImplementation(() => rejected('x', 500));
    mount();
    expect(await screen.findByText('Failed to load categories. Please refresh.')).toBeInTheDocument();
  });

  it('does not show an error for an aborted request', async () => {
    api.get.mockImplementation(() => Promise.reject(Object.assign(new Error('c'), { name: 'CanceledError' })));
    mount();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByText(/Failed to load/)).not.toBeInTheDocument();
  });

  it('filters by name as you type', async () => {
    mount();
    await screen.findByText('Milk');
    fireEvent.change(screen.getByPlaceholderText('Search by name...'), { target: { value: 'gh' } });
    expect(screen.getByText('Ghee')).toBeInTheDocument();
    expect(screen.queryByText('Milk')).not.toBeInTheDocument();
  });
});

describe('Categories — pagination', () => {
  const many = Array.from({ length: 12 }, (_, i) => cat(i + 1, `Cat ${String(i + 1).padStart(2, '0')}`));

  it('shows 10 per page with a range summary and moves between pages', async () => {
    api.get.mockImplementation(() => resolved(many));
    mount();
    await screen.findByText('Cat 01');
    expect(screen.getByText('Cat 10')).toBeInTheDocument();
    expect(screen.queryByText('Cat 11')).not.toBeInTheDocument();
    expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 1 to 10 of 12 results/);
    expect(screen.getByRole('button', { name: /previous/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByText('Cat 11')).toBeInTheDocument();
    expect(screen.queryByText('Cat 01')).not.toBeInTheDocument();
    expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 11 to 12 of 12 results/);
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /previous/i }));
    expect(screen.getByText('Cat 01')).toBeInTheDocument();
  });

  it('returns to page 1 when the search changes', async () => {
    api.get.mockImplementation(() => resolved(many));
    mount();
    await screen.findByText('Cat 01');
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    fireEvent.change(screen.getByPlaceholderText('Search by name...'), { target: { value: 'Cat 0' } });
    expect(screen.getByText('Cat 01')).toBeInTheDocument();
  });
});

describe('Categories — create', () => {
  it('posts name and description, then reloads and confirms', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Milk');
    fireEvent.click(screen.getByRole('button', { name: /add category/i }));
    const f = form('Add New Category');
    fireEvent.change(fieldByLabel(f, 'Name'), { target: { value: 'Butter' } });
    fireEvent.change(fieldByLabel(f, 'Description'), { target: { value: 'Salted' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/categories', { name: 'Butter', description: 'Salted' }));
    expect(await screen.findByText('Category created successfully')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Add New Category' })).not.toBeInTheDocument();
    expect(api.get.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('shows the server message on failure (duplicate name) and keeps the form open', async () => {
    api.post.mockImplementation(() => rejected('Category name already exists'));
    mount();
    await screen.findByText('Milk');
    fireEvent.click(screen.getByRole('button', { name: /add category/i }));
    const f = form('Add New Category');
    fireEvent.change(fieldByLabel(f, 'Name'), { target: { value: 'Milk' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Category name already exists')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Add New Category' })).toBeInTheDocument();
  });

  it('falls back to a generic message and has no Active checkbox when creating', async () => {
    api.post.mockRejectedValue({});
    mount();
    await screen.findByText('Milk');
    fireEvent.click(screen.getByRole('button', { name: /add category/i }));
    const f = form('Add New Category');
    expect(within(f).queryByText('Active')).not.toBeInTheDocument();
    fireEvent.change(fieldByLabel(f, 'Name'), { target: { value: 'X' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Failed to save category')).toBeInTheDocument();
  });

  it('Cancel closes the form', async () => {
    mount();
    await screen.findByText('Milk');
    fireEvent.click(screen.getByRole('button', { name: /add category/i }));
    fireEvent.click(within(form('Add New Category')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('heading', { name: 'Add New Category' })).not.toBeInTheDocument();
  });
});

describe('Categories — edit', () => {
  it('prefills the form, includes the Active flag, and PUTs the changes', async () => {
    api.put.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Curd');
    fireEvent.click(within(rowOf('Curd')).getAllByRole('button')[0]);

    const f = form('Edit Category');
    expect(fieldByLabel(f, 'Name')).toHaveValue('Curd');
    expect(fieldByLabel(f, 'Description')).toHaveValue('Curd desc');
    const active = within(f).getByRole('checkbox');
    expect(active).toBeChecked();

    fireEvent.change(fieldByLabel(f, 'Name'), { target: { value: 'Dahi' } });
    fireEvent.click(active);
    fireEvent.click(within(f).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/categories/2', { name: 'Dahi', description: 'Curd desc', is_active: false }));
    expect(await screen.findByText('Category updated successfully')).toBeInTheDocument();
  });

  it('prefills an empty description when the category has none', async () => {
    api.get.mockImplementation(() => resolved([cat(1, 'Milk', { description: null })]));
    mount();
    await screen.findByText('Milk');
    fireEvent.click(within(rowOf('Milk')).getAllByRole('button')[0]);
    expect(fieldByLabel(form('Edit Category'), 'Description')).toHaveValue('');
  });
});

describe('Categories — archive', () => {
  it('asks for confirmation, then archives and reloads', async () => {
    api.delete.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ghee');
    fireEvent.click(within(rowOf('Ghee')).getAllByRole('button')[1]);
    expect(screen.getByText(/archive "Ghee"/i)).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/categories/3'));
    expect(await screen.findByText('Category archived successfully')).toBeInTheDocument();
  });

  it('cancelling leaves the category alone', async () => {
    mount();
    await screen.findByText('Ghee');
    fireEvent.click(within(rowOf('Ghee')).getAllByRole('button')[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('reports a failed archive', async () => {
    api.delete.mockRejectedValue(new Error('x'));
    mount();
    await screen.findByText('Ghee');
    fireEvent.click(within(rowOf('Ghee')).getAllByRole('button')[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(await screen.findByText('Failed to archive category')).toBeInTheDocument();
  });

  it('archived categories show no archive button', async () => {
    api.get.mockImplementation(() => resolved([cat(1, 'Old', { is_active: false })]));
    mount();
    await screen.findByText('Old');
    expect(within(rowOf('Old')).getByText('Archived')).toBeInTheDocument();
    expect(within(rowOf('Old')).getAllByRole('button')).toHaveLength(1);
  });
});
