import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import Rates from './Rates';
import { ADMIN, SUPER_ADMIN, SALESPERSON, fieldByLabel, apiError } from '../test/helpers';

const MILK_CAT = { id: 1, name: 'Milk', display_order: 1 };
const DAHI_CAT = { id: 2, name: 'Dahi', display_order: 2 };
const prod = (id, name, category, extra = {}) => ({ id, name, type: null, category, display_order: id, ...extra });
const rate = (id, product, extra = {}) => ({
    id, product_id: product.id, product, purchase_price: '40.00', selling_price: '50.00', profit: 10,
    effective_date: '2026-04-03T00:00:00.000Z', is_current: true, ...extra,
});

let products;
let rates;
const modalEl = () => document.querySelector('.fixed.inset-0.z-50 form')?.parentElement;

const mount = async () => {
    render(<Rates />);
    await screen.findByText('Rate Sheet');
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
};

beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    products = [prod(1, 'Toned Milk', MILK_CAT), prod(2, 'Curd', DAHI_CAT)];
    rates = [rate(10, products[0]), rate(11, products[1], { selling_price: '90.50', purchase_price: '70.00', profit: 20.5 })];
    api.get.mockImplementation(async (url) => {
        if (url === '/api/rates') return { data: structuredClone(rates) };
        if (url === '/api/products?active=true') return { data: structuredClone(products) };
        throw new Error(`unexpected GET ${url}`);
    });
    api.post.mockResolvedValue({}); api.put.mockResolvedValue({}); api.delete.mockResolvedValue({});
    useAuth.mockReturnValue({ user: ADMIN });
});

describe('Rates — admin view', () => {
    it('shows purchase price, selling price, profit and effective date grouped by category', async () => {
        await mount();
        const row = (await screen.findByText('Curd')).closest('tr');
        expect(within(row).getByText('₹70.00')).toBeInTheDocument();
        expect(within(row).getByText('₹90.50')).toBeInTheDocument();
        expect(within(row).getByText('₹20.50')).toBeInTheDocument();
        const groups = Array.from(document.querySelectorAll('tr.bg-gray-100 td')).map((t) => t.textContent.trim());
        expect(groups).toEqual(['Milk', 'Dahi']);
        expect(screen.getByRole('columnheader', { name: 'Purchase Price' })).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
    });

    it('defaults missing profit to ₹0.00', async () => {
        rates[0].profit = undefined;
        await mount();
        expect(within((await screen.findByText('Toned Milk')).closest('tr')).getByText('₹0.00')).toBeInTheDocument();
    });

    it('skips rates whose product is no longer active', async () => {
        rates.push(rate(12, { id: 99, name: 'Ghost' }, { product_id: 99 }));
        await mount();
        await screen.findByText('Curd');
        expect(screen.queryByText('Ghost')).not.toBeInTheDocument();
    });

    it('shows an error if loading fails', async () => {
        api.get.mockRejectedValue(new Error('down'));
        render(<Rates />);
        expect(await screen.findByText('Failed to load rates. Please refresh.')).toBeInTheDocument();
    });

    it('filters by product name or type', async () => {
        products[1].type = 'Set Curd';
        await mount();
        const box = screen.getByPlaceholderText('Search by product name...');
        await userEvent.type(box, 'toned');
        expect(screen.queryByText('Curd')).not.toBeInTheDocument();
        await userEvent.clear(box);
        await userEvent.type(box, 'set');
        expect(screen.getByText('Curd')).toBeInTheDocument();
        expect(screen.queryByText('Toned Milk')).not.toBeInTheDocument();
    });

    it('paginates by whole categories', async () => {
        products = [
            ...Array.from({ length: 7 }, (_, i) => prod(i + 1, `Milk ${i + 1}`, MILK_CAT)),
            ...Array.from({ length: 5 }, (_, i) => prod(i + 8, `Curd ${i + 1}`, DAHI_CAT)),
        ];
        rates = products.map((p) => rate(p.id, p));
        await mount();
        await screen.findByText('Milk 1');
        expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 1 to 7 of 12 results/);
        expect(screen.queryByText('Curd 1')).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Next/ }));
        expect(screen.getByText('Curd 1')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Next/ })).toBeDisabled();
    });
});

describe('Rates — salesperson view', () => {
    beforeEach(() => {
        useAuth.mockReturnValue({ user: SALESPERSON });
        // The server strips purchase_price and profit for non-admins
        rates = rates.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !['purchase_price', 'profit'].includes(k))));
    });

    it('hides purchase price, profit, actions and the update button', async () => {
        await mount();
        await screen.findByText('Curd');
        expect(screen.queryByRole('columnheader', { name: 'Purchase Price' })).not.toBeInTheDocument();
        expect(screen.queryByRole('columnheader', { name: 'Profit' })).not.toBeInTheDocument();
        expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Update Rates/ })).not.toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: 'Selling Price' })).toBeInTheDocument();
        expect(document.body.textContent).not.toContain('70.00');
    });
});

