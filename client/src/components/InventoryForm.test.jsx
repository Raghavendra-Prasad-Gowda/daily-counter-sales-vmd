import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import InventoryForm from './InventoryForm';
import { SALESPERSON } from '../test/helpers';

const MILK = { id: 1, name: 'Toned Milk 500ml', type: 'Toned', unit: 'pkt', display_order: 1, category: { id: 1, name: 'Milk', display_order: 1 } };
const CURD = { id: 2, name: 'Curd', type: null, unit: 'kg', display_order: 1, category: { id: 2, name: 'Dahi', display_order: 2 } };
const RATES = [
    { product_id: 1, selling_price: '50', purchase_price: '40' },
    { product_id: 2, selling_price: '80', purchase_price: '60' },
];
const dailyRow = (product_id, extra = {}) => ({
    product_id, opening_stock: null, stock_received: '', night_stock: '', has_route_return: false, is_last_shift: false, ...extra,
});

/** Wire the three GETs the form issues on mount. */
const serve = ({ products = [MILK, CURD], rates = RATES, daily = [dailyRow(1), dailyRow(2)], aggregate } = {}) => {
    api.get.mockImplementation(async (url) => {
        if (url.startsWith('/api/products')) return { data: structuredClone(products) };
        if (url.startsWith('/api/rates')) return { data: rates };
        if (url.endsWith('/aggregate')) return { data: aggregate };
        if (url.startsWith('/api/inventory/daily')) return { data: daily };
        throw new Error(`unexpected GET ${url}`);
    });
};

const mount = async (props = {}) => {
    const utils = render(<InventoryForm date="2026-04-03" renderActionsInBar {...props} />);
    await ready();
    return utils;
};
/** Table is ready once TOTALS and the category rows (set by a follow-up effect) are on screen. */
const ready = async () => {
    await screen.findByText('TOTALS');
    await waitFor(() => expect(document.querySelector('tr[id^="category-"]')).not.toBeNull());
};
const rowOf = (label) => screen.getByText(label).closest('tr');
const inputsIn = (row) => within(row).getAllByRole('spinbutton');

beforeEach(() => {
    api.get.mockReset();
    api.post.mockReset();
    api.patch.mockReset();
    useAuth.mockReturnValue({ user: SALESPERSON });
    serve();
});

describe('InventoryForm — loading', () => {
    it('shows a loader, then the table; fetches products, date rates and the daily sheet', async () => {
        render(<InventoryForm date="2026-04-03" />);
        expect(screen.getByText(/loading inventory data/i)).toBeInTheDocument();
        await ready();
        expect(api.get).toHaveBeenCalledWith('/api/products?active=true');
        expect(api.get).toHaveBeenCalledWith('/api/rates?date=2026-04-03');
        expect(api.get).toHaveBeenCalledWith('/api/inventory/daily/2026-04-03');
    });

    it('re-fetches when the date changes', async () => {
        const { rerender } = await mount();
        rerender(<InventoryForm date="2026-04-02" renderActionsInBar />);
        await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/inventory/daily/2026-04-02'));
    });

    it('orders categories by display_order and expands only the first', async () => {
        serve({ products: [CURD, MILK] });
        await mount();
        const cats = screen.getAllByText(/^(Milk|Dahi)$/).map((n) => n.textContent);
        expect(cats).toEqual(['Milk', 'Dahi']);
        expect(screen.getByText('Toned')).toBeInTheDocument(); // Milk expanded
        expect(screen.queryByText('Curd')).not.toBeInTheDocument(); // Dahi collapsed
    });

    it('groups products without a category under "Other" (last)', async () => {
        serve({ products: [MILK, { id: 3, name: 'Mystery', type: null, unit: 'pc', category: null }], rates: RATES, daily: [dailyRow(1), dailyRow(3)] });
        await mount();
        expect(screen.getByText('Other')).toBeInTheDocument();
    });

    it('shows a friendly error overlay when loading fails and never leaks the exception', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        api.get.mockRejectedValue(new Error('Request failed with status code 500'));
        render(<InventoryForm date="2026-04-03" />);
        expect(await screen.findByText('Failed to load data')).toBeInTheDocument();
        expect(screen.queryByText(/status code 500/)).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'OK' }));
        expect(screen.queryByText('Failed to load data')).not.toBeInTheDocument();
    });
});

