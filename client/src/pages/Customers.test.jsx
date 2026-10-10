import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() } }));
import api from '../api/axios';
import Customers from './Customers';
import { renderAt, fieldByLabel, apiError } from '../test/helpers';

const cust = (id, extra = {}) => ({ id, name: `Customer ${id}`, mobile: `98000000${id}`, balance: 0, is_active: true, ...extra });
let payload;
const modalEl = () => document.querySelector('.fixed.inset-0.z-50 form')?.parentElement;

const mount = async () => {
    renderAt(<Customers />, { route: '/customers', path: '/customers' });
    await screen.findByText('Customer Credit');
    await screen.findByText(payload.customers[0].name);
};

beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    payload = {
        customers: [cust(1, { balance: 1500.5 }), cust(2, { mobile: null }), cust(3, { name: 'Zed', balance: 20 })],
        total_outstanding: 1520.5,
    };
    api.get.mockImplementation(async () => ({ data: structuredClone(payload) }));
    api.post.mockResolvedValue({}); api.delete.mockResolvedValue({}); api.patch.mockResolvedValue({});
});

describe('Customers — list', () => {
    it('shows the total outstanding and each balance in rupees', async () => {
        await mount();
        expect(screen.getByText('₹1,520.50')).toBeInTheDocument();
        const row = screen.getByText('Customer 1').closest('tr');
        expect(within(row).getByText('₹1,500.50')).toBeInTheDocument();
        expect(within(row).getByText('₹1,500.50').className).toMatch(/text-red-600/);
        expect(within(screen.getByText('Customer 2').closest('tr')).getByText('₹0.00').className).toMatch(/text-green-600/);
    });

    it('dashes missing mobile numbers and links to each ledger', async () => {
        await mount();
        expect(within(screen.getByText('Customer 2').closest('tr')).getByText('—')).toBeInTheDocument();
        expect(within(screen.getByText('Customer 1').closest('tr')).getByRole('link', { name: /Ledger/ })).toHaveAttribute('href', '/customers/1');
    });

    it('requests active customers only by default and includes deleted ones on demand', async () => {
        await mount();
        expect(api.get).toHaveBeenCalledWith('/api/customers', { params: { include_inactive: false } });
        await userEvent.click(screen.getByLabelText('Show deleted customers'));
        await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/customers', { params: { include_inactive: true } }));
    });

    it('filters by name or mobile', async () => {
        await mount();
        const box = screen.getByPlaceholderText('Search by name or mobile...');
        await userEvent.type(box, 'zed');
        expect(screen.queryByText('Customer 1')).not.toBeInTheDocument();
        await userEvent.clear(box);
        await userEvent.type(box, '980000001');
        expect(screen.getByText('Customer 1')).toBeInTheDocument();
        expect(screen.queryByText('Zed')).not.toBeInTheDocument();
    });

    it('shows an empty state', async () => {
        payload = { customers: [], total_outstanding: 0 };
        renderAt(<Customers />, { route: '/customers', path: '/customers' });
        expect(await screen.findByText('No customers found')).toBeInTheDocument();
    });

    it('shows the server error if loading fails', async () => {
        api.get.mockRejectedValue(apiError(500, 'Ledger unavailable'));
        renderAt(<Customers />, { route: '/customers', path: '/customers' });
        expect(await screen.findByText('Ledger unavailable')).toBeInTheDocument();
    });

    it('marks deleted customers and offers Restore instead of Delete', async () => {
        payload.customers.push(cust(9, { name: 'Gone', is_active: false }));
        await mount();
        const row = screen.getByText('Gone').closest('tr');
        expect(within(row).getByText('Deleted')).toBeInTheDocument();
        expect(within(row).getByLabelText('Restore Gone')).toBeInTheDocument();
        expect(within(row).queryByLabelText('Delete Gone')).not.toBeInTheDocument();
    });
});

