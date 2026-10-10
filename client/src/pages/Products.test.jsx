import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
import api from '../api/axios';
import Products from './Products';
import { fieldByLabel, apiError } from '../test/helpers';

const CAT_MILK = { id: 1, name: 'Milk', display_order: 1, is_active: true };
const CAT_DAHI = { id: 2, name: 'Dahi', display_order: 2, is_active: true };
const CAT_OLD = { id: 3, name: 'Retired', display_order: 3, is_active: false };

const product = (id, extra = {}) => ({
    id, name: `Product ${id}`, type: 'Toned', unit: 'Liters', is_active: true, display_order: id,
    category_id: 1, category: CAT_MILK, ...extra,
});

let products;
let categories;
const serve = () => {
    api.get.mockImplementation(async (url) => {
        if (url === '/api/products') return { data: structuredClone(products) };
        if (url === '/api/categories') return { data: structuredClone(categories) };
        throw new Error(`unexpected GET ${url}`);
    });
};
const mount = async () => {
    render(<Products />);
    await screen.findByText('Product Management');
    await waitFor(() => expect(screen.queryByText(/Showing|results/)).not.toBeNull());
};

beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    products = [product(1, { name: 'Toned Milk' }), product(2, { name: 'Curd', type: 'Set', category_id: 2, category: CAT_DAHI })];
    categories = [CAT_MILK, CAT_DAHI, CAT_OLD];
    api.post.mockResolvedValue({}); api.put.mockResolvedValue({}); api.delete.mockResolvedValue({});
    serve();
});

describe('Products — list', () => {
    it('groups products under their category, ordered by category display_order', async () => {
        products.reverse();
        await mount();
        const headers = Array.from(document.querySelectorAll('tr.bg-gray-100 td')).map((td) => td.textContent.trim());
        expect(headers).toEqual(['Milk', 'Dahi']);
        expect(screen.getByText('Toned Milk')).toBeInTheDocument();
        expect(screen.getByText('Curd')).toBeInTheDocument();
    });

    it('shows status badges and hides the archive button for archived products', async () => {
        products.push(product(3, { name: 'Old Butter', is_active: false }));
        await mount();
        expect(screen.getAllByText('Active')).toHaveLength(2);
        const archivedRow = screen.getByText('Old Butter').closest('tr');
        expect(within(archivedRow).getByText('Archived')).toBeInTheDocument();
        expect(within(archivedRow).getAllByRole('button')).toHaveLength(1); // edit only
        expect(within(screen.getByText('Toned Milk').closest('tr')).getAllByRole('button')).toHaveLength(2);
    });

    it('puts uncategorised products in an "Uncategorized" group last', async () => {
        products.push(product(9, { name: 'Loose', category: null, category_id: null }));
        await mount();
        const headers = Array.from(document.querySelectorAll('tr.bg-gray-100 td')).map((td) => td.textContent.trim());
        expect(headers.at(-1)).toBe('Uncategorized');
    });

    it('shows an error when the initial load fails', async () => {
        api.get.mockRejectedValue(new Error('down'));
        render(<Products />);
        expect(await screen.findByText('Failed to load data. Please refresh.')).toBeInTheDocument();
    });

    it('ignores cancelled requests', async () => {
        api.get.mockRejectedValue(Object.assign(new Error('x'), { name: 'CanceledError' }));
        render(<Products />);
        await screen.findByText('Product Management');
        expect(screen.queryByText(/Failed to load/)).not.toBeInTheDocument();
    });

    it('shows pagination info', async () => {
        await mount();
        expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 1 to 2 of 2 results/);
    });

    it('hides pagination when there are no products', async () => {
        products = [];
        render(<Products />);
        await screen.findByText('Product Management');
        expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
    });
});

