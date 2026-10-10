import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
import api from '../api/axios';
import CustomerLedger from './CustomerLedger';
import { renderAt, fieldByLabel, apiError } from '../test/helpers';

const entry = (id, type, amount, extra = {}) => ({
    id, type, amount, signed_amount: type === 'PAYMENT' ? -amount : amount, entry_date: '2026-04-01T00:00:00.000Z',
    note: null, payment_mode: null, is_reversed: false, running_balance: 0, ...extra,
});
let ledger;
const modalEl = () => document.querySelector('.fixed.inset-0.z-50 form')?.parentElement;

const mount = async () => {
    renderAt(<CustomerLedger />, { route: '/customers/7', path: '/customers/:id' });
    await screen.findByText('Ravi');
};

beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    ledger = {
        customer: { id: 7, name: 'Ravi', mobile: '9123456780', is_active: true },
        balance: 700,
        entries: [
            entry(1, 'OPENING', 1000, { running_balance: 1000, entry_date: '2026-03-01T00:00:00.000Z' }),
            entry(2, 'PAYMENT', 300, { running_balance: 700, payment_mode: 'UPI', note: 'part payment', entry_date: '2026-04-01T00:00:00.000Z' }),
        ],
    };
    api.get.mockImplementation(async () => ({ data: structuredClone(ledger) }));
    api.post.mockResolvedValue({});
});

describe('CustomerLedger — display', () => {
    it('loads the ledger for the route id and shows name, mobile and balance', async () => {
        await mount();
        expect(api.get).toHaveBeenCalledWith('/api/customers/7/ledger');
        expect(screen.getByText('9123456780')).toBeInTheDocument();
        const balance = screen.getByText('Balance owed').nextElementSibling;
        expect(balance).toHaveTextContent('₹700.00');
        expect(balance.className).toMatch(/text-red-600/);
    });

    it('lists entries newest first with type, mode, note, signed amount and running balance', async () => {
        await mount();
        const rows = document.querySelectorAll('tbody tr');
        expect(rows).toHaveLength(2);
        expect(within(rows[0]).getByText('Payment received')).toBeInTheDocument();
        expect(within(rows[0]).getByText('(UPI)')).toBeInTheDocument();
        expect(within(rows[0]).getByText('part payment')).toBeInTheDocument();
        expect(within(rows[0]).getByText('−₹300.00')).toBeInTheDocument();
        expect(within(rows[0]).getByText('₹700.00')).toBeInTheDocument();
        expect(within(rows[0]).getByText('01 Apr 2026')).toBeInTheDocument();
        expect(within(rows[1]).getByText('Opening balance')).toBeInTheDocument();
        expect(within(rows[1]).getByText('+₹1,000.00')).toBeInTheDocument();
    });

    it('a zero balance is shown in green', async () => {
        ledger.balance = 0;
        await mount();
        expect(screen.getByText('Balance owed').nextElementSibling.className).toMatch(/text-green-600/);
    });

    it('empty ledgers show a placeholder', async () => {
        ledger.entries = [];
        await mount();
        expect(screen.getByText('No entries yet')).toBeInTheDocument();
    });

    it('marks reversed entries and hides their reverse button; reversal rows have none', async () => {
        ledger.entries = [
            entry(1, 'CREDIT_GIVEN', 100, { is_reversed: true }),
            entry(2, 'REVERSAL', 100, { signed_amount: -100 }),
            entry(3, 'CREDIT_GIVEN', 50),
        ];
        await mount();
        expect(screen.getByText('Reversed')).toBeInTheDocument();
        expect(screen.getAllByLabelText('Reverse entry')).toHaveLength(1);
    });

    it('links back to the customer list', async () => {
        await mount();
        expect(screen.getByRole('link', { name: /Back to customers/ })).toHaveAttribute('href', '/customers');
    });

    it('shows the server error when the ledger cannot be loaded', async () => {
        api.get.mockRejectedValue(apiError(404, 'Customer not found'));
        renderAt(<CustomerLedger />, { route: '/customers/7', path: '/customers/:id' });
        expect(await screen.findByText('Customer not found')).toBeInTheDocument();
    });
});

describe('CustomerLedger — deleted customers are read-only', () => {
    it('shows a Deleted badge and no action buttons', async () => {
        ledger.customer.is_active = false;
        await mount();
        expect(screen.getByText('Deleted')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Record Payment/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Add Credit/ })).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Reverse entry')).not.toBeInTheDocument();
    });
});