describe('Customers — create', () => {
    const open = async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add Customer/ }));
        return modalEl();
    };

    it('posts name, mobile and numeric opening balance', async () => {
        const modal = await open();
        await userEvent.type(fieldByLabel(modal, 'Name'), 'Ravi');
        await userEvent.type(fieldByLabel(modal, 'Mobile (optional)'), '9123456780');
        await userEvent.type(fieldByLabel(modal, 'Opening balance owed (₹, optional)'), '250.75');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers', { name: 'Ravi', mobile: '9123456780', opening_balance: 250.75 }));
        expect(await screen.findByText('Customer created successfully')).toBeInTheDocument();
        expect(modalEl()).toBeUndefined();
    });

    it('omits empty mobile and opening balance', async () => {
        const modal = await open();
        await userEvent.type(fieldByLabel(modal, 'Name'), 'Plain');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(api.post).toHaveBeenCalled());
        expect(api.post.mock.calls[0][1]).toEqual({ name: 'Plain', mobile: undefined });
    });

    it('requires a name, limits lengths, and restricts opening balance to positive amounts', async () => {
        const modal = await open();
        expect(fieldByLabel(modal, 'Name')).toBeRequired();
        expect(fieldByLabel(modal, 'Name')).toHaveAttribute('maxlength', '255');
        expect(fieldByLabel(modal, 'Mobile (optional)')).toHaveAttribute('maxlength', '20');
        expect(fieldByLabel(modal, 'Opening balance owed (₹, optional)')).toHaveAttribute('min', '0.01');
    });

    it('shows server errors (duplicate names) and keeps the form', async () => {
        api.post.mockRejectedValue(apiError(400, 'An active customer with this name already exists'));
        const modal = await open();
        await userEvent.type(fieldByLabel(modal, 'Name'), 'Dup');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        expect(await screen.findByText('An active customer with this name already exists')).toBeInTheDocument();
        expect(modalEl()).toBeDefined();
    });

    it('falls back to a generic error; Cancel closes', async () => {
        api.post.mockRejectedValue(new Error('x'));
        const modal = await open();
        await userEvent.type(fieldByLabel(modal, 'Name'), 'X');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));
        expect(await screen.findByText('Failed to create customer')).toBeInTheDocument();
        await userEvent.click(within(modalEl()).getByRole('button', { name: 'Cancel' }));
        expect(modalEl()).toBeUndefined();
    });
});

describe('Customers — delete / restore', () => {
    it('confirms with the customer name and the unpaid-balance rule, then deletes', async () => {
        await mount();
        await userEvent.click(screen.getByLabelText('Delete Customer 2'));
        expect(screen.getByText(/Delete "Customer 2"\?/)).toBeInTheDocument();
        expect(screen.getByText(/unpaid balance cannot be deleted/)).toBeInTheDocument();
        expect(api.delete).not.toHaveBeenCalled();
        await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
        await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/customers/2'));
        expect(await screen.findByText('Customer deleted')).toBeInTheDocument();
    });

    it('surfaces the server refusal for customers with a balance', async () => {
        api.delete.mockRejectedValue(apiError(400, 'Customer has an unpaid balance'));
        await mount();
        await userEvent.click(screen.getByLabelText('Delete Customer 1'));
        await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
        expect(await screen.findByText('Customer has an unpaid balance')).toBeInTheDocument();
    });

    it('cancel does nothing', async () => {
        await mount();
        await userEvent.click(screen.getByLabelText('Delete Customer 2'));
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(api.delete).not.toHaveBeenCalled();
    });

    it('restores a deleted customer', async () => {
        payload.customers.push(cust(9, { name: 'Gone', is_active: false }));
        await mount();
        await userEvent.click(screen.getByLabelText('Restore Gone'));
        await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/customers/9/restore'));
        expect(await screen.findByText('Customer restored')).toBeInTheDocument();
    });

    it('reports restore failures with the generic fallback', async () => {
        api.patch.mockRejectedValue(new Error('x'));
        payload.customers.push(cust(9, { name: 'Gone', is_active: false }));
        await mount();
        await userEvent.click(screen.getByLabelText('Restore Gone'));
        expect(await screen.findByText('Failed to restore customer')).toBeInTheDocument();
    });
});