describe('Products — search', () => {
    const search = (text) => userEvent.type(screen.getByPlaceholderText(/Search by name/), text);

    it('filters by name, type and category (case-insensitive)', async () => {
        await mount();
        await search('CURD');
        expect(screen.queryByText('Toned Milk')).not.toBeInTheDocument();
        expect(screen.getByText('Curd')).toBeInTheDocument();
    });

    it('matches on type and on category name', async () => {
        await mount();
        const box = screen.getByPlaceholderText(/Search by name/);
        await userEvent.type(box, 'set');
        expect(screen.getByText('Curd')).toBeInTheDocument();
        expect(screen.queryByText('Toned Milk')).not.toBeInTheDocument();
        await userEvent.clear(box);
        await userEvent.type(box, 'dahi');
        expect(screen.getByText('Curd')).toBeInTheDocument();
    });

    it('shows nothing (and no pagination) when nothing matches', async () => {
        await mount();
        await search('zzz');
        expect(screen.queryByText('Toned Milk')).not.toBeInTheDocument();
        expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
    });
});

describe('Products — category-aware pagination', () => {
    beforeEach(() => {
        products = [
            ...Array.from({ length: 7 }, (_, i) => product(i + 1, { name: `Milk ${i + 1}` })),
            ...Array.from({ length: 5 }, (_, i) => product(i + 8, { name: `Curd ${i + 1}`, category_id: 2, category: CAT_DAHI })),
        ];
    });

    it('keeps a category together: 7 + 5 products land on two pages', async () => {
        await mount();
        expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 1 to 7 of 12 results/);
        expect(screen.getByText('Milk 1')).toBeInTheDocument();
        expect(screen.queryByText('Curd 1')).not.toBeInTheDocument();
        expect(screen.getByText('Previous')).toBeDisabled();
    });

    it('Next / Previous move between pages and disable at the ends', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Next/ }));
        expect(screen.getByText('Curd 1')).toBeInTheDocument();
        expect(screen.queryByText('Milk 1')).not.toBeInTheDocument();
        expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 8 to 12 of 12 results/);
        expect(screen.getByRole('button', { name: /Next/ })).toBeDisabled();
        await userEvent.click(screen.getByRole('button', { name: /Previous/ }));
        expect(screen.getByText('Milk 1')).toBeInTheDocument();
    });

    it('resets to the first page when the search changes', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Next/ }));
        await userEvent.type(screen.getByPlaceholderText(/Search by name/), 'Curd');
        expect(screen.getByText('Curd 1')).toBeInTheDocument();
        expect(screen.getByText(/Page/).textContent).toMatch(/Page 1 of 1/);
    });
});

describe('Products — create', () => {
    const openModal = async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add Product/ }));
        return document.querySelector('.fixed.inset-0.z-50 form').parentElement;
    };

    it('opens an empty form with Liters preselected and only active categories', async () => {
        const modal = await openModal();
        expect(within(modal).getByText('Add New Product')).toBeInTheDocument();
        expect(fieldByLabel(modal, 'Name')).toHaveValue('');
        expect(fieldByLabel(modal, 'Unit')).toHaveValue('Liters');
        const options = Array.from(fieldByLabel(modal, 'Category').options).map((o) => o.textContent);
        expect(options).toEqual(['Select a category', 'Milk', 'Dahi']);
        expect(within(modal).queryByText('Active')).not.toBeInTheDocument();
    });

    it('posts the form (category id as a number) and refreshes the list', async () => {
        const modal = await openModal();
        await userEvent.type(fieldByLabel(modal, 'Name'), 'Paneer');
        await userEvent.selectOptions(fieldByLabel(modal, 'Category'), '2');
        await userEvent.type(fieldByLabel(modal, 'Type'), 'Fresh');
        await userEvent.selectOptions(fieldByLabel(modal, 'Unit'), 'Kilograms');
        const callsBefore = api.get.mock.calls.length;
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/products', {
            name: 'Paneer', category_id: 2, type: 'Fresh', unit: 'Kilograms',
        }));
        expect(await screen.findByText('Product created successfully')).toBeInTheDocument();
        expect(document.querySelector('.fixed.inset-0.z-50 form')).toBeNull();
        expect(api.get.mock.calls.length).toBeGreaterThan(callsBefore);
    });

    it('sends category_id null when none is chosen', async () => {
        const modal = await openModal();
        await userEvent.type(fieldByLabel(modal, 'Name'), 'Loose');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(api.post).toHaveBeenCalled());
        expect(api.post.mock.calls[0][1].category_id).toBeNull();
    });

    it('requires a name (native validation blocks the request)', async () => {
        const modal = await openModal();
        expect(fieldByLabel(modal, 'Name')).toBeRequired();
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        expect(api.post).not.toHaveBeenCalled();
    });

    it('shows the server error and keeps the form open', async () => {
        api.post.mockRejectedValue(apiError(400, 'A product with that name already exists'));
        const modal = await openModal();
        await userEvent.type(fieldByLabel(modal, 'Name'), 'Dup');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        expect(await screen.findByText('A product with that name already exists')).toBeInTheDocument();
        expect(document.querySelector('.fixed.inset-0.z-50 form')).not.toBeNull();
    });

    it('falls back to a generic message', async () => {
        api.post.mockRejectedValue(new Error('x'));
        const modal = await openModal();
        await userEvent.type(fieldByLabel(modal, 'Name'), 'X');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        expect(await screen.findByText('Failed to save product')).toBeInTheDocument();
    });

    it('Cancel closes without saving', async () => {
        const modal = await openModal();
        await userEvent.click(within(modal).getByRole('button', { name: 'Cancel' }));
        expect(document.querySelector('.fixed.inset-0.z-50 form')).toBeNull();
        expect(api.post).not.toHaveBeenCalled();
    });
});

