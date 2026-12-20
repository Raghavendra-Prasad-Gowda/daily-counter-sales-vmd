/**
 * InventoryForm tests — the core stock-entry grid.
 *
 * Covers loading, shift-specific columns, live calculations, grand totals,
 * dirty tracking, save / finalize flows and their error handling, lock states,
 * and the admin layout editor (drag end → reorder PATCHes).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
const dnd = { onDragEnd: null };
vi.mock('../api/axios', () => ({ default: api }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'salesperson' } }) }));
vi.mock('@dnd-kit/core', async (orig) => {
  const actual = await orig();
  return { ...actual, DndContext: ({ children, onDragEnd }) => { dnd.onDragEnd = onDragEnd; return <div data-testid="dnd">{children}</div>; } };
});

const { default: InventoryForm } = await import('./InventoryForm');

const milkCat = { id: 1, name: 'Milk', display_order: 1 };
const curdCat = { id: 2, name: 'Curd', display_order: 2 };
const products = () => [
  { id: 2, name: 'Set Curd', type: 'Curd', unit: 'cup', display_order: 1, category: curdCat },
  { id: 1, name: 'Toned Milk', type: 'Toned', unit: 'pkt', display_order: 1, category: milkCat },
  { id: 3, name: 'Full Cream', type: 'FCM', unit: 'pkt', display_order: 2, category: milkCat },
];
const rates = () => [
  { product_id: 1, selling_price: '50.00', purchase_price: '40.00' },
  { product_id: 2, selling_price: '30.00', purchase_price: '20.00' },
  { product_id: 3, selling_price: '60.00', purchase_price: '48.00' },
];
const row = (product_id, over = {}) => ({
  product_id, opening_stock: null, stock_received: '', stock_3pm_received: undefined, route_return: undefined, night_stock: '',
  has_route_return: false, is_last_shift: false, ...over,
});

const morning = { id: 1, name: 'Morning', login_time: '05:00', display_order: 1, is_last_shift: false };
const midday = { id: 2, name: 'Midday', login_time: '12:00', display_order: 2, is_last_shift: false };
const evening = { id: 3, name: 'Evening', login_time: '17:00', display_order: 3, is_last_shift: true };

let inventoryRows;
const stubApi = () => api.get.mockImplementation((url) => {
  if (url.startsWith('/api/products')) return resolved(products());
  if (url.startsWith('/api/rates')) return resolved(rates());
  return resolved(inventoryRows);
});

const props = (over = {}) => ({
  date: '2026-04-03', lockStatus: { is_locked: false }, userShift: morning, onTotalCalculated: vi.fn(),
  onDirtyChange: vi.fn(), onSave: vi.fn(), ...over,
});

const mount = async (over = {}) => {
  const p = props(over);
  const view = render(<InventoryForm {...p} />);
  await screen.findByText('TOTALS');
  // category order / collapse state are initialised in an effect after the first data render
  await waitFor(() => expect(document.querySelector('tr[id^="category-"]')).toBeTruthy());
  return { ...view, p };
};
const rowOf = (name) => screen.getByText(name).closest('tr');
const inputsOf = (name) => within(rowOf(name)).getAllByRole('spinbutton');
const expandAll = () => fireEvent.click(screen.getAllByRole('button', { name: /expand all/i })[0]);
const totalsCells = () => within(screen.getByText('TOTALS').closest('tr')).getAllByRole('cell').map((c) => c.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  dnd.onDragEnd = null;
  inventoryRows = [row(1, { opening_stock: 10 }), row(2, { opening_stock: 4 }), row(3)];
  stubApi();
});
afterEach(() => vi.useRealTimers());

describe('InventoryForm — loading', () => {
  it('shows a loader then requests products, the rates for that date and the shift view', async () => {
    render(<InventoryForm {...props()} />);
    expect(screen.getByText('Loading inventory data…')).toBeInTheDocument();
    await screen.findByText('TOTALS');
    expect(api.get).toHaveBeenCalledWith('/api/products?active=true');
    expect(api.get).toHaveBeenCalledWith('/api/rates?date=2026-04-03');
    expect(api.get).toHaveBeenCalledWith('/api/inventory/daily/2026-04-03');
  });

  it('shows an error overlay when loading fails, dismissible with OK', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.get.mockImplementation(() => rejected('x', 500));
    render(<InventoryForm {...props()} />);
    expect(await screen.findByText('Failed to load data')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.queryByText('Failed to load data')).not.toBeInTheDocument();
    spy.mockRestore();
  });

  it('orders categories by display order, opens the first and collapses the rest', async () => {
    await mount();
    const headers = [...document.querySelectorAll('tr[id^="category-"]')].map((r) => r.id);
    expect(headers).toEqual(['category-Milk', 'category-Curd']);
    expect(screen.getByText('Toned')).toBeInTheDocument();
    expect(screen.queryByText('Curd', { selector: 'span' })).toBeInTheDocument(); // header only
    expect(screen.queryByText('cup')).not.toBeInTheDocument();                   // its product row is hidden
  });

  it('expand all / collapse all and per-category toggles', async () => {
    await mount();
    expandAll();
    expect(screen.getByText('cup')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /collapse all/i })[0]);
    expect(screen.queryByText('Toned')).not.toBeInTheDocument();
    fireEvent.click(within(document.querySelector('tr#category-Curd')).getByRole('button'));
    expect(screen.getByText('cup')).toBeInTheDocument();
  });

  it('shows known opening stock and — where it is not yet known', async () => {
    await mount();
    expandAll();
    expect(within(rowOf('Toned')).getAllByText('10.00').length).toBeGreaterThan(0);
    expect(within(rowOf('FCM')).getByText('—')).toBeInTheDocument();
    expect(totalsCells()[1]).toBe('14.00');
  });
});

describe('InventoryForm — shift-specific columns', () => {
  it('Morning: 5AM label, no 3PM / route-return columns', async () => {
    await mount();
    expect(screen.getByText('5AM Stock', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText('Route Returns')).not.toBeInTheDocument();
    expect(screen.getByText('Morning Shift', { exact: false })).toBeInTheDocument();
    expect(inputsOf('Toned')).toHaveLength(2);
  });

  it('Midday (from the server flag): 3PM + route-return inputs and the Midday label', async () => {
    inventoryRows = inventoryRows.map((r) => ({ ...r, has_route_return: true, stock_3pm_received: '', route_return: '' }));
    await mount({ userShift: midday });
    expect(screen.getByText('12PM Stock', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('3PM Stock', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Route Returns')).toBeInTheDocument();
    expect(screen.getByText('Midday Stock', { exact: false })).toBeInTheDocument();
    expect(inputsOf('Toned')).toHaveLength(4);
  });

  it('Evening (last shift): 5PM label, Night Stock heading, no route return', async () => {
    inventoryRows = inventoryRows.map((r) => ({ ...r, is_last_shift: true }));
    await mount({ userShift: evening });
    expect(screen.getByText('5PM Stock', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Night', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText('Route Returns')).not.toBeInTheDocument();
  });

  it('falls back to the logged-in shift when the server returned no rows', async () => {
    inventoryRows = [];
    await mount({ userShift: midday });
    expect(screen.getByText('Route Returns')).toBeInTheDocument();
  });

  it('a user with no shift gets a plain "Stock Received" heading', async () => {
    await mount({ userShift: null });
    expect(screen.getAllByText('Stock', { exact: false }).length).toBeGreaterThan(0);
    expect(screen.queryByText('5AM Stock', { exact: false })).not.toBeInTheDocument();
  });
});

describe('InventoryForm — calculations', () => {
  const type = (name, idx, value) => fireEvent.change(inputsOf(name)[idx], { target: { value } });

  it('computes total, sold quantity, sales and grand totals as you type', async () => {
    await mount();
    type('Toned', 0, '20');  // received
    type('Toned', 1, '5');   // night stock
    expect(within(rowOf('Toned')).getByText('30.00')).toBeInTheDocument();     // 10 + 20
    expect(within(rowOf('Toned')).getByText('25.00')).toBeInTheDocument();     // 30 − 5
    expect(within(rowOf('Toned')).getByText('₹1,250.00')).toBeInTheDocument(); // 25 × 50
    const totals = totalsCells();
    expect(totals[2]).toBe('20.00'); // received
    expect(totals[3]).toBe('34.00'); // flow over ALL products: (10+20) + 4 + 0, collapsed ones included
    expect(totals[4]).toBe('5.00');  // night stock
  });

  it('includes 3PM stock and route returns for Midday', async () => {
    inventoryRows = inventoryRows.map((r) => ({ ...r, has_route_return: true, stock_3pm_received: '', route_return: '' }));
    await mount({ userShift: midday });
    type('Toned', 0, '8');
    type('Toned', 1, '2');
    type('Toned', 2, '1');
    type('Toned', 3, '6');
    expect(within(rowOf('Toned')).getByText('21.00')).toBeInTheDocument(); // 10 + 8 + 2 + 1
    expect(within(rowOf('Toned')).getByText('15.00')).toBeInTheDocument(); // 21 − 6
  });

  it('ignores route return typed for a shift that does not have one (Morning)', async () => {
    await mount();
    type('Toned', 0, '5');
    expect(within(rowOf('Toned')).getAllByText('15.00').length).toBeGreaterThan(0); // 10 + 5, sold = total while night stock is blank
  });

  it('reports the running total and profit to the parent', async () => {
    const { p } = await mount();
    type('Toned', 0, '20');
    type('Toned', 1, '5');
    // Toned: sold 25 × ₹50 (profit 25 × 10). Set Curd has opening stock 4 and no night stock yet,
    // so it counts as 4 sold × ₹30 (profit 4 × 10). Full Cream has nothing.
    await waitFor(() => expect(p.onTotalCalculated).toHaveBeenLastCalledWith({ amount: 1250 + 120, profit: 250 + 40 }));
  });

  it('never produces NaN when the API omits purchase_price (non-admin)', async () => {
    api.get.mockImplementation((url) => {
      if (url.startsWith('/api/products')) return resolved(products());
      if (url.startsWith('/api/rates')) return resolved(rates().map((r) => { const safe = { ...r }; delete safe.purchase_price; return safe; }));
      return resolved(inventoryRows);
    });
    const { p } = await mount();
    type('Toned', 0, '20');
    await waitFor(() => {
      const last = p.onTotalCalculated.mock.calls.at(-1)[0];
      expect(Number.isNaN(last.profit)).toBe(false);
      expect(last.profit).toBe(last.amount); // no cost known → profit = sales
    });
  });

  it('a product with no rate is priced at zero', async () => {
    api.get.mockImplementation((url) => {
      if (url.startsWith('/api/products')) return resolved(products());
      if (url.startsWith('/api/rates')) return resolved([]);
      return resolved(inventoryRows);
    });
    await mount();
    type('Toned', 0, '20');
    expect(within(rowOf('Toned')).getAllByText('₹0.00').length).toBeGreaterThan(0);
  });

  it('shows category completion progress and subtotal', async () => {
    await mount();
    expect(screen.getByText('0/2 filled (0%)')).toBeInTheDocument();
    type('Toned', 0, '20');
    expect(screen.getByText('1/2 filled (50%)')).toBeInTheDocument();
    type('Toned', 1, '5');
    expect(screen.getByText('Sales: ₹1,250.00')).toBeInTheDocument();
  });

  it('warns about negative values and marks them in red', async () => {
    await mount();
    expect(screen.queryByText(/Negative values are not allowed/)).not.toBeInTheDocument();
    type('Toned', 0, '-3');
    expect(screen.getByText(/Negative values are not allowed/)).toBeInTheDocument();
    expect(inputsOf('Toned')[0].className).toMatch(/border-red-500/);
    expect(screen.getByRole('button', { name: /^Save$/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Finalize & Submit/ })).toBeDisabled();
    type('Toned', 0, '3');
    expect(screen.getByRole('button', { name: /^Save$/ })).toBeEnabled();
  });

  it('prefills quantities saved earlier', async () => {
    inventoryRows = [row(1, { opening_stock: 10, stock_received: 20, night_stock: 5 }), row(2), row(3)];
    await mount();
    expect(inputsOf('Toned')[0]).toHaveValue(20);
    expect(inputsOf('Toned')[1]).toHaveValue(5);
  });
});

describe('InventoryForm — dirty tracking', () => {
  it('reports dirty on first edit and clean after a successful save', async () => {
    api.post.mockResolvedValue({ data: {} });
    const { p } = await mount();
    p.onDirtyChange.mockClear();
    fireEvent.change(inputsOf('Toned')[0], { target: { value: '1' } });
    fireEvent.change(inputsOf('Toned')[0], { target: { value: '2' } });
    expect(p.onDirtyChange).toHaveBeenCalledTimes(1);
    expect(p.onDirtyChange).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
    await waitFor(() => expect(p.onDirtyChange).toHaveBeenLastCalledWith(false));
  });
});

describe('InventoryForm — save', () => {
  const edit = async (over) => {
    const ctx = await mount(over);
    fireEvent.change(inputsOf('Toned')[0], { target: { value: '20' } });
    fireEvent.change(inputsOf('Toned')[1], { target: { value: '5' } });
    return ctx;
  };

  it('asks for confirmation before saving', async () => {
    await edit();
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect(screen.getByText('Save Entries?')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Save Entries?')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('posts only rows with entries (finalize=false), confirms and notifies the parent', async () => {
    api.post.mockResolvedValue({ data: {} });
    inventoryRows = [row(1, { opening_stock: 10 })]; // the server has no row yet for the other products
    const { p } = await edit();
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/inventory/daily', {
      date: '2026-04-03', finalize: false,
      items: [{ product_id: 1, stock_received: '20', stock_3pm_received: '', route_return: '', night_stock: '5' }],
    }));
    expect(await screen.findByText(/Entries saved/)).toBeInTheDocument();
    expect(p.onSave).toHaveBeenCalled();
  });

  it('also sends rows that already exist in the database even if now blank', async () => {
    api.post.mockResolvedValue({ data: {} });
    inventoryRows = [row(1, { opening_stock: 10, stock_received: 20 })];
    await mount();
    fireEvent.change(inputsOf('Toned')[0], { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].items.map((i) => i.product_id)).toEqual([1]);
  });

  it('shows the server message when saving fails', async () => {
    api.post.mockImplementation(() => rejected('Your shift has been finalized and locked. Contact admin to unlock.', 403));
    await edit();
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
    expect(await screen.findByText(/finalized and locked/)).toBeInTheDocument();
  });

  it('explains a timeout as the server waking up', async () => {
    api.post.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 90000ms exceeded' });
    await edit();
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
    expect(await screen.findByText('Server is waking up. Please wait a moment and try again.')).toBeInTheDocument();
  });

  it('falls back to a generic message', async () => {
    api.post.mockRejectedValue({ response: { data: '<html>502</html>' } });
    await edit();
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save' }));
    expect(await screen.findByText('Failed to save entries. Please try again.')).toBeInTheDocument();
  });
});

describe('InventoryForm — finalize', () => {
  it('confirms, posts finalize=true, and tells the user the shift is locked', async () => {
    api.post.mockResolvedValue({ data: {} });
    const { p } = await mount();
    fireEvent.change(inputsOf('Toned')[0], { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: /finalize & submit/i }));
    expect(screen.getByText('Finalize & Submit Shift?')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Yes, Finalize & Submit' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/inventory/daily', expect.objectContaining({ finalize: true, date: '2026-04-03' })));
    expect(await screen.findByText(/Your shift is now locked/)).toBeInTheDocument();
    expect(p.onSave).toHaveBeenCalled();
  });

  it('"Cancel — Keep Editing" closes the dialog without posting', async () => {
    await mount();
    fireEvent.click(screen.getByRole('button', { name: /finalize & submit/i }));
    fireEvent.click(screen.getByRole('button', { name: /keep editing/i }));
    expect(screen.queryByText('Finalize & Submit Shift?')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('shows the server message (e.g. previous shift not finalized) and a timeout hint', async () => {
    api.post.mockImplementation(() => rejected('Previous shift must be finalized before you can finalize your shift.'));
    await mount();
    fireEvent.click(screen.getByRole('button', { name: /finalize & submit/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Finalize & Submit' }));
    expect(await screen.findByText(/Previous shift must be finalized/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));

    api.post.mockRejectedValue({ message: 'timeout of 90000ms exceeded' });
    fireEvent.click(screen.getByRole('button', { name: /finalize & submit/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Finalize & Submit' }));
    expect(await screen.findByText(/waking up/)).toBeInTheDocument();
  });

  it('generic fallback message', async () => {
    api.post.mockRejectedValue({});
    await mount();
    fireEvent.click(screen.getByRole('button', { name: /finalize & submit/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Finalize & Submit' }));
    expect(await screen.findByText('Failed to finalize entries. Please try again.')).toBeInTheDocument();
  });
});

describe('InventoryForm — locked and read-only states', () => {
  it('a day lock disables inputs, Save and Finalize', async () => {
    await mount({ lockStatus: { is_locked: true } });
    inputsOf('Toned').forEach((i) => expect(i).toBeDisabled());
    expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /finalize & submit/i })).toBeDisabled();
  });

  it('a finalized shift disables the inputs and removes Save / Finalize', async () => {
    await mount({ shiftLocked: true });
    inputsOf('Toned').forEach((i) => expect(i).toBeDisabled());
    expect(screen.queryByRole('button', { name: /^save$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /finalize & submit/i })).not.toBeInTheDocument();
  });

  it('when actions live in the parent bar, a finalized shift also shows a "Shift Finalized" badge', async () => {
    await mount({ shiftLocked: true, renderActionsInBar: true });
    expect(screen.getByText('Shift Finalized')).toBeInTheDocument();
  });

  it('Finalize is blocked until the previous shift has finalized', async () => {
    await mount({ userShift: midday, prevShiftFinalized: false });
    const button = screen.getByRole('button', { name: /finalize & submit/i });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Previous shift must be finalized first');
    expect(screen.getByRole('button', { name: /^save$/i })).toBeEnabled(); // saving drafts is still allowed
  });

  it('readOnly disables inputs; hideSaveButton removes Save / Finalize', async () => {
    await mount({ readOnly: true, hideSaveButton: true });
    inputsOf('Toned').forEach((i) => expect(i).toBeDisabled());
    expect(screen.queryByRole('button', { name: /^save$/i })).not.toBeInTheDocument();
  });

  it('shows the shift sales card when the parent renders actions in its bar', async () => {
    await mount({ renderActionsInBar: true, dailyTotal: 12345.5 });
    expect(screen.getByText('My Shift Sales')).toBeInTheDocument();
    expect(screen.getByText('12,345.50')).toBeInTheDocument();
  });
});

describe('InventoryForm — aggregated view', () => {
  it('is read-only: no save buttons, every input disabled', async () => {
    api.get.mockImplementation((url) => {
      if (url.startsWith('/api/products')) return resolved(products());
      if (url.startsWith('/api/rates')) return resolved(rates());
      return resolved({ products: [{ product_id: 1, opening_stock: 10, stock_5am: 20, stock_12pm: 8, stock_3pm: 2, route_return: 1, night_stock: 5 }] });
    });
    const p = props({ isAggregated: true, userShift: null });
    render(<InventoryForm {...p} />);
    await screen.findByText('TOTALS');
    // category rows are rendered by an effect after the first data render (same wait as mount())
    await waitFor(() => expect(document.querySelector('tr[id^="category-"]')).toBeTruthy());
    expect(api.get).toHaveBeenCalledWith('/api/inventory/daily/2026-04-03/aggregate');
    expect(screen.queryByRole('button', { name: /^save$/i })).not.toBeInTheDocument();
    expect(within(rowOf('Toned')).getAllByRole('spinbutton').every((i) => i.disabled)).toBe(true);
  });
});

describe('InventoryForm — layout editor (admin)', () => {
  const layoutProps = () => ({ enableDragDrop: true, showLayoutSaveButton: true, hideSaveButton: true, readOnly: true, onSaveLayout: vi.fn() });

  it('saves the category and product order and tells the parent', async () => {
    api.patch.mockResolvedValue({ data: {} });
    const { p } = await mount(layoutProps());
    fireEvent.click(screen.getByRole('button', { name: /save layout/i }));
    expect(screen.getByText('Save Layout Changes?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save Layout' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/categories/reorder', { categoryOrders: [{ id: 1, display_order: 0 }, { id: 2, display_order: 1 }] }));
    expect(api.patch).toHaveBeenCalledWith('/api/products/reorder', { productOrders: [
      { id: 1, display_order: 0 }, { id: 3, display_order: 1 }, { id: 2, display_order: 0 },
    ] });
    await waitFor(() => expect(p.onSaveLayout).toHaveBeenCalled());
  });

  it('dragging a category above another changes the saved category order', async () => {
    api.patch.mockResolvedValue({ data: {} });
    await mount(layoutProps());
    act(() => dnd.onDragEnd({ active: { id: 'cat-Curd' }, over: { id: 'cat-Milk' } }));
    fireEvent.click(screen.getByRole('button', { name: /save layout/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save Layout' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/categories/reorder', { categoryOrders: [{ id: 2, display_order: 0 }, { id: 1, display_order: 1 }] }));
  });

  it('dragging a product within its category reorders it; across categories is ignored', async () => {
    api.patch.mockResolvedValue({ data: {} });
    await mount(layoutProps());
    act(() => dnd.onDragEnd({ active: { id: 'prod-3' }, over: { id: 'prod-1' } })); // Full Cream above Toned
    act(() => dnd.onDragEnd({ active: { id: 'prod-2' }, over: { id: 'prod-1' } })); // Curd product onto Milk product: ignored
    fireEvent.click(screen.getByRole('button', { name: /save layout/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save Layout' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/products/reorder', { productOrders: [
      { id: 3, display_order: 0 }, { id: 1, display_order: 1 }, { id: 2, display_order: 0 },
    ] }));
  });

  it('ignores drops outside any target and drops onto itself', async () => {
    api.patch.mockResolvedValue({ data: {} });
    await mount(layoutProps());
    act(() => dnd.onDragEnd({ active: { id: 'cat-Curd' }, over: null }));
    act(() => dnd.onDragEnd({ active: { id: 'cat-Curd' }, over: { id: 'cat-Curd' } }));
    act(() => dnd.onDragEnd({ active: { id: 'cat-Curd' }, over: { id: 'prod-1' } })); // mixed kinds
    fireEvent.click(screen.getByRole('button', { name: /save layout/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save Layout' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/categories/reorder', { categoryOrders: [{ id: 1, display_order: 0 }, { id: 2, display_order: 1 }] }));
  });

  it('reports a failed layout save', async () => {
    api.patch.mockRejectedValue(new Error('x'));
    await mount(layoutProps());
    fireEvent.click(screen.getByRole('button', { name: /save layout/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Save Layout' }));
    expect(await screen.findByText('Failed to save layout order')).toBeInTheDocument();
    expect(screen.queryByText('Save Layout Changes?')).not.toBeInTheDocument();
  });

  it('cancel closes the layout dialog', async () => {
    await mount(layoutProps());
    fireEvent.click(screen.getByRole('button', { name: /save layout/i }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
    expect(screen.queryByText('Save Layout Changes?')).not.toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });
});
