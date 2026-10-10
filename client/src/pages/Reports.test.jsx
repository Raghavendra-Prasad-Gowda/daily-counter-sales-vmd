import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn() } }));
import api from '../api/axios';
import Reports from './Reports';

// "Today" is 3 Apr 2026 (India), so the default report day is 2 Apr 2026
const YESTERDAY = '2026-04-02';

const item = (name, category, extra = {}) => ({
    id: name, productName: name, productType: '', unit: 'pkt', category, category_display_order: category === 'Milk' ? 1 : 2,
    product_display_order: 1, total_flow: 50, sold_qty: 40, night_stock: 10, price: 50, total_sales: 2000, total_profit: 400, ...extra,
});
let counter;
let salespersons;
let users;
const reportCalls = () => api.get.mock.calls.map(([u]) => u).filter((u) => u.startsWith('/api/reports'));

const dateInputs = () => document.querySelectorAll('input[type="date"]');
const loaded = () => waitFor(() => expect(screen.queryByText('Loading report…')).not.toBeInTheDocument());

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-04-03T06:30:00Z') });
    Object.values(api).forEach((fn) => fn.mockReset());
    window.print = vi.fn();
    counter = {
        date: YESTERDAY, totalAmount: 5000, totalProfit: 1000, days: 1,
        items: [
            item('Toned', 'Milk', { productType: 'Toned Milk', product_display_order: 2 }),
            item('Full Cream', 'Milk', { total_sales: 3000, total_profit: 600, product_display_order: 1 }),
            item('Curd', 'Dahi', { total_sales: 0, sold_qty: 0 }), // zero row → hidden
            item('Ghee', 'Dahi', { sold_qty: 3, total_sales: 1500, total_profit: 300 }),
        ],
    };
    users = [{ id: 1, username: 'boss', role: 'admin' }, { id: 10, username: 'amy', role: 'salesperson' }, { id: 20, username: 'bob', role: 'salesperson' }];
    salespersons = {
        days: 1,
        salespersons: [
            { userId: 10, username: 'amy', totalSales: 800, totalProfit: 160, products: [
                { productName: 'Toned', unit: 'pkt', category: 'Milk', category_display_order: 1, sold_qty: 16, price: 50, total_sales: 800, total_profit: 160 },
                { productName: 'Zero', unit: 'pkt', category: 'Milk', category_display_order: 1, sold_qty: 0, price: 50, total_sales: 0, total_profit: 0 },
            ] },
            { userId: 20, username: 'bob', totalSales: 0, totalProfit: 0, products: [] },
        ],
    };
    api.get.mockImplementation(async (url) => {
        if (url === '/api/users') return { data: structuredClone(users) };
        if (url.startsWith('/api/reports/salespersons/')) return { data: structuredClone(salespersons) };
        if (url.startsWith('/api/reports/daily/')) return { data: structuredClone(counter) };
        throw new Error(`unexpected ${url}`);
    });
});
afterEach(() => vi.useRealTimers());

const mount = async () => {
    render(<Reports />);
    await screen.findByText('Reports');
    await loaded();
};

describe('Reports — tabs', () => {
    it('starts on the counter report and switches to the salesperson report', async () => {
        await mount();
        expect(screen.getByText('Period Summary')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Salesperson Report/ }));
        await waitFor(() => expect(reportCalls().some((u) => u.startsWith('/api/reports/salespersons/'))).toBe(true));
        expect(screen.queryByText('Period Summary')).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Counter Sales Report/ }));
        expect(await screen.findByText('Period Summary')).toBeInTheDocument();
    });
});