describe('InventoryForm — calculations', () => {
    it('shows opening stock from the API and a dash when unknown', async () => {
        serve({ daily: [dailyRow(1, { opening_stock: '5' }), dailyRow(2)] });
        await mount();
        expect(rowOf('Toned').querySelectorAll('td')[1]).toHaveTextContent('5.00');
        await userEvent.click(screen.getByRole('button', { name: /Expand All/ }));
        expect(rowOf('Curd').querySelectorAll('td')[1]).toHaveTextContent('—');
    });

    it('computes total flow, sold quantity and sales as the user types', async () => {
        serve({ daily: [dailyRow(1, { opening_stock: '5' }), dailyRow(2)] });
        const onTotalCalculated = vi.fn();
        await mount({ onTotalCalculated });

        const [received, night] = inputsIn(rowOf('Toned'));
        await userEvent.type(received, '10');
        await userEvent.type(night, '3');

        const row = rowOf('Toned');
        expect(within(row).getByText('15.00')).toBeInTheDocument(); // 5 + 10
        expect(within(row).getByText('12.00')).toBeInTheDocument(); // 15 - 3
        expect(within(row).getByText('50.00')).toBeInTheDocument(); // price
        expect(within(row).getByText('₹600.00')).toBeInTheDocument();
        await waitFor(() => expect(onTotalCalculated).toHaveBeenLastCalledWith({ amount: 600, profit: 120 }));
    });

    it('updates the grand-total footer (including collapsed categories)', async () => {
        serve({ daily: [dailyRow(1, { opening_stock: '2' }), dailyRow(2, { opening_stock: '1' })] });
        await mount();
        const footer = screen.getByText('TOTALS').closest('tr');
        // opening 2 + 1, nothing sold: each product sells (opening - 0)
        expect(within(footer).getAllByText('3.00').length).toBeGreaterThan(0);
        expect(within(footer).getByText('₹180.00')).toBeInTheDocument(); // 2×50 + 1×80
    });

    it('prices at zero when a product has no rate', async () => {
        serve({ rates: [] });
        await mount();
        const [received] = inputsIn(rowOf('Toned'));
        await userEvent.type(received, '4');
        expect(within(rowOf('Toned')).getByText('0.00', { selector: 'td' })).toBeInTheDocument();
    });

    it('warns about negative values and highlights them', async () => {
        await mount();
        const [received] = inputsIn(rowOf('Toned'));
        await userEvent.type(received, '-3');
        expect(screen.getByText(/negative values detected/i)).toBeInTheDocument();
        expect(received.className).toMatch(/border-red-500/);
    });

    it('shows per-category completion progress', async () => {
        await mount();
        expect(screen.getAllByText('0/1 filled (0%)')).toHaveLength(2); // Milk + Dahi
        await userEvent.type(inputsIn(rowOf('Toned'))[0], '4');
        expect(screen.getByText('1/1 filled (100%)')).toBeInTheDocument();
    });
});

