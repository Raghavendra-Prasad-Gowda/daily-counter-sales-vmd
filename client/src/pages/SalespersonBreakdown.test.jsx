import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn() } }));
import api from '../api/axios';
import SalespersonBreakdown from './SalespersonBreakdown';
import { apiError } from '../test/helpers';

const USERS = [
    { id: 1, username: 'boss', role: 'admin' },
    { id: 10, username: 'morning_amy', role: 'salesperson' },
    { id: 20, username: 'midday_bob', role: 'salesperson' },
    { id: 30, username: 'evening_cat', role: 'salesperson' },
];
const sd = (extra = {}) => ({ opening: 5, intake: 20, intake_3pm: 4, route_return: 2, total_flow: 27, night_stock: 8, sold_qty: 19, ...extra });
const product = (id, name, category, extra = {}) => ({
    product_id: id, product_name: name, unit: 'pkt', category, category_order: category === 'Milk' ? 1 : 2,
    selling_price: 50, purchase_price: 40, shifts: [sd(), sd({ sold_qty: 10, opening: 8 }), sd({ sold_qty: 6, opening: 3 })], ...extra,
});
const SHIFTS = [
    { shift_id: 1, shift_name: 'Morning', login_time: '05:00', is_last_shift: false, has_route_return: false, is_finalized: true, finalized_at: '2026-04-03T07:30:00Z', finalized_by: 'boss', user_names: ['morning_amy'] },
    { shift_id: 2, shift_name: 'Midday', login_time: '12:00', is_last_shift: false, has_route_return: true, is_finalized: false, finalized_at: null, finalized_by: null, user_names: ['midday_bob'] },
    { shift_id: 3, shift_name: 'Evening', login_time: '17:00', is_last_shift: true, has_route_return: false, is_finalized: true, finalized_at: null, finalized_by: null, user_names: ['evening_cat'] },
];

let payload;
let users;
const aggregateCalls = () => api.get.mock.calls.map(([u]) => u).filter((u) => u.includes('/aggregate'));

/** Freeze only Date (not timers) so waitFor keeps working. */
const at = (iso) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });
const mount = async () => {
    render(<SalespersonBreakdown />);
    await screen.findByText('Sales Breakdown by Shift');
    await waitFor(() => expect(aggregateCalls().length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());
};

beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    users = USERS;
    payload = { shifts: structuredClone(SHIFTS), products: [product(1, 'Toned', 'Milk'), product(2, 'Curd', 'Dahi')] };
    api.get.mockImplementation(async (url) => {
        if (url === '/api/users') return { data: structuredClone(users) };
        if (url.includes('/aggregate')) return { data: structuredClone(payload) };
        throw new Error(`unexpected ${url}`);
    });
    // 12:00 IST by default → midday person auto-selected
    at('2026-04-03T06:30:00Z');
});
afterEach(() => vi.useRealTimers());

describe('SalespersonBreakdown — salesperson selection', () => {
    it('lists only non-admin users in the dropdown', async () => {
        await mount();
        const options = Array.from(document.querySelector('select').options).map((o) => o.textContent);
        expect(options).toEqual(['All Salespersons', 'morning_amy', 'midday_bob', 'evening_cat']);
    });

    it.each([
        ['05:00 IST (23:30Z)', '2026-04-02T23:30:00Z', '10'],
        ['10:00 IST', '2026-04-03T04:30:00Z', '10'],
        ['10:01 IST', '2026-04-03T04:31:00Z', '20'],
        ['15:00 IST', '2026-04-03T09:30:00Z', '20'],
        ['15:01 IST', '2026-04-03T09:31:00Z', '30'],
        ['02:00 IST', '2026-04-02T20:30:00Z', '30'],
    ])('auto-selects by India time: %s', async (_, iso, expectedId) => {
        vi.useRealTimers();
        at(iso);
        await mount();
        await waitFor(() => expect(document.querySelector('select')).toHaveValue(expectedId));
        expect(aggregateCalls().some((u) => u.endsWith(`?userId=${expectedId}`))).toBe(true);
    });

    it('selects nobody when there are fewer salespeople than the time slot expects', async () => {
        users = [USERS[0], USERS[1]]; // only one salesperson, midday slot wants the second
        await mount();
        expect(document.querySelector('select')).toHaveValue('');
        expect(aggregateCalls().at(-1)).toMatch(/aggregate$/);
    });

    it('works when the users call fails', async () => {
        api.get.mockImplementation(async (url) => {
            if (url === '/api/users') throw new Error('x');
            return { data: structuredClone(payload) };
        });
        await mount();
        expect(document.querySelector('select').options).toHaveLength(1);
    });

    it('changing the salesperson refetches with ?userId and shows them in the badge and totals heading', async () => {
        await mount();
        await userEvent.selectOptions(document.querySelector('select'), '30');
        await waitFor(() => expect(aggregateCalls().at(-1)).toMatch(/\?userId=30$/));
        expect(screen.getAllByText(/evening_cat/).length).toBeGreaterThan(0);
        expect(screen.getByText('evening_cat — Day Grand Total')).toBeInTheDocument();
    });

    it('"All Salespersons" drops the userId filter', async () => {
        await mount();
        await userEvent.selectOptions(document.querySelector('select'), '');
        await waitFor(() => expect(aggregateCalls().at(-1)).toMatch(/aggregate$/));
        expect(screen.getByText('Day Grand Total')).toBeInTheDocument();
    });

    it('hides shifts without users when a salesperson is selected', async () => {
        payload.shifts[0].user_names = [];
        await mount(); // midday_bob selected
        expect(screen.queryByRole('heading', { name: 'Morning' })).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Midday' })).toBeInTheDocument();
    });
});