describe('Reports — counter sales report', () => {
    it('defaults to yesterday as a single day and forbids selecting today', async () => {
        await mount();
        expect(reportCalls()).toEqual([`/api/reports/daily/${YESTERDAY}`]);
        const [from, to] = dateInputs();
        expect(from).toHaveValue(YESTERDAY);
        expect(to).toHaveValue(YESTERDAY);
        expect(from).toHaveAttribute('max', YESTERDAY);
        expect(to).toHaveAttribute('max', YESTERDAY);
        expect(to).toHaveAttribute('min', YESTERDAY);
    });

    it('labels a single day in full and a range compactly', async () => {
        await mount();
        expect(screen.getAllByText(/Thursday, 2 April 2026/).length).toBeGreaterThan(0); // screen pill + print header
        fireEvent.change(dateInputs()[0], { target: { value: '2026-03-30' } });
        expect((await screen.findAllByText(/30 Mar 2026 — 2 Apr 2026/)).length).toBeGreaterThan(0);
    });

    it('uses the range endpoint when the dates differ', async () => {
        counter.days = 4;
        await mount();
        fireEvent.change(dateInputs()[0], { target: { value: '2026-03-30' } });
        await waitFor(() => expect(reportCalls().at(-1)).toBe(`/api/reports/daily/2026-03-30/${YESTERDAY}`));
        await loaded();
        expect(screen.getByText('4 days')).toBeInTheDocument();
        // the "Remaining stock" column only makes sense for a single day
        expect(screen.queryByText(/Remaining/)).not.toBeInTheDocument();
    });

    it('moving "From" past "To" drags "To" along; moving "To" before "From" drags "From" back', async () => {
        await mount();
        fireEvent.change(dateInputs()[0], { target: { value: '2026-03-20' } });
        await waitFor(() => expect(dateInputs()[1]).toHaveValue(YESTERDAY));
        fireEvent.change(dateInputs()[1], { target: { value: '2026-03-10' } });
        await waitFor(() => {
            expect(dateInputs()[0]).toHaveValue('2026-03-10');
            expect(dateInputs()[1]).toHaveValue('2026-03-10');
        });
    });

    it('shows the period summary: totals and "1 day"', async () => {
        await mount();
        const banner = screen.getByText('Period Summary').parentElement;
        expect(within(banner).getByText('Total Sales').nextElementSibling).toHaveTextContent('₹5,000.00');
        expect(within(banner).getByText('Total Profit').nextElementSibling).toHaveTextContent('₹1,000.00');
        expect(within(banner).getByText('1 day')).toBeInTheDocument();
    });

    it('groups by category in order, shows category totals, hides zero-sales rows', async () => {
        await mount();
        const screenTable = document.querySelector('.no-print table');
        expect(within(screenTable).queryByText('Curd')).not.toBeInTheDocument();
        const cats = Array.from(screenTable.querySelectorAll('tr.bg-gray-100 td span:first-of-type')).map((n) => n.textContent).filter((t) => ['Milk', 'Dahi'].includes(t));
        expect(cats).toEqual(['Milk', 'Dahi']);
        expect(within(screenTable).getByText('Sales: ₹5,000.00')).toBeInTheDocument(); // Milk: 2000 + 3000
        expect(within(screenTable).getByText('Sales: ₹1,500.00')).toBeInTheDocument(); // Dahi: Ghee only
    });

    it('orders products inside a category by product_display_order and prefers the product type as the label', async () => {
        await mount();
        const rows = Array.from(document.querySelectorAll('.no-print tbody tr:not(.bg-gray-100)'));
        const labels = rows.map((r) => r.querySelector('td span.block').textContent);
        expect(labels).toEqual(['Full Cream', 'Toned Milk', 'Ghee']);
    });

    it('single-day rows show received, sold, remaining, price, sales and profit', async () => {
        await mount();
        const row = within(document.querySelector('.no-print table')).getByText('Full Cream').closest('tr');
        expect(within(row).getAllByRole('cell').slice(1).map((c) => c.textContent))
            .toEqual(['50.00', '40.00', '10.00', '50.00', '₹3,000.00', '₹600.00']);
    });

    it('flags negative sold quantities', async () => {
        counter.items[0].sold_qty = -2;
        counter.items[0].total_sales = -100;
        await mount();
        expect(within(document.querySelector('.no-print table')).getByText('-2.00').className).toMatch(/text-red-600/);
    });

    it('renders a clean print-only version with a grand total', async () => {
        await mount();
        const printable = document.querySelector('.print-only');
        expect(within(printable).getByText('Counter Sales Report')).toBeInTheDocument();
        expect(within(printable).getByText('GRAND TOTAL')).toBeInTheDocument();
        expect(within(printable).getAllByText('₹5,000.00').length).toBeGreaterThan(0);
        expect(within(printable).queryByText('Curd')).not.toBeInTheDocument();
    });

    it('Print Report calls window.print', async () => {
        await mount();
        await userEvent.click(screen.getAllByRole('button', { name: /Print Report/ })[0]);
        expect(window.print).toHaveBeenCalledTimes(1);
    });

    it('shows an empty state when nothing was sold', async () => {
        counter.items = [item('Curd', 'Dahi', { sold_qty: 0, total_sales: 0 })];
        await mount();
        expect(screen.getByText('No data found for this period.')).toBeInTheDocument();
        expect(screen.queryByText('Period Summary')).not.toBeInTheDocument();
        expect(document.querySelector('.print-only')).toBeNull();
    });

    it('shows an error notification when the report cannot be loaded', async () => {
        api.get.mockRejectedValue(new Error('down'));
        render(<Reports />);
        expect(await screen.findByText('Failed to load report.')).toBeInTheDocument();
    });

    it('ignores aborted requests (e.g. when the user changes the range quickly)', async () => {
        api.get.mockRejectedValue(Object.assign(new Error('x'), { name: 'CanceledError' }));
        render(<Reports />);
        await screen.findByText('Reports');
        await waitFor(() => expect(screen.queryByText('Loading report…')).not.toBeInTheDocument());
        expect(screen.queryByText('Failed to load report.')).not.toBeInTheDocument();
    });

    it('cancels the previous request when the range changes', async () => {
        const signals = [];
        api.get.mockImplementation((url, opts) => { signals.push(opts.signal); return new Promise(() => {}); });
        render(<Reports />);
        await screen.findByText('Reports');
        fireEvent.change(dateInputs()[0], { target: { value: '2026-03-30' } });
        await waitFor(() => expect(signals).toHaveLength(2));
        expect(signals[0].aborted).toBe(true);
        expect(signals[1].aborted).toBe(false);
    });
});