describe('InventoryForm — shift variants', () => {
    it('morning: labels the received column with the shift time and has no route-return inputs', async () => {
        await mount({ userShift: { id: 1, display_order: 1, login_time: '05:00', is_last_shift: false } });
        expect(screen.getByText(/5AM Stock/)).toBeInTheDocument();
        expect(screen.getByText(/Morning Shift/)).toBeInTheDocument();
        expect(inputsIn(rowOf('Toned'))).toHaveLength(2);
        expect(screen.queryByText('Route Returns')).not.toBeInTheDocument();
    });

    it('midday: shows 3PM + route-return columns and includes them in the maths', async () => {
        serve({ daily: [dailyRow(1, { opening_stock: '4', has_route_return: true }), dailyRow(2, { has_route_return: true })] });
        await mount({ userShift: { id: 2, display_order: 2, login_time: '12:00', is_last_shift: false } });

        expect(screen.getByText(/12PM Stock/)).toBeInTheDocument();
        expect(screen.getByText(/3PM Stock/)).toBeInTheDocument();
        expect(screen.getByText('Route Returns')).toBeInTheDocument();
        expect(screen.getByText(/Midday Stock/)).toBeInTheDocument();

        const [received, threePm, returns, night] = inputsIn(rowOf('Toned'));
        await userEvent.type(received, '6');
        await userEvent.type(threePm, '2');
        await userEvent.type(returns, '1');
        await userEvent.type(night, '1');
        const row = rowOf('Toned');
        expect(within(row).getByText('13.00')).toBeInTheDocument(); // 4+6+2+1
        expect(within(row).getByText('12.00')).toBeInTheDocument(); // 13-1
    });

    it('midday derives the columns from the user shift when there are no rows yet', async () => {
        serve({ daily: [] });
        await mount({ userShift: { id: 2, display_order: 2, login_time: '12:00', is_last_shift: false } });
        expect(screen.getByText('Route Returns')).toBeInTheDocument();
    });

    it('evening (last shift): "5PM Stock" and "Night Stock" headers, no route returns', async () => {
        serve({ daily: [dailyRow(1, { is_last_shift: true }), dailyRow(2, { is_last_shift: true })] });
        await mount({ userShift: { id: 3, display_order: 3, login_time: '17:00', is_last_shift: true } });
        expect(screen.getByText(/5PM Stock/)).toBeInTheDocument();
        expect(screen.getByText(/^Night/)).toBeInTheDocument();
        expect(screen.queryByText('Route Returns')).not.toBeInTheDocument();
    });

    it.each([['00:30', '12AM'], ['09:00', '9AM'], ['12:00', '12PM'], ['15:00', '3PM'], ['23:00', '11PM']])(
        'formats login time %s as %s', async (loginTime, label) => {
            await mount({ userShift: { id: 1, display_order: 1, login_time: loginTime, is_last_shift: false } });
            expect(screen.getByText(new RegExp(`${label} Stock`))).toBeInTheDocument();
        });
});

describe('InventoryForm — locking', () => {
    it.each([
        ['day lock', { lockStatus: { is_locked: true } }],
        ['shift lock', { shiftLocked: true }],
        ['read-only mode', { readOnly: true }],
    ])('disables every input under %s', async (_, props) => {
        await mount(props);
        inputsIn(rowOf('Toned')).forEach((i) => expect(i).toBeDisabled());
    });

    it('a finalized shift shows a badge and hides Save / Finalize', async () => {
        await mount({ shiftLocked: true });
        expect(screen.getByText('Shift Finalized')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Save/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Finalize/ })).not.toBeInTheDocument();
    });

    it('a day lock keeps the buttons but disables them', async () => {
        await mount({ lockStatus: { is_locked: true } });
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
        expect(screen.getByRole('button', { name: /Finalize/ })).toBeDisabled();
    });

    it('Finalize is disabled until the previous shift is finalized', async () => {
        await mount({ prevShiftFinalized: false });
        const finalize = screen.getByRole('button', { name: /Finalize/ });
        expect(finalize).toBeDisabled();
        expect(finalize).toHaveAttribute('title', 'Previous shift must be finalized first');
        expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    });

    it('hideSaveButton removes Save and Finalize', async () => {
        await mount({ hideSaveButton: true });
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    });
});

