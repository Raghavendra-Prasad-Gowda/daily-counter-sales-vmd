import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn() } }));
import api from '../api/axios';
import AggregatedInventory from './AggregatedInventory';
import { apiError } from '../test/helpers';

const shift = (id, name, extra = {}) => ({
    shift_id: id, shift_name: name, is_finalized: false, finalized_at: null, finalized_by: null, user_names: [], ...extra,
});
const product = (id, name, category, extra = {}) => ({
    product_id: id, product_name: name, unit: 'pkt', category, category_order: 1,
    day_opening: 5, total_intake: 30, total_route_return: 2, final_night_stock: 2, total_sold: 35,
    selling_price: 50, purchase_price: 40, total_sales: 1750, total_profit: 350,
    shifts: [{ sold_qty: 20 }, { sold_qty: 15 }], ...extra,
});

let payload;
const mount = async () => {
    render(<AggregatedInventory />);
    await screen.findByText('Daily Sales Summary');
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());
};

beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    payload = {
        shifts: [
            shift(1, 'Morning', { is_finalized: true, finalized_at: '2026-04-03T07:30:00Z', user_names: ['amy'] }),
            shift(2, 'Midday', { is_finalized: true, finalized_by: 'boss' }),
        ],
        products: [
            product(1, 'Toned', 'Milk'),
            product(2, 'Thick Curd', 'Dahi', { category_order: 2, day_opening: 0, total_intake: 10, total_route_return: 0, final_night_stock: 1, total_sold: 9, selling_price: 80, total_sales: 720, total_profit: 180, shifts: [{ sold_qty: 4 }, { sold_qty: 5 }] }),
        ],
    };
    api.get.mockImplementation(async () => ({ data: structuredClone(payload) }));
});