describe('Products — edit', () => {
    const editRow = async (name) => {
        await mount();
        await userEvent.click(within(screen.getByText(name).closest('tr')).getAllByRole('button')[0]);
        return document.querySelector('.fixed.inset-0.z-50 form').parentElement;
    };

    it('pre-fills the form including the Active checkbox', async () => {
        const modal = await editRow('Curd');
        expect(within(modal).getByText('Edit Product')).toBeInTheDocument();
        expect(fieldByLabel(modal, 'Name')).toHaveValue('Curd');
        expect(fieldByLabel(modal, 'Category')).toHaveValue('2');
        expect(fieldByLabel(modal, 'Type')).toHaveValue('Set');
        expect(within(modal).getByRole('checkbox')).toBeChecked();
    });

    it('PUTs the changes to the product id', async () => {
        const modal = await editRow('Curd');
        const name = fieldByLabel(modal, 'Name');
        await userEvent.clear(name);
        await userEvent.type(name, 'Thick Curd');
        await userEvent.click(within(modal).getByRole('checkbox'));
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/products/2', expect.objectContaining({
            name: 'Thick Curd', category_id: 2, type: 'Set', unit: 'Liters', is_active: false,
        })));
        expect(await screen.findByText('Product updated successfully')).toBeInTheDocument();
    });

    // Known gap (see audit): products created without a type have type = null in the DB, the edit form
    // forwards that null and the server schema (z.string().optional()) rejects it with a 400.
    it.fails('editing a product that has no type sends a payload the API accepts (no null type)', async () => {
        products = [product(1, { name: 'Typeless', type: null })];
        const modal = await editRow('Typeless');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(api.put).toHaveBeenCalled());
        expect(api.put.mock.calls[0][1].type).not.toBeNull();
    });

    it('opening Add after Edit resets the form', async () => {
        await editRow('Curd');
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        await userEvent.click(screen.getByRole('button', { name: /Add Product/ }));
        const modal = document.querySelector('.fixed.inset-0.z-50 form').parentElement;
        expect(fieldByLabel(modal, 'Name')).toHaveValue('');
        expect(within(modal).getByText('Add New Product')).toBeInTheDocument();
    });
});

describe('Products — archive', () => {
    const archive = async (name) => {
        await mount();
        await userEvent.click(within(screen.getByText(name).closest('tr')).getAllByRole('button')[1]);
    };

    it('asks for confirmation naming the product, then archives it', async () => {
        await archive('Toned Milk');
        expect(screen.getByText('Archive Product')).toBeInTheDocument();
        expect(screen.getByText(/archive "Toned Milk"/)).toBeInTheDocument();
        expect(api.delete).not.toHaveBeenCalled();
        await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
        await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/products/1'));
        expect(await screen.findByText('Product archived successfully')).toBeInTheDocument();
    });

    it('cancelling leaves the product alone', async () => {
        await archive('Toned Milk');
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(api.delete).not.toHaveBeenCalled();
    });

    it('reports failures', async () => {
        api.delete.mockRejectedValue(new Error('x'));
        await archive('Toned Milk');
        await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
        expect(await screen.findByText('Failed to delete product')).toBeInTheDocument();
    });
});