describe('InventoryForm — saving', () => {
    const fillMilk = async () => {
        const [received, night] = inputsIn(rowOf('Toned'));
        await userEvent.type(received, '10');
        await userEvent.type(night, '3');
    };

    it('asks for confirmation, then posts only the filled rows with finalize=false', async () => {
        api.post.mockResolvedValue({});
        const onSave = vi.fn();
        // Only the Milk row exists server-side; Curd has neither a DB row nor any input
        serve({ daily: [dailyRow(1)] });
        await mount({ onSave });
        await fillMilk();

        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        expect(api.post).not.toHaveBeenCalled();
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));

        await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
        expect(api.post).toHaveBeenCalledWith('/api/inventory/daily', {
            date: '2026-04-03',
            finalize: false,
            items: [{ product_id: 1, stock_received: '10', stock_3pm_received: '', route_return: '', night_stock: '3' }],
        });
        expect(await screen.findByText(/Entries saved/)).toBeInTheDocument();
        expect(onSave).toHaveBeenCalled();
    });

    it('rows that already exist in the DB are always re-sent (so they can be cleared)', async () => {
        api.post.mockResolvedValue({});
        serve({ daily: [dailyRow(1, { stock_received: 5 })] });
        await mount();
        await userEvent.clear(inputsIn(rowOf('Toned'))[0]);
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
        await waitFor(() => expect(api.post).toHaveBeenCalled());
        expect(api.post.mock.calls[0][1].items.map((i) => i.product_id)).toEqual([1]);
    });

    it('cancelling the save confirmation sends nothing', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(api.post).not.toHaveBeenCalled();
        expect(screen.queryByText('Save Entries?')).not.toBeInTheDocument();
    });

    it('finalize confirms, posts finalize=true and announces the lock', async () => {
        api.post.mockResolvedValue({});
        const onSave = vi.fn();
        await mount({ onSave });
        await fillMilk();
        await userEvent.click(screen.getByRole('button', { name: /Finalize & Submit/ }));
        expect(screen.getByText(/lock your shift permanently/i)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Finalize & Submit' }));

        await waitFor(() => expect(api.post).toHaveBeenCalled());
        expect(api.post.mock.calls[0][1]).toMatchObject({ finalize: true });
        expect(await screen.findByText(/finalized and submitted/i)).toBeInTheDocument();
        expect(onSave).toHaveBeenCalled();
    });

    it('cancelling the finalize confirmation keeps editing', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Finalize & Submit/ }));
        await userEvent.click(screen.getByRole('button', { name: /Cancel — Keep Editing/ }));
        expect(api.post).not.toHaveBeenCalled();
    });

    it('shows the server message when the save is rejected', async () => {
        api.post.mockRejectedValue({ response: { data: { message: 'Your shift has been finalized and locked.' } } });
        await mount();
        await fillMilk();
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
        expect(await screen.findByText('Your shift has been finalized and locked.')).toBeInTheDocument();
    });

    it('shows a cold-start message on timeouts and a generic one otherwise', async () => {
        await mount();
        await fillMilk();

        api.post.mockRejectedValueOnce({ code: 'ECONNABORTED' });
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
        expect(await screen.findByText(/server is waking up/i)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'OK' }));

        api.post.mockRejectedValueOnce(new Error('boom'));
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
        expect(await screen.findByText('Failed to save entries. Please try again.')).toBeInTheDocument();
    });

    it('finalize failures use their own fallback message', async () => {
        api.post.mockRejectedValue(new Error('boom'));
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Finalize & Submit/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Finalize & Submit' }));
        expect(await screen.findByText('Failed to finalize entries. Please try again.')).toBeInTheDocument();
    });

    it('does not show HTML error pages from the server as messages', async () => {
        api.post.mockRejectedValue({ response: { data: '<html>502 Bad Gateway</html>' } });
        await mount();
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
        expect(await screen.findByText('Failed to save entries. Please try again.')).toBeInTheDocument();
        expect(screen.queryByText(/Bad Gateway/)).not.toBeInTheDocument();
    });

    it('tracks unsaved changes and clears the flag after a save', async () => {
        api.post.mockResolvedValue({});
        const onDirtyChange = vi.fn();
        await mount({ onDirtyChange });
        expect(onDirtyChange).toHaveBeenLastCalledWith(false);
        await userEvent.type(inputsIn(rowOf('Toned'))[0], '1');
        expect(onDirtyChange).toHaveBeenLastCalledWith(true);
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
        await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
    });
});

describe('InventoryForm — category controls', () => {
    it('Expand All / Collapse All and per-category toggles', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Expand All/ }));
        expect(screen.getByText('Curd')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Collapse All/ }));
        expect(screen.queryByText('Toned')).not.toBeInTheDocument();
        expect(screen.queryByText('Curd')).not.toBeInTheDocument();

        const milkHeader = screen.getByText('Milk').closest('tr');
        await userEvent.click(within(milkHeader).getAllByRole('button')[0]);
        expect(screen.getByText('Toned')).toBeInTheDocument();
    });
});