describe('CustomerLedger — add credit', () => {
    it('posts a CREDIT_GIVEN entry without a payment mode', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add Credit/ }));
        const modal = modalEl();
        expect(within(modal).getByText('Add Credit', { selector: 'h3' })).toBeInTheDocument();
        expect(within(modal).queryByText('Payment mode')).not.toBeInTheDocument();
        await userEvent.type(fieldByLabel(modal, 'Amount (₹)'), '125.5');
        await userEvent.type(fieldByLabel(modal, 'Note (optional)'), 'milk on credit');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(api.post).toHaveBeenCalled());
        const [url, body] = api.post.mock.calls[0];
        expect(url).toBe('/api/customers/7/entries');
        expect(body).toMatchObject({ type: 'CREDIT_GIVEN', amount: 125.5, note: 'milk on credit' });
        expect(body.entry_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(body).not.toHaveProperty('payment_mode');
        expect(await screen.findByText('Credit recorded')).toBeInTheDocument();
        expect(modalEl()).toBeUndefined();
    });

    it('defaults the date to today (India) and forbids future dates', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add Credit/ }));
        const date = fieldByLabel(modalEl(), 'Date');
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        expect(date).toHaveValue(today);
        expect(date).toHaveAttribute('max', today);
    });

    it('requires a positive amount', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add Credit/ }));
        const amount = fieldByLabel(modalEl(), 'Amount (₹)');
        expect(amount).toBeRequired();
        expect(amount).toHaveAttribute('min', '0.01');
        expect(amount).not.toHaveAttribute('max');
    });
});

describe('CustomerLedger — record payment', () => {
    it('is disabled when nothing is owed', async () => {
        ledger.balance = 0;
        await mount();
        expect(screen.getByRole('button', { name: /Record Payment/ })).toBeDisabled();
    });

    it('caps the amount at the outstanding balance and sends the payment mode', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Record Payment/ }));
        const modal = modalEl();
        expect(within(modal).getByText('Currently owed: ₹700.00')).toBeInTheDocument();
        const amount = fieldByLabel(modal, 'Amount (₹)');
        expect(amount).toHaveAttribute('max', '700');
        await userEvent.type(amount, '200');
        const mode = fieldByLabel(modal, 'Payment mode');
        expect(Array.from(mode.options).map((o) => o.value)).toEqual(['CASH', 'UPI', 'BANK']);
        await userEvent.selectOptions(mode, 'BANK');
        await userEvent.click(within(modal).getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(api.post).toHaveBeenCalled());
        expect(api.post.mock.calls[0][1]).toMatchObject({ type: 'PAYMENT', amount: 200, payment_mode: 'BANK' });
        expect(await screen.findByText('Payment recorded')).toBeInTheDocument();
    });

    it('shows server rejections (e.g. overpayment) and keeps the form open', async () => {
        api.post.mockRejectedValue(apiError(400, 'Payment exceeds the amount owed'));
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Record Payment/ }));
        await userEvent.type(fieldByLabel(modalEl(), 'Amount (₹)'), '100');
        await userEvent.click(within(modalEl()).getByRole('button', { name: 'Save' }));
        expect(await screen.findByText('Payment exceeds the amount owed')).toBeInTheDocument();
        expect(modalEl()).toBeDefined();
    });

    it('falls back to a generic failure message; Cancel closes', async () => {
        api.post.mockRejectedValue(new Error('x'));
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Record Payment/ }));
        await userEvent.type(fieldByLabel(modalEl(), 'Amount (₹)'), '100');
        await userEvent.click(within(modalEl()).getByRole('button', { name: 'Save' }));
        expect(await screen.findByText('Failed to save entry. Please try again.')).toBeInTheDocument();
        await userEvent.click(within(modalEl()).getByRole('button', { name: 'Cancel' }));
        expect(modalEl()).toBeUndefined();
    });
});

describe('CustomerLedger — reverse', () => {
    const reverseFirst = async () => {
        await mount();
        await userEvent.click(within(document.querySelectorAll('tbody tr')[0]).getByLabelText('Reverse entry'));
    };

    it('confirms with a description of the entry, then posts the reversal', async () => {
        await reverseFirst();
        expect(screen.getByText(/Reverse this payment received of ₹300\.00/)).toBeInTheDocument();
        expect(api.post).not.toHaveBeenCalled();
        await userEvent.click(screen.getByRole('button', { name: 'Reverse' }));
        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers/7/entries/2/reverse', {}));
        expect(await screen.findByText('Entry reversed')).toBeInTheDocument();
    });

    it('reports failures; cancel does nothing', async () => {
        await reverseFirst();
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(api.post).not.toHaveBeenCalled();

        api.post.mockRejectedValue(apiError(400, 'Reversal would make the balance negative'));
        await userEvent.click(within(document.querySelectorAll('tbody tr')[0]).getByLabelText('Reverse entry'));
        await userEvent.click(screen.getByRole('button', { name: 'Reverse' }));
        expect(await screen.findByText('Reversal would make the balance negative')).toBeInTheDocument();
    });

    it('falls back to a generic reversal error', async () => {
        api.post.mockRejectedValue(new Error('x'));
        await reverseFirst();
        await userEvent.click(screen.getByRole('button', { name: 'Reverse' }));
        expect(await screen.findByText('Failed to reverse entry.')).toBeInTheDocument();
    });
});