describe('Rates — create', () => {
    const open = async () => {
        await mount();
        await userEvent.click(await screen.findByRole('button', { name: /Update Rates/ }));
        return modalEl();
    };

    it('preselects the first product and defaults the date to today (India)', async () => {
        const modal = await open();
        expect(within(modal).getByText('Add New Rate')).toBeInTheDocument();
        expect(fieldByLabel(modal, 'Product')).toHaveValue('1');
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        expect(fieldByLabel(modal, 'Effective Date')).toHaveValue(today);
        expect(fieldByLabel(modal, 'Effective Date')).toHaveAttribute('max', today);
    });

    it('regular admins cannot choose past dates; super admins can', async () => {
        const modal = await open();
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        expect(fieldByLabel(modal, 'Effective Date')).toHaveAttribute('min', today);
        expect(within(modal).getByText('Only super admins can set past dates')).toBeInTheDocument();
    });

    it('super admins get an unrestricted minimum date and no restriction hint', async () => {
        useAuth.mockReturnValue({ user: SUPER_ADMIN });
        const modal = await open();
        expect(fieldByLabel(modal, 'Effective Date')).not.toHaveAttribute('min');
        expect(within(modal).queryByText('Only super admins can set past dates')).not.toBeInTheDocument();
    });

    it('posts numeric prices and ids', async () => {
        const modal = await open();
        await userEvent.selectOptions(fieldByLabel(modal, 'Product'), '2');
        await userEvent.type(fieldByLabel(modal, 'Purchase Price'), '70.5');
        await userEvent.type(fieldByLabel(modal, 'Selling Price'), '95');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(api.post).toHaveBeenCalled());
        const [url, body] = api.post.mock.calls[0];
        expect(url).toBe('/api/rates');
        expect(body).toMatchObject({ product_id: 2, purchase_price: 70.5, selling_price: 95 });
        expect(typeof body.effective_date).toBe('string');
        expect(await screen.findByText('Rate added successfully')).toBeInTheDocument();
        expect(modalEl()).toBeUndefined();
    });

    it('requires product and both prices', async () => {
        const modal = await open();
        expect(fieldByLabel(modal, 'Product')).toBeRequired();
        expect(fieldByLabel(modal, 'Purchase Price')).toBeRequired();
        expect(fieldByLabel(modal, 'Selling Price')).toBeRequired();
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        expect(api.post).not.toHaveBeenCalled();
    });

    it('shows the server error and keeps the dialog open', async () => {
        api.post.mockRejectedValue(apiError(403, 'Only super administrators can set effective dates in the past'));
        const modal = await open();
        await userEvent.type(fieldByLabel(modal, 'Purchase Price'), '1');
        await userEvent.type(fieldByLabel(modal, 'Selling Price'), '2');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        expect(await screen.findByText(/Only super administrators/)).toBeInTheDocument();
        expect(modalEl()).toBeDefined();
    });

    it('falls back to a generic failure message', async () => {
        api.post.mockRejectedValue(new Error('x'));
        const modal = await open();
        await userEvent.type(fieldByLabel(modal, 'Purchase Price'), '1');
        await userEvent.type(fieldByLabel(modal, 'Selling Price'), '2');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        expect(await screen.findByText('Failed to save rate')).toBeInTheDocument();
    });

    it('Cancel closes the dialog', async () => {
        const modal = await open();
        await userEvent.click(within(modal).getByRole('button', { name: 'Cancel' }));
        expect(modalEl()).toBeUndefined();
    });
});

describe('Rates — edit', () => {
    it('locks the product selector and PUTs the new prices', async () => {
        await mount();
        await userEvent.click(within((await screen.findByText('Curd')).closest('tr')).getAllByRole('button')[0]);
        const modal = modalEl();
        expect(within(modal).getByText('Edit Rate')).toBeInTheDocument();
        expect(fieldByLabel(modal, 'Product')).toBeDisabled();
        expect(fieldByLabel(modal, 'Selling Price')).toHaveValue(90.5);

        await userEvent.clear(fieldByLabel(modal, 'Selling Price'));
        await userEvent.type(fieldByLabel(modal, 'Selling Price'), '99');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(api.put).toHaveBeenCalled());
        const [url, body] = api.put.mock.calls[0];
        expect(url).toBe('/api/rates/11');
        expect(body).toMatchObject({ product_id: 2, purchase_price: 70, selling_price: 99, is_current: true });
        expect(await screen.findByText('Rate updated successfully')).toBeInTheDocument();
    });
});

describe('Rates — delete', () => {
    const openDelete = async () => {
        await mount();
        await userEvent.click(within((await screen.findByText('Curd')).closest('tr')).getAllByRole('button')[1]);
    };

    it('confirms by product name, then deletes', async () => {
        await openDelete();
        expect(screen.getByText(/remove the rate for "Curd"/)).toBeInTheDocument();
        expect(api.delete).not.toHaveBeenCalled();
        await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
        await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/rates/11'));
        expect(await screen.findByText('Rate deleted successfully')).toBeInTheDocument();
    });

    it('cancel does nothing; failures are reported', async () => {
        await openDelete();
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(api.delete).not.toHaveBeenCalled();
        api.delete.mockRejectedValue(new Error('x'));
        await userEvent.click(within(screen.getByText('Curd').closest('tr')).getAllByRole('button')[1]);
        await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
        expect(await screen.findByText('Failed to delete rate')).toBeInTheDocument();
    });
});