describe('InventoryForm — non-bar action layout & layout saving', () => {
    it('renders the compact action bar when renderActionsInBar is false', async () => {
        render(<InventoryForm date="2026-04-03" />);
        await ready();
        expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
        expect(screen.queryByText('My Shift Sales')).not.toBeInTheDocument();
    });

    it('shows the shift-sales total in the bar layout', async () => {
        await mount({ dailyTotal: 1234.5 });
        expect(screen.getByText('My Shift Sales')).toBeInTheDocument();
        expect(screen.getByText('1,234.50')).toBeInTheDocument();
    });

    it('saves category + product order for every user after confirmation', async () => {
        api.patch.mockResolvedValue({});
        const onSaveLayout = vi.fn();
        render(<InventoryForm date="2026-04-03" enableDragDrop showLayoutSaveButton onSaveLayout={onSaveLayout} />);
        await ready();

        await userEvent.click(screen.getByRole('button', { name: 'Save Layout' }));
        expect(screen.getByText(/update the category and product order for all users/i)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Save Layout' }));

        await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2));
        expect(api.patch).toHaveBeenCalledWith('/api/categories/reorder', { categoryOrders: [{ id: 1, display_order: 0 }, { id: 2, display_order: 1 }] });
        expect(api.patch).toHaveBeenCalledWith('/api/products/reorder', { productOrders: [{ id: 1, display_order: 0 }, { id: 2, display_order: 0 }] });
        await waitFor(() => expect(onSaveLayout).toHaveBeenCalled());
    });

    it('reports a failed layout save', async () => {
        api.patch.mockRejectedValue(new Error('x'));
        render(<InventoryForm date="2026-04-03" enableDragDrop showLayoutSaveButton />);
        await ready();
        await userEvent.click(screen.getByRole('button', { name: 'Save Layout' }));
        await userEvent.click(screen.getByRole('button', { name: 'Yes, Save Layout' }));
        expect(await screen.findByText('Failed to save layout order')).toBeInTheDocument();
    });

    it('cancelling the layout confirmation sends nothing', async () => {
        render(<InventoryForm date="2026-04-03" enableDragDrop showLayoutSaveButton />);
        await ready();
        await userEvent.click(screen.getByRole('button', { name: 'Save Layout' }));
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(api.patch).not.toHaveBeenCalled();
    });

    it('shows drag handles only when drag-and-drop is enabled', async () => {
        const { unmount } = render(<InventoryForm date="2026-04-03" />);
        await ready();
        expect(document.querySelectorAll('.cursor-grab')).toHaveLength(0);
        unmount();
        render(<InventoryForm date="2026-04-03" enableDragDrop />);
        await ready();
        expect(document.querySelectorAll('.cursor-grab').length).toBeGreaterThan(0);
    });
});

// NOTE: isAggregated mode is currently unused by any page (AggregatedInventory renders its own table);
// these tests only pin the contract that is still implemented.
describe('InventoryForm — aggregated (admin, read-only) mode', () => {
    const aggregate = {
        products: [
            { product_id: 1, opening_stock: '5', stock_5am: 10, stock_12pm: 4, stock_3pm: 2, route_return: 1, night_stock: '', stock_received: '' },
        ],
    };

    it('uses the aggregate endpoint, reads products from it and renders read-only values', async () => {
        serve({ aggregate, products: [MILK] });
        render(<InventoryForm date="2026-04-03" isAggregated renderActionsInBar />);
        await ready();
        expect(api.get).toHaveBeenCalledWith('/api/inventory/daily/2026-04-03/aggregate');
        // Read-only: the only input left (night stock) is disabled and there is no Save/Finalize
        screen.getAllByRole('spinbutton').forEach((i) => expect(i).toBeDisabled());
        expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
        expect(rowOf('Toned').querySelectorAll('td')[1]).toHaveTextContent('5.00'); // opening stock
    });

    it('shows a profit column and category profit', async () => {
        serve({ aggregate, products: [MILK] });
        render(<InventoryForm date="2026-04-03" isAggregated renderActionsInBar />);
        await ready();
        expect(screen.getByText(/Profit:/)).toBeInTheDocument();
    });

    it('tolerates an aggregate response without products', async () => {
        serve({ aggregate: {}, products: [MILK] });
        render(<InventoryForm date="2026-04-03" isAggregated />);
        await ready();
    });
});