describe('SalespersonBreakdown — date', () => {
    it('defaults to today and cannot pick the future; changing it refetches', async () => {
        await mount();
        const date = document.querySelector('input[type="date"]');
        expect(date).toHaveValue('2026-04-03');
        expect(date).toHaveAttribute('max', '2026-04-03');
        fireEvent.change(date, { target: { value: '2026-04-01' } });
        await waitFor(() => expect(aggregateCalls().at(-1)).toContain('/daily/2026-04-01/aggregate'));
    });
});

describe('SalespersonBreakdown — rendering', () => {
    beforeEach(async () => {
        users = [];            // no auto-selection → all shifts visible
    });

    it('shows a per-shift totals card and grand totals', async () => {
        await mount();
        const grand = screen.getByText('Day Grand Total').parentElement;
        // sold: Morning 19×2 products, Midday 10×2, Evening 6×2 → (38+20+12)=70 units × ₹50 = ₹3,500; profit ₹700
        expect(within(grand).getByText('Total Sales').nextElementSibling).toHaveTextContent('₹3,500.00');
        expect(within(grand).getByText('Total Profit').nextElementSibling).toHaveTextContent('₹700.00');
        expect(within(grand).getByText('Morning').parentElement).toHaveTextContent('₹1,900.00');
        expect(within(grand).getByText('Midday').parentElement).toHaveTextContent('₹1,000.00');
        expect(within(grand).getByText('Evening').parentElement).toHaveTextContent('₹600.00');
    });

    it('shows one table per shift with status and finalization info', async () => {
        await mount();
        expect(document.querySelectorAll('table')).toHaveLength(3);
        expect(screen.getAllByText('✓ Finalized')).toHaveLength(2);
        expect(screen.getByText('⏳ Pending')).toBeInTheDocument();
        expect(screen.getByText(/Finalized on .* by boss/)).toBeInTheDocument();
    });

    it('column headers depend on the shift: 5AM/12PM/5PM labels, 3PM + route returns only for midday', async () => {
        await mount();
        const [morning, midday, evening] = Array.from(document.querySelectorAll('table'));
        expect(morning).toHaveTextContent('5AM Stock');
        expect(morning).toHaveTextContent('Morning Shift');
        expect(morning).not.toHaveTextContent('Route');
        expect(midday).toHaveTextContent('12PM Stock');
        expect(midday).toHaveTextContent('3PM Stock');
        expect(midday).toHaveTextContent('Route');
        expect(midday).toHaveTextContent('Midday Stock');
        expect(evening).toHaveTextContent('5PM Stock');
        expect(evening).toHaveTextContent(/Night\s*Stock/);
    });

    it('rows show opening, intake, flow, closing stock, sold, price, sales and profit', async () => {
        await mount();
        const row = within(document.querySelectorAll('table')[0]).getByText('Toned').closest('tr');
        const cells = within(row).getAllByRole('cell').map((c) => c.textContent);
        expect(cells.slice(1)).toEqual(['5.00', '20.00', '27.00', '8.00', '19.00', '50.00', '₹950.00', '₹190.00']);
    });

    it('midday rows include the 3PM and route-return columns', async () => {
        await mount();
        const row = within(document.querySelectorAll('table')[1]).getByText('Toned').closest('tr');
        const cells = within(row).getAllByRole('cell').map((c) => c.textContent);
        expect(cells.slice(1, 5)).toEqual(['8.00', '20.00', '4.00', '2.00']);
    });

    it('footer totals sum every product for that shift (including collapsed categories)', async () => {
        await mount();
        const footer = within(document.querySelectorAll('table')[0]).getByText('TOTALS').closest('tr');
        expect(within(footer).getAllByRole('cell').slice(1).map((c) => c.textContent))
            .toEqual(['10.00', '40.00', '54.00', '16.00', '38.00', '—', '₹1,900.00', '₹380.00']);
    });

    it('formats missing values as dashes, never NaN', async () => {
        payload.products[0].shifts[0] = {};
        await mount();
        const row = within(document.querySelectorAll('table')[0]).getByText('Toned').closest('tr');
        expect(row.textContent).not.toMatch(/NaN/);
        expect(within(row).getAllByText('—').length).toBeGreaterThan(0);
    });

    it('negative sold quantities are red', async () => {
        payload.products[0].shifts[0] = sd({ sold_qty: -2 });
        await mount();
        const row = within(document.querySelectorAll('table')[0]).getByText('Toned').closest('tr');
        expect(within(row).getByText('-2.00').className).toMatch(/text-red-600/);
    });
});

