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

  it('prefills an empty description when the category has none', async () => {
    api.get.mockImplementation(() => resolved([cat(1, 'Milk', { description: null })]));
    mount();
    await screen.findByText('Milk');
    fireEvent.click(within(rowOf('Milk')).getAllByRole('button')[0]);
    expect(fieldByLabel(form('Edit Category'), 'Description')).toHaveValue('');
  });
});

describe('Categories — archive', () => {

  it('reports a failed archive', async () => {
    api.delete.mockRejectedValue(new Error('x'));
    mount();
    await screen.findByText('Ghee');
    fireEvent.click(within(rowOf('Ghee')).getAllByRole('button')[1]);
    expect(screen.getByText(/All of its products are archived too/)).toBeInTheDocument();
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
