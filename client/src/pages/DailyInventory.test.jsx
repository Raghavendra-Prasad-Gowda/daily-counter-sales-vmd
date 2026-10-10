import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
// The form has its own suite; here we only care about the props the page hands it.
const formProps = vi.hoisted(() => ({ current: null }));
vi.mock('../components/InventoryForm', () => ({
    default: (props) => {
        formProps.current = props;
        return <div data-testid="inventory-form">{props.date}|{String(props.shiftLocked)}|{String(props.prevShiftFinalized)}</div>;
    },
}));
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import DailyInventory from './DailyInventory';
import { ADMIN, SALESPERSON } from '../test/helpers';

const SHIFTS = [
    { shift_id: 1, shift_name: 'Morning', login_time: '05:00', display_order: 1, is_locked: false, locked_by: null, locked_at: null },
    { shift_id: 2, shift_name: 'Midday', login_time: '12:00', display_order: 2, is_locked: false, locked_by: null, locked_at: null },
    { shift_id: 3, shift_name: 'Evening', login_time: '17:00', display_order: 3, is_locked: false, locked_by: null, locked_at: null },
];
const MIDDAY_USER = { ...SALESPERSON, shift: { id: 2, name: 'Midday', display_order: 2, is_last_shift: false } };

let dayLock;
let shiftLocks;
const serve = () => {
    api.get.mockImplementation(async (url) => {
        if (url.includes('/shift-lock/')) return { data: shiftLocks };
        if (url.startsWith('/api/inventory/lock/')) return { data: dayLock };
        throw new Error(`unexpected GET ${url}`);
    });
};

beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-04-03T06:00:00Z') });
    dayLock = { is_locked: false };
    shiftLocks = structuredClone(SHIFTS);
    api.get.mockReset(); api.post.mockReset(); api.delete.mockReset();
    api.post.mockResolvedValue({}); api.delete.mockResolvedValue({});
    useAuth.mockReturnValue({ user: ADMIN });
    serve();
});
afterEach(() => vi.useRealTimers());

const mount = async () => {
    const view = render(<DailyInventory />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    return view;
};
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

describe('DailyInventory — common', () => {
    it('defaults to today in India time and forbids future dates', async () => {
        await mount();
        const date = document.querySelector('input[type="date"]');
        expect(date).toHaveValue('2026-04-03');
        expect(date).toHaveAttribute('max', '2026-04-03');
    });

    it('loads day and shift lock status for the selected date', async () => {
        await mount();
        expect(api.get).toHaveBeenCalledWith('/api/inventory/lock/2026-04-03', expect.any(Object));
        expect(api.get).toHaveBeenCalledWith('/api/inventory/lock/shift-lock/2026-04-03', expect.any(Object));
    });

    it('re-fetches when the date changes', async () => {
        await mount();
        fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-04-01' } });
        await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/inventory/lock/2026-04-01', expect.any(Object)));
    });

    it('shows an error notification if lock status cannot be loaded', async () => {
        api.get.mockRejectedValue(new Error('down'));
        await mount();
        expect(await screen.findByText('Failed to fetch lock status. Please refresh.')).toBeInTheDocument();
    });

    it('stays quiet when the request is aborted by navigation', async () => {
        api.get.mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'CanceledError' }));
        await mount();
        expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
    });

    it('shows the day-lock banner when the day is locked', async () => {
        dayLock = { is_locked: true };
        await mount();
        expect(await screen.findByText('This inventory sheet is locked for the day')).toBeInTheDocument();
    });
});