describe('SalespersonBreakdown — category collapsing', () => {
    beforeEach(() => { users = []; });

    it('the first category starts open, the rest collapsed', async () => {
        await mount();
        const table = document.querySelectorAll('table')[0];
        expect(within(table).getByText('Toned')).toBeInTheDocument();
        expect(within(table).queryByText('Curd')).not.toBeInTheDocument();
    });

    it('Expand All / Collapse All act per shift table', async () => {
        await mount();
        const toolbar0 = document.querySelectorAll('table')[0].parentElement.previousElementSibling;
        await userEvent.click(within(toolbar0).getByRole('button', { name: /Expand All/ }));
        expect(within(document.querySelectorAll('table')[0]).getByText('Curd')).toBeInTheDocument();
        expect(within(document.querySelectorAll('table')[1]).queryByText('Curd')).not.toBeInTheDocument();
        await userEvent.click(within(toolbar0).getByRole('button', { name: /Collapse All/ }));
        expect(within(document.querySelectorAll('table')[0]).queryByText('Toned')).not.toBeInTheDocument();
    });

    it('an open category can be collapsed with one click', async () => {
        await mount();
        const table = document.querySelectorAll('table')[0];
        await userEvent.click(within(within(table).getByText('Milk').closest('tr')).getByRole('button'));
        expect(within(table).queryByText('Toned')).not.toBeInTheDocument();
    });

    // Known bug (see audit): toggleCat uses `!prev[...] ?? true`, which is never nullish, so a category that is
    // collapsed by default (state undefined) is "toggled" to collapsed again — it takes two clicks to open it.
    it.fails('a default-collapsed category opens on the first click', async () => {
        await mount();
        const table = document.querySelectorAll('table')[0];
        await userEvent.click(within(within(table).getByText('Dahi').closest('tr')).getByRole('button'));
        expect(within(table).getByText('Curd')).toBeInTheDocument();
    });

    it('…and does open on the second click (current behaviour)', async () => {
        await mount();
        const table = document.querySelectorAll('table')[0];
        const button = () => within(within(table).getByText('Dahi').closest('tr')).getByRole('button');
        await userEvent.click(button());
        await userEvent.click(button());
        expect(within(table).getByText('Curd')).toBeInTheDocument();
    });
});

describe('SalespersonBreakdown — states', () => {
    beforeEach(() => { users = []; });

    it('empty selection', async () => {
        payload = { shifts: [], products: [] };
        await mount();
        expect(screen.getByText('No data found for this selection.')).toBeInTheDocument();
    });

    it('server error', async () => {
        api.get.mockImplementation(async (url) => {
            if (url === '/api/users') return { data: [] };
            throw apiError(500, 'Aggregate failed');
        });
        render(<SalespersonBreakdown />);
        expect(await screen.findByText('Aggregate failed')).toBeInTheDocument();
    });

    it('generic error', async () => {
        api.get.mockImplementation(async (url) => {
            if (url === '/api/users') return { data: [] };
            throw new Error('x');
        });
        render(<SalespersonBreakdown />);
        expect(await screen.findByText('Failed to load data.')).toBeInTheDocument();
    });

    it('response without keys is treated as empty', async () => {
        payload = {};
        await mount();
        expect(screen.getByText('No data found for this selection.')).toBeInTheDocument();
    });
});
