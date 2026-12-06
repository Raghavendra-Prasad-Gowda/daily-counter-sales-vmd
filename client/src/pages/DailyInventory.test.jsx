/**
 * DailyInventory page tests — day/shift locks, shift banners, polling, form wiring.
 * InventoryForm is stubbed (own suite); it records the props the page passes.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected } from '../test/helpers';

const api = mockApi();
let currentUser;
const form = { props: null };
vi.mock('../api/axios', () => ({ default: api }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: currentUser }) }));
vi.mock('../components/InventoryForm', () => ({
  default: (props) => { form.props = props; return <div data-testid="inventory-form" />; },
}));

const { default: DailyInventory } = await import('./DailyInventory');

const morning = { id: 1, name: 'Morning', display_order: 1 };
const midday = { id: 2, name: 'Midday', display_order: 2 };
const shiftLock = (shift, over = {}) => ({
  shift_id: shift.id, shift_name: shift.name, display_order: shift.display_order,
  is_locked: false, credit_locked: false, locked_at: null, locked_by: null, ...over,
});

let dayLock;
let shiftLocks;

const stubGets = () => api.get.mockImplementation((url) => {
  if (url.startsWith('/api/inventory/lock/shift-lock/')) return resolved(shiftLocks);
  return resolved(dayLock);
});

beforeEach(() => {
  vi.clearAllMocks();
  form.props = null;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-03T06:00:00Z'));
  currentUser = { role: 'admin', username: 'manager' };
  dayLock = { is_locked: false, can_edit: true };
  shiftLocks = [shiftLock(morning), shiftLock(midday)];
  stubGets();
});
afterEach(() => vi.useRealTimers());

const mount = () => render(<DailyInventory />);

describe('DailyInventory — loading', () => {
  it('fetches the day lock and shift locks for today (India date)', async () => {
    mount();
    await screen.findByText('Shift Submission Status');
    expect(api.get).toHaveBeenCalledWith('/api/inventory/lock/2026-04-03', expect.any(Object));
    expect(api.get).toHaveBeenCalledWith('/api/inventory/lock/shift-lock/2026-04-03', expect.any(Object));
  });

  it('caps the date picker at today and refetches when the date changes', async () => {
    const { container } = mount();
    await screen.findByText('Shift Submission Status');
    const input = container.querySelector('input[type="date"]');
    expect(input).toHaveAttribute('max', '2026-04-03');
    fireEvent.change(input, { target: { value: '2026-04-01' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/inventory/lock/2026-04-01', expect.any(Object)));
    expect(api.get).toHaveBeenCalledWith('/api/inventory/lock/shift-lock/2026-04-01', expect.any(Object));
  });

  it('shows an error if lock status cannot be fetched, but not for a cancelled request', async () => {
    api.get.mockImplementation(() => rejected('x', 500));
    mount();
    expect(await screen.findByText('Failed to fetch lock status. Please refresh.')).toBeInTheDocument();
  });

  it('ignores cancelled requests', async () => {
    api.get.mockImplementation(() => Promise.reject(Object.assign(new Error('c'), { name: 'CanceledError' })));
    mount();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByText(/Failed to fetch lock status/)).not.toBeInTheDocument();
  });
});

describe('DailyInventory — admin', () => {
  it('has no stock entry form, only lock controls and shift statuses', async () => {
    mount();
    await screen.findByText('Shift Submission Status');
    expect(screen.queryByTestId('inventory-form')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /lock day/i })).toBeInTheDocument();
    expect(screen.getByText('Morning')).toBeInTheDocument();
    expect(screen.getByText('Midday')).toBeInTheDocument();
  });

  it('locks the day after confirmation, then reloads the status', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Shift Submission Status');
    fireEvent.click(screen.getByRole('button', { name: /lock day/i }));
    expect(screen.getByText('Lock Sheet')).toBeInTheDocument();
    expect(screen.getByText('Are you sure you want to lock this inventory sheet?')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    const before = api.get.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Lock' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/inventory/lock/2026-04-03'));
    expect(await screen.findByText('Sheet locked successfully')).toBeInTheDocument();
    expect(api.get.mock.calls.length).toBeGreaterThan(before);
  });

  it('unlocks a locked day after confirmation', async () => {
    dayLock = { is_locked: true, can_edit: false };
    api.delete.mockResolvedValue({ data: {} });
    mount();
    expect(await screen.findByText('This inventory sheet is locked for the day')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /unlock day/i }));
    expect(screen.getByText('Unlock Sheet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Unlock' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/inventory/lock/2026-04-03'));
    expect(await screen.findByText('Sheet unlocked successfully')).toBeInTheDocument();
  });

  it('cancelling the confirmation does not lock', async () => {
    mount();
    await screen.findByText('Shift Submission Status');
    fireEvent.click(screen.getByRole('button', { name: /lock day/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('reports a failed day lock', async () => {
    api.post.mockRejectedValue(new Error('x'));
    mount();
    await screen.findByText('Shift Submission Status');
    fireEvent.click(screen.getByRole('button', { name: /lock day/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Lock' }));
    expect(await screen.findByText('Failed to toggle lock status')).toBeInTheDocument();
  });

  it('shows each shift\'s submission state and who submitted it', async () => {
    shiftLocks = [
      shiftLock(morning, { is_locked: true, credit_locked: true, locked_at: '2026-04-03T03:00:00Z', locked_by: { username: 'ravi' } }),
      shiftLock(midday),
    ];
    mount();
    await screen.findByText('Shift Submission Status');
    expect(screen.getByText('by ravi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unlock Stock entries for Morning' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unlock Customer credit for Morning' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lock Stock entries for Midday' })).toBeInTheDocument();
  });

  it('locks and unlocks stock entries and customer credit independently, each with confirmation', async () => {
    shiftLocks = [
      shiftLock(morning, { is_locked: true, credit_locked: true, locked_by: { username: 'ravi' } }),
      shiftLock(midday),
    ];
    api.post.mockResolvedValue({ data: {} });
    api.delete.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Shift Submission Status');

    // Midday stock is open → lock it (scope=stock only)
    fireEvent.click(screen.getByRole('button', { name: 'Lock Stock entries for Midday' }));
    expect(screen.getByText('Lock Midday — Stock entries')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Lock Stock' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/inventory/lock/shift-lock/2026-04-03/2?scope=stock'));
    expect(await screen.findByText('Stock entries locked successfully')).toBeInTheDocument();

    // Morning customer credit is locked → unlock just the credit lock
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Customer credit for Morning' }));
    expect(screen.getByText('Unlock Morning — Customer credit')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Unlock Credit' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/inventory/lock/shift-lock/2026-04-03/1?scope=credit'));
    expect(await screen.findByText('Customer credit unlocked successfully')).toBeInTheDocument();

    // Morning stock entries are unlocked on their own too
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Stock entries for Morning' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Unlock Stock' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/inventory/lock/shift-lock/2026-04-03/1?scope=stock'));
  });

  it('reflects stock open / credit locked independently', async () => {
    shiftLocks = [shiftLock(morning, { is_locked: false, credit_locked: true, locked_by: { username: 'admin' } }), shiftLock(midday)];
    mount();
    await screen.findByText('Shift Submission Status');
    expect(screen.getAllByText('Stock entries: Open')).toHaveLength(2);
    expect(screen.getByText('Customer credit: Locked')).toBeInTheDocument();
  });

  it('reports failed shift lock / unlock', async () => {
    shiftLocks = [shiftLock(morning, { is_locked: true }), shiftLock(midday)];
    api.post.mockRejectedValue(new Error('x'));
    api.delete.mockRejectedValue(new Error('x'));
    mount();
    await screen.findByText('Shift Submission Status');
    fireEvent.click(screen.getByRole('button', { name: 'Lock Customer credit for Morning' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Lock Credit' }));
    expect(await screen.findByText('Failed to lock customer credit')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Stock entries for Morning' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Unlock Stock' }));
    expect(await screen.findByText('Failed to unlock stock entries')).toBeInTheDocument();
  });
});

describe('DailyInventory — salesperson', () => {
  const asSales = (shift) => { currentUser = { role: 'salesperson', username: 'ravi', shift }; };

  it('gets the entry form with their shift, the day lock and no admin controls', async () => {
    asSales(morning);
    mount();
    expect(await screen.findByTestId('inventory-form')).toBeInTheDocument();
    expect(screen.getByText('Morning Shift')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /lock day/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Shift Submission Status')).not.toBeInTheDocument();
    await waitFor(() => expect(form.props.lockStatus).toEqual(dayLock));
    expect(form.props).toMatchObject({ date: '2026-04-03', userShift: morning, prevShiftFinalized: true, shiftLocked: false });
  });

  it('tells a salesperson when stock is editable again but customer credit is still locked', async () => {
    asSales(morning);
    shiftLocks = [shiftLock(morning, { is_locked: false, credit_locked: true }), shiftLock(midday)];
    mount();
    expect(await screen.findByText(/Customer credit is locked for your shift/)).toBeInTheDocument();
    await waitFor(() => expect(form.props.shiftLocked).toBe(false));
  });

  it('shows the submitted banner and marks the form locked once their shift is finalized', async () => {
    asSales(morning);
    shiftLocks = [shiftLock(morning, { is_locked: true, locked_at: '2026-04-03T03:00:00Z' }), shiftLock(midday)];
    mount();
    expect(await screen.findByText(/Your shift has been submitted — stock entries are locked/)).toBeInTheDocument();
    expect(screen.getByText(/Submitted at/)).toBeInTheDocument();
    await waitFor(() => expect(form.props.shiftLocked).toBe(true));
  });

  it('warns a later shift when the previous shift has not submitted, and blocks finalize', async () => {
    asSales(midday);
    mount();
    expect(await screen.findByText(/The Morning shift has not submitted yet/)).toBeInTheDocument();
    await waitFor(() => expect(form.props.prevShiftFinalized).toBe(false));
  });

  it('no warning once the previous shift has submitted', async () => {
    asSales(midday);
    shiftLocks = [shiftLock(morning, { is_locked: true }), shiftLock(midday)];
    mount();
    await screen.findByTestId('inventory-form');
    await waitFor(() => expect(form.props.prevShiftFinalized).toBe(true));
    expect(screen.queryByText(/has not submitted yet/)).not.toBeInTheDocument();
  });

  it('shows the day-lock banner', async () => {
    asSales(morning);
    dayLock = { is_locked: true, can_edit: false };
    mount();
    expect(await screen.findByText('This inventory sheet is locked for the day')).toBeInTheDocument();
  });

  it('displays the running total reported by the form', async () => {
    asSales(morning);
    mount();
    await screen.findByTestId('inventory-form');
    act(() => form.props.onTotalCalculated({ amount: 1234 }));
    await waitFor(() => expect(form.props.dailyTotal).toBe(1234));
  });
});

describe('DailyInventory — previous shift changes mid-session (60 s polling)', () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-04-03T06:00:00Z'));
    currentUser = { role: 'salesperson', username: 'sam', shift: midday };
  });

  it('tells a later shift to reload when the previous shift finalizes', async () => {
    shiftLocks = [shiftLock(morning), shiftLock(midday)];
    mount();
    await screen.findByText(/The Morning shift has not submitted yet/);

    shiftLocks = [shiftLock(morning, { is_locked: true }), shiftLock(midday)];
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(await screen.findByText(/Previous shift has been finalized/)).toBeInTheDocument();

    const reload = vi.fn();
    const original = window.location;
    delete window.location;
    window.location = { reload };
    fireEvent.click(screen.getByRole('button', { name: 'Reload Now' }));
    expect(reload).toHaveBeenCalled();
    window.location = original;
  });

  it('warns when an admin reopens the previous shift, and the banner can be dismissed', async () => {
    shiftLocks = [shiftLock(morning, { is_locked: true }), shiftLock(midday)];
    mount();
    await screen.findByTestId('inventory-form');
    await waitFor(() => expect(form.props.prevShiftFinalized).toBe(true));

    shiftLocks = [shiftLock(morning), shiftLock(midday)];
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(await screen.findByText(/Admin has unlocked the previous shift/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/Admin has unlocked the previous shift/)).not.toBeInTheDocument();
  });

  it('does not poll for admins or for the first shift', async () => {
    currentUser = { role: 'salesperson', shift: morning };
    mount();
    await screen.findByTestId('inventory-form');
    const calls = api.get.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(180000); });
    expect(api.get.mock.calls.length).toBe(calls);
  });

  it('stops polling when unmounted', async () => {
    const { unmount } = mount();
    await screen.findByTestId('inventory-form');
    unmount();
    const calls = api.get.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(180000); });
    expect(api.get.mock.calls.length).toBe(calls);
  });
});

describe('DailyInventory — unsaved changes guard', () => {
  it('asks the browser to confirm leaving only while the form is dirty', async () => {
    currentUser = { role: 'salesperson', shift: morning };
    mount();
    await screen.findByTestId('inventory-form');

    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    act(() => form.props.onDirtyChange(true));
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);

    act(() => form.props.onDirtyChange(false));
    const cleanAgain = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanAgain);
    expect(cleanAgain.defaultPrevented).toBe(false);
  });
});