describe('DailyInventory — admin', () => {
    it('does not render the entry form', async () => {
        await mount();
        expect(screen.queryByTestId('inventory-form')).not.toBeInTheDocument();
    });

    it('shows each shift with its submission state', async () => {
        shiftLocks[0] = { ...shiftLocks[0], is_locked: true, locked_at: '2026-04-03T08:00:00Z', locked_by: { username: 'amy' } };
        shiftLocks[1] = { ...shiftLocks[1], locked_by: { username: 'boss' } }; // unlocked by admin
        await mount();
        expect(await screen.findByText('Shift Submission Status')).toBeInTheDocument();
        expect(screen.getByText('Submitted')).toBeInTheDocument();
        expect(screen.getByText('by amy')).toBeInTheDocument();
        expect(screen.getByText('Unlocked — open for re-editing')).toBeInTheDocument();
        expect(screen.getByText('Not yet submitted')).toBeInTheDocument();
    });

    it('locks the day after confirmation', async () => {
        await mount();
        const u = user();
        await u.click(await screen.findByRole('button', { name: /Lock Day/ }));
        expect(screen.getByText('Lock Sheet')).toBeInTheDocument();
        expect(api.post).not.toHaveBeenCalled();
        await u.click(screen.getByRole('button', { name: 'Yes, Lock' }));
        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/inventory/lock/2026-04-03'));
        expect(await screen.findByText('Sheet locked successfully')).toBeInTheDocument();
    });

    it('unlocks a locked day after confirmation', async () => {
        dayLock = { is_locked: true };
        await mount();
        const u = user();
        await u.click(await screen.findByRole('button', { name: /Unlock Day/ }));
        await u.click(screen.getByRole('button', { name: 'Yes, Unlock' }));
        await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/inventory/lock/2026-04-03'));
        expect(await screen.findByText('Sheet unlocked successfully')).toBeInTheDocument();
    });

    it('reports a failed day lock', async () => {
        api.post.mockRejectedValue(new Error('x'));
        await mount();
        const u = user();
        await u.click(await screen.findByRole('button', { name: /Lock Day/ }));
        await u.click(screen.getByRole('button', { name: 'Yes, Lock' }));
        expect(await screen.findByText('Failed to toggle lock status')).toBeInTheDocument();
    });

    it('cancelling the confirmation changes nothing', async () => {
        await mount();
        const u = user();
        await u.click(await screen.findByRole('button', { name: /Lock Day/ }));
        await u.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(api.post).not.toHaveBeenCalled();
    });

    it('locks an individual shift with its own confirmation', async () => {
        await mount();
        const u = user();
        const lockButtons = await screen.findAllByRole('button', { name: /^Lock$/ });
        await u.click(lockButtons[1]); // Midday
        expect(screen.getByText('Lock Midday Shift')).toBeInTheDocument();
        await u.click(screen.getByRole('button', { name: 'Yes, Lock Shift' }));
        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/inventory/lock/shift-lock/2026-04-03/2'));
        expect(await screen.findByText('Shift locked successfully')).toBeInTheDocument();
    });

    it('unlocks an individual shift with its own confirmation', async () => {
        shiftLocks[0] = { ...shiftLocks[0], is_locked: true };
        await mount();
        const u = user();
        await u.click(await screen.findByRole('button', { name: /Unlock$/ }));
        expect(screen.getByText('Unlock Morning Shift')).toBeInTheDocument();
        await u.click(screen.getByRole('button', { name: 'Yes, Unlock Shift' }));
        await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/inventory/lock/shift-lock/2026-04-03/1'));
        expect(await screen.findByText('Shift unlocked successfully')).toBeInTheDocument();
    });

    it('reports failed shift lock / unlock', async () => {
        api.post.mockRejectedValue(new Error('x'));
        api.delete.mockRejectedValue(new Error('x'));
        shiftLocks[0] = { ...shiftLocks[0], is_locked: true };
        await mount();
        const u = user();
        await u.click((await screen.findAllByRole('button', { name: /^Lock$/ }))[0]);
        await u.click(screen.getByRole('button', { name: 'Yes, Lock Shift' }));
        expect(await screen.findByText('Failed to lock shift')).toBeInTheDocument();
        await u.click(screen.getByRole('button', { name: 'OK' }));
        await u.click(await screen.findByRole('button', { name: /Unlock$/ }));
        await u.click(screen.getByRole('button', { name: 'Yes, Unlock Shift' }));
        expect(await screen.findByText('Failed to unlock shift')).toBeInTheDocument();
    });

    it('does not poll for lock status', async () => {
        await mount();
        const calls = api.get.mock.calls.length;
        await act(async () => { await vi.advanceTimersByTimeAsync(180000); });
        expect(api.get.mock.calls.length).toBe(calls);
    });
});