describe('Reports — salesperson report', () => {
    const open = async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Salesperson Report/ }));
        await screen.findByText('Salesperson:');
        await loaded();
    };

    it('lists only non-admin users and preselects the first', async () => {
        await open();
        const select = document.querySelector('select');
        expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['amy', 'bob']);
        expect(select).toHaveValue('10');
        expect(reportCalls().at(-1)).toBe(`/api/reports/salespersons/${YESTERDAY}/${YESTERDAY}`);
    });

    it('shows the selected salesperson\'s summary and products (zero rows hidden)', async () => {
        await open();
        const banner = screen.getByText('amy — Summary').parentElement;
        expect(within(banner).getByText('Total Sales').nextElementSibling).toHaveTextContent('₹800.00');
        expect(within(banner).getByText('Total Profit').nextElementSibling).toHaveTextContent('₹160.00');
        const table = document.querySelector('.no-print table');
        expect(within(table).getByText('Toned')).toBeInTheDocument();
        expect(within(table).queryByText('Zero')).not.toBeInTheDocument();
        expect(within(within(table).getByText('Toned').closest('tr')).getAllByRole('cell').slice(1).map((c) => c.textContent))
            .toEqual(['16.00', '50.00', '₹800.00', '₹160.00']);
    });

    it('switching salesperson shows their data without a new request shape change', async () => {
        await open();
        await userEvent.selectOptions(document.querySelector('select'), '20');
        expect(await screen.findByText('No sales data for bob.')).toBeInTheDocument();
    });

    it('shows a print layout titled with the salesperson', async () => {
        await open();
        const printable = document.querySelector('.print-only');
        expect(within(printable).getByText('Salesperson Report — amy')).toBeInTheDocument();
        expect(within(printable).getByText('GRAND TOTAL')).toBeInTheDocument();
    });

    it('Print Report calls window.print', async () => {
        await open();
        await userEvent.click(screen.getAllByRole('button', { name: /Print Report/ }).at(-1));
        expect(window.print).toHaveBeenCalled();
    });

    it('does not fetch a report when there are no salespeople', async () => {
        users = [users[0]];
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Salesperson Report/ }));
        await screen.findByText('Salesperson:');
        expect(reportCalls().some((u) => u.startsWith('/api/reports/salespersons/'))).toBe(false);
    });

    it('survives the users call failing', async () => {
        api.get.mockImplementation(async (url) => {
            if (url === '/api/users') throw new Error('x');
            return { data: structuredClone(counter) };
        });
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Salesperson Report/ }));
        await screen.findByText('Salesperson:');
        expect(document.querySelector('select').options).toHaveLength(0);
    });

    it('shows an error notification when the report fails', async () => {
        api.get.mockImplementation(async (url) => {
            if (url === '/api/users') return { data: structuredClone(users) };
            if (url.startsWith('/api/reports/salespersons/')) throw new Error('x');
            return { data: structuredClone(counter) };
        });
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Salesperson Report/ }));
        expect(await screen.findByText('Failed to load report.')).toBeInTheDocument();
    });

    it('uses the range endpoint for multi-day periods and reports the day count', async () => {
        salespersons.days = 5;
        await open();
        fireEvent.change(dateInputs()[0], { target: { value: '2026-03-29' } });
        await waitFor(() => expect(reportCalls().at(-1)).toBe(`/api/reports/salespersons/2026-03-29/${YESTERDAY}`));
        expect(await screen.findByText('5 days')).toBeInTheDocument();
    });
});