describe('AggregatedInventory', () => {
    it('loads the aggregate for today (India) and forbids future dates', async () => {
        await mount();
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        expect(api.get).toHaveBeenCalledWith(`/api/inventory/daily/${today}/aggregate`);
        const date = document.querySelector('input[type="date"]');
        expect(date).toHaveValue(today);
        expect(date).toHaveAttribute('max', today);
    });

    it('reloads when the date changes', async () => {
        await mount();
        fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-03-01' } });
        await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/inventory/daily/2026-03-01/aggregate'));
    });

    it('shows shift status cards: finalized time, finalized-by fallback, pending', async () => {
        payload.shifts.push(shift(3, 'Evening'));
        await mount();
        const bar = screen.getByText('Pending finalization').closest('.flex-wrap');
        expect(within(bar).getByText('Morning')).toBeInTheDocument();
        expect(within(bar).getByText('amy')).toBeInTheDocument();
        expect(screen.getByText(/Finalized at/)).toBeInTheDocument();
        expect(screen.getByText('Finalized by boss')).toBeInTheDocument();
        expect(screen.getByText('Pending finalization')).toBeInTheDocument();
    });

    it('falls back to "system" when nobody is recorded as finalizing', async () => {
        payload.shifts = [shift(1, 'Morning', { is_finalized: true })];
        await mount();
        expect(screen.getByText('Finalized by system')).toBeInTheDocument();
    });

    it('computes the day grand total, per-shift sales and profit', async () => {
        await mount();
        const card = screen.getByText('Day Grand Total').parentElement;
        // total sales 1750 + 720, profit 350 + 180
        expect(within(card).getByText('Total Sales').nextElementSibling).toHaveTextContent('₹2,470.00');
        expect(within(card).getByText('Total Profit').nextElementSibling).toHaveTextContent('₹530.00');
        // Morning: 20×50 + 4×80 = 1320; Midday: 15×50 + 5×80 = 1150
        expect(within(card).getByText('Morning').parentElement).toHaveTextContent('₹1,320.00');
        expect(within(card).getByText('Midday').parentElement).toHaveTextContent('₹1,150.00');
    });

    it('groups products by category in category order; only the first category is open', async () => {
        await mount();
        const order = Array.from(document.querySelectorAll('tr.bg-gray-100 td span:first-of-type'))
            .map((n) => n.textContent).filter((t) => ['Milk', 'Dahi'].includes(t));
        expect(order).toEqual(['Milk', 'Dahi']);
        expect(screen.getByText('Toned')).toBeInTheDocument();
        // collapse state is applied by an effect after the first paint
        await waitFor(() => expect(screen.queryByText('Thick Curd')).not.toBeInTheDocument());
    });

    it('shows category sales/profit and item counts', async () => {
        await mount();
        expect(screen.getByText('Sales: ₹1,750.00')).toBeInTheDocument();
        expect(screen.getByText('Profit: ₹350.00')).toBeInTheDocument();
        expect(screen.getAllByText('1 items')).toHaveLength(2);
    });

    it('product row: total received = opening + intake + route returns; sold; price; sales; profit', async () => {
        await mount();
        const row = screen.getByText('Toned').closest('tr');
        const cells = within(row).getAllByRole('cell').map((c) => c.textContent);
        expect(cells[1]).toBe('37.00');   // 5 + 30 + 2
        expect(cells[2]).toBe('35.00');   // sold
        expect(cells[3]).toBe('2.00');    // remaining (all shifts finalized)
        expect(cells[4]).toBe('50.00');
        expect(cells[5]).toBe('₹1,750.00');
        expect(cells[6]).toBe('₹350.00');
    });

    it('shows "Pending" for remaining stock until every shift is finalized', async () => {
        payload.shifts[1].is_finalized = false;
        await mount();
        expect(within(screen.getByText('Toned').closest('tr')).getByText('Pending')).toBeInTheDocument();
        expect(within(screen.getByText('TOTALS').closest('tr')).getByText('Pending')).toBeInTheDocument();
    });

    it('footer totals add up across products', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Expand All/ }));
        const cells = within(screen.getByText('TOTALS').closest('tr')).getAllByRole('cell').map((c) => c.textContent);
        expect(cells[1]).toBe('47.00');  // (5+30+2) + (0+10+0)
        expect(cells[2]).toBe('44.00');  // 35 + 9
        expect(cells[3]).toBe('3.00');   // 2 + 1
        expect(cells[5]).toBe('₹2,470.00');
        expect(cells[6]).toBe('₹530.00');
    });

    it('negative sold quantities are flagged red', async () => {
        payload.products[0].total_sold = -3;
        await mount();
        const cell = within(screen.getByText('Toned').closest('tr')).getByText('-3.00');
        expect(cell.className).toMatch(/text-red-600/);
    });

    it('null sold quantities (a shift is still pending) render as a dash, not NaN', async () => {
        payload.products[0].total_sold = null;
        payload.products[0].total_sales = null;
        await mount();
        const row = screen.getByText('Toned').closest('tr');
        expect(within(row).getAllByRole('cell')[2]).toHaveTextContent('—');
        expect(row.textContent).not.toMatch(/NaN/);
    });

    it('Expand All / Collapse All and per-category toggles', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Expand All/ }));
        expect(screen.getByText('Thick Curd')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Collapse All/ }));
        expect(screen.queryByText('Toned')).not.toBeInTheDocument();
        const dahi = screen.getByText('Dahi').closest('tr');
        await userEvent.click(within(dahi).getAllByRole('button')[0]);
        expect(screen.getByText('Thick Curd')).toBeInTheDocument();
    });

    it('shows an empty state when no inventory exists', async () => {
        payload = { shifts: [], products: [] };
        await mount();
        expect(screen.getByText('No inventory data for this date.')).toBeInTheDocument();
        expect(screen.queryByText('Day Grand Total')).not.toBeInTheDocument();
    });

    it('shows the server error and clears stale data', async () => {
        await mount();
        api.get.mockRejectedValue(apiError(500, 'Aggregate failed'));
        fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-03-01' } });
        expect(await screen.findByText('Aggregate failed')).toBeInTheDocument();
        expect(screen.queryByText('Toned')).not.toBeInTheDocument();
    });

    it('uses a generic message when the error has no body', async () => {
        api.get.mockRejectedValue(new Error('x'));
        render(<AggregatedInventory />);
        expect(await screen.findByText('Failed to load aggregated inventory.')).toBeInTheDocument();
    });

    it('tolerates a response without shifts/products keys', async () => {
        payload = {};
        await mount();
        expect(screen.getByText('No inventory data for this date.')).toBeInTheDocument();
    });

    it('uncategorised products are grouped under "Uncategorised"', async () => {
        payload.products = [product(9, 'Mystery', null, { category_order: undefined })];
        await mount();
        expect(screen.getByText('Uncategorised')).toBeInTheDocument();
    });
});