describe('DailyInventory — salesperson', () => {
    beforeEach(() => useAuth.mockReturnValue({ user: SALESPERSON }));

    it('renders the entry form for the chosen date and shows their shift', async () => {
        await mount();
        expect(await screen.findByTestId('inventory-form')).toHaveTextContent('2026-04-03|false|true');
        expect(screen.getByText('Morning Shift')).toBeInTheDocument();
        expect(screen.queryByText(/Day Lock/)).not.toBeInTheDocument();
        expect(screen.queryByText('Shift Submission Status')).not.toBeInTheDocument();
    });

    it('tells the user when their shift is already submitted', async () => {
        shiftLocks[0] = { ...shiftLocks[0], is_locked: true, locked_at: '2026-04-03T08:00:00Z' };
        await mount();
        expect(await screen.findByText(/Your shift has been submitted and locked/)).toBeInTheDocument();
        expect(screen.getByText(/Submitted at/)).toBeInTheDocument();
        expect(screen.getByTestId('inventory-form')).toHaveTextContent('|true|');
    });

    it('computes the day total from the form callback', async () => {
        await mount();
        act(() => formProps.current.onTotalCalculated({ amount: 321, profit: 5 }));
        expect(formProps.current.dailyTotal).toBe(321);
    });

    it('reloads lock status after the form saves', async () => {
        await mount();
        const before = api.get.mock.calls.length;
        await act(async () => { await formProps.current.onSave(); });
        expect(api.get.mock.calls.length).toBeGreaterThan(before);
    });

    it('registers a beforeunload guard only while there are unsaved changes', async () => {
        await mount();
        const evt = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e; };
        expect(evt().defaultPrevented).toBe(false);
        act(() => formProps.current.onDirtyChange(true));
        expect(evt().defaultPrevented).toBe(true);
        act(() => formProps.current.onDirtyChange(false));
        expect(evt().defaultPrevented).toBe(false);
    });
});

describe('DailyInventory — later-shift salesperson', () => {
    beforeEach(() => useAuth.mockReturnValue({ user: MIDDAY_USER }));

    it('is warned and blocked from finalizing while the previous shift is pending', async () => {
        await mount();
        expect(await screen.findByText(/The Morning shift has not submitted yet/)).toBeInTheDocument();
        expect(screen.getByTestId('inventory-form')).toHaveTextContent('|false|false');
        expect(formProps.current.prevShiftFinalized).toBe(false);
    });

    it('can finalize once the previous shift is locked', async () => {
        shiftLocks[0] = { ...shiftLocks[0], is_locked: true };
        await mount();
        expect(screen.queryByText(/has not submitted yet/)).not.toBeInTheDocument();
        expect(formProps.current.prevShiftFinalized).toBe(true);
    });

    it('polls shift locks every 60 seconds and stops on unmount', async () => {
        const { unmount } = await mount();
        const calls = () => api.get.mock.calls.filter(([u]) => u.includes('/shift-lock/')).length;
        const start = calls();
        await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
        expect(calls()).toBe(start + 1);
        await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
        expect(calls()).toBe(start + 2);
        unmount();
        await act(async () => { await vi.advanceTimersByTimeAsync(180000); });
        expect(calls()).toBe(start + 2);
    });

    it('prompts a reload when the previous shift is finalized mid-session', async () => {
        await mount();
        shiftLocks = shiftLocks.map((s, i) => (i === 0 ? { ...s, is_locked: true } : s));
        await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
        expect(await screen.findByText(/Previous shift has been finalized/)).toBeInTheDocument();

        const reload = vi.fn();
        const original = window.location;
        Object.defineProperty(window, 'location', { value: { reload }, writable: true, configurable: true });
        try {
            await user().click(screen.getByRole('button', { name: 'Reload Now' }));
            expect(reload).toHaveBeenCalled();
        } finally {
            Object.defineProperty(window, 'location', { value: original, writable: true, configurable: true });
        }
    });

    it('warns when an admin re-opens the previous shift, and the banner can be dismissed', async () => {
        shiftLocks[0] = { ...shiftLocks[0], is_locked: true };
        await mount();
        shiftLocks = shiftLocks.map((s, i) => (i === 0 ? { ...s, is_locked: false } : s));
        await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
        expect(await screen.findByText(/Admin has unlocked the previous shift/)).toBeInTheDocument();
        await user().click(screen.getByRole('button', { name: 'Dismiss' }));
        expect(screen.queryByText(/Admin has unlocked the previous shift/)).not.toBeInTheDocument();
    });
});

describe('DailyInventory — first-shift salesperson', () => {
    it('does not poll', async () => {
        useAuth.mockReturnValue({ user: SALESPERSON });
        await mount();
        const calls = api.get.mock.calls.length;
        await act(async () => { await vi.advanceTimersByTimeAsync(180000); });
        expect(api.get.mock.calls.length).toBe(calls);
    });
});
