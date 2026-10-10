import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
import api from '../api/axios';
import Categories from './Categories';
import { fieldByLabel, apiError } from '../test/helpers';

const cat = (id, extra = {}) => ({ id, name: `Cat ${id}`, description: `Desc ${id}`, is_active: true, display_order: id, _count: { products: id }, ...extra });
let categories;

const mount = async () => {
    render(<Categories />);
    await screen.findByText('Category Management');
    await waitFor(() => expect(api.get).toHaveBeenCalled());
};
const modalEl = () => document.querySelector('.fixed.inset-0.z-50 form')?.parentElement;

beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    categories = [cat(1, { name: 'Milk' }), cat(2, { name: 'Dahi', description: null, _count: undefined })];
    api.get.mockImplementation(async () => ({ data: structuredClone(categories) }));
    api.post.mockResolvedValue({}); api.put.mockResolvedValue({}); api.delete.mockResolvedValue({});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('Categories — list', () => {
    it('requests only active categories and shows name, description and product count', async () => {
        await mount();
        expect(api.get).toHaveBeenCalledWith('/api/categories?active=true', expect.any(Object));
        const row = (await screen.findByText('Milk')).closest('tr');
        expect(within(row).getByText('Desc 1')).toBeInTheDocument();
        expect(within(row).getByText('1')).toBeInTheDocument();
        // categories without a _count show 0
        expect(within(screen.getByText('Dahi').closest('tr')).getByText('0')).toBeInTheDocument();
    });

    it('shows an error if the list cannot be loaded; ignores aborts', async () => {
        api.get.mockRejectedValueOnce(new Error('down'));
        render(<Categories />);
        expect(await screen.findByText('Failed to load categories. Please refresh.')).toBeInTheDocument();
    });

    it('ignores cancelled requests', async () => {
        api.get.mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' }));
        render(<Categories />);
        await screen.findByText('Category Management');
        expect(screen.queryByText(/Failed to load/)).not.toBeInTheDocument();
    });

    it('filters by name (case-insensitive)', async () => {
        await mount();
        await userEvent.type(screen.getByPlaceholderText('Search by name...'), 'DAH');
        expect(screen.queryByText('Milk')).not.toBeInTheDocument();
        expect(screen.getByText('Dahi')).toBeInTheDocument();
    });

    it('paginates 10 per page', async () => {
        categories = Array.from({ length: 23 }, (_, i) => cat(i + 1));
        await mount();
        await screen.findByText('Cat 1');
        expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 1 to 10 of 23 results/);
        expect(screen.getByText('Previous')).toBeDisabled();
        await userEvent.click(screen.getByRole('button', { name: /Next/ }));
        expect(screen.getByText('Cat 11')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Next/ }));
        expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 21 to 23 of 23 results/);
        expect(screen.getByRole('button', { name: /Next/ })).toBeDisabled();
    });

    it('resets to page 1 when searching', async () => {
        categories = Array.from({ length: 23 }, (_, i) => cat(i + 1));
        await mount();
        await userEvent.click(await screen.findByRole('button', { name: /Next/ }));
        await userEvent.type(screen.getByPlaceholderText('Search by name...'), 'Cat 2');
        expect(screen.getByText(/Page/).textContent).toMatch(/Page 1 of 1/);
    });
});

describe('Categories — create', () => {
    it('posts name and description, closes the modal and refreshes', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add Category/ }));
        expect(within(modalEl()).getByText('Add New Category')).toBeInTheDocument();
        await userEvent.type(fieldByLabel(modalEl(), 'Name'), 'Paneer');
        await userEvent.type(fieldByLabel(modalEl(), 'Description'), 'Fresh cheese');
        const before = api.get.mock.calls.length;
        await userEvent.click(within(modalEl()).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/categories', { name: 'Paneer', description: 'Fresh cheese' }));
        expect(await screen.findByText('Category created successfully')).toBeInTheDocument();
        expect(modalEl()).toBeUndefined();
        expect(api.get.mock.calls.length).toBeGreaterThan(before);
    });

    it('requires a name', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add Category/ }));
        expect(fieldByLabel(modalEl(), 'Name')).toBeRequired();
    });

    it('shows the server message (e.g. duplicate name) and stays open', async () => {
        api.post.mockRejectedValue(apiError(400, 'Category name already exists'));
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add Category/ }));
        await userEvent.type(fieldByLabel(modalEl(), 'Name'), 'Milk');
        await userEvent.click(within(modalEl()).getByRole('button', { name: 'Save' }));
        expect(await screen.findByText('Category name already exists')).toBeInTheDocument();
        expect(modalEl()).toBeDefined();
    });

    it('falls back to a generic failure message', async () => {
        api.post.mockRejectedValue(new Error('x'));
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add Category/ }));
        await userEvent.type(fieldByLabel(modalEl(), 'Name'), 'X');
        await userEvent.click(within(modalEl()).getByRole('button', { name: 'Save' }));
        expect(await screen.findByText('Failed to save category')).toBeInTheDocument();
    });

    it('Cancel closes without saving', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add Category/ }));
        await userEvent.click(within(modalEl()).getByRole('button', { name: 'Cancel' }));
        expect(modalEl()).toBeUndefined();
        expect(api.post).not.toHaveBeenCalled();
    });
});

describe('Categories — edit', () => {
    const openEdit = async (name) => {
        await mount();
        await userEvent.click(within((await screen.findByText(name)).closest('tr')).getAllByRole('button')[0]);
    };

    it('pre-fills the form (null description becomes empty) and PUTs changes', async () => {
        await openEdit('Dahi');
        expect(within(modalEl()).getByText('Edit Category')).toBeInTheDocument();
        expect(fieldByLabel(modalEl(), 'Name')).toHaveValue('Dahi');
        expect(fieldByLabel(modalEl(), 'Description')).toHaveValue('');
        await userEvent.clear(fieldByLabel(modalEl(), 'Name'));
        await userEvent.type(fieldByLabel(modalEl(), 'Name'), 'Curd & Dahi');
        await userEvent.click(within(modalEl()).getByRole('checkbox'));
        await userEvent.click(within(modalEl()).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/categories/2', { name: 'Curd & Dahi', description: '', is_active: false }));
        expect(await screen.findByText('Category updated successfully')).toBeInTheDocument();
    });
});

describe('Categories — archive', () => {
    const openArchive = async (name) => {
        await mount();
        await userEvent.click(within((await screen.findByText(name)).closest('tr')).getAllByRole('button')[1]);
    };

    it('confirms before archiving', async () => {
        await openArchive('Milk');
        expect(screen.getByText('Archive Category')).toBeInTheDocument();
        expect(api.delete).not.toHaveBeenCalled();
        await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
        await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/categories/1'));
        expect(await screen.findByText('Category archived successfully')).toBeInTheDocument();
    });

    it('cancel does nothing; failure is reported', async () => {
        await openArchive('Milk');
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(api.delete).not.toHaveBeenCalled();

        api.delete.mockRejectedValue(new Error('x'));
        await userEvent.click(within(screen.getByText('Milk').closest('tr')).getAllByRole('button')[1]);
        await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
        expect(await screen.findByText('Failed to archive category')).toBeInTheDocument();
    });

    // Known gap (see audit): the server cascades an archive to every product (and their rates) in the
    // category, and client/CLAUDE.md requires warning the user — the dialog does not mention it.
    it.fails('warns that archiving a category also archives its products', async () => {
        await openArchive('Milk');
        expect(screen.getByText(/products/i, { selector: 'p' })).toBeInTheDocument();
    });
});
