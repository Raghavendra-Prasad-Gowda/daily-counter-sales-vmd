import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ConfirmationModal from './ConfirmationModal';
import ErrorBoundary from './ErrorBoundary';
import PageLoader from './PageLoader';
import CategoryNavigator from './CategoryNavigator';
import Notification from './Notification';

describe('ConfirmationModal', () => {
    const props = (over = {}) => ({ isOpen: true, onClose: vi.fn(), onConfirm: vi.fn(), title: 'Delete?', message: 'This cannot be undone', ...over });

    it('renders nothing when closed', () => {
        const { container } = render(<ConfirmationModal {...props({ isOpen: false })} />);
        expect(container).toBeEmptyDOMElement();
    });

    it('shows title, message and default button labels', () => {
        render(<ConfirmationModal {...props()} />);
        expect(screen.getByText('Delete?')).toBeInTheDocument();
        expect(screen.getByText('This cannot be undone')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    });

    it('supports custom labels', () => {
        render(<ConfirmationModal {...props({ confirmText: 'Yes, delete', cancelText: 'Keep' })} />);
        expect(screen.getByRole('button', { name: 'Yes, delete' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Keep' })).toBeInTheDocument();
    });

    it('confirm runs onConfirm and then closes', async () => {
        const p = props();
        const order = [];
        p.onConfirm.mockImplementation(() => order.push('confirm'));
        p.onClose.mockImplementation(() => order.push('close'));
        render(<ConfirmationModal {...p} />);
        await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
        expect(order).toEqual(['confirm', 'close']);
    });

    it('cancel and the X button close without confirming', async () => {
        const p = props();
        render(<ConfirmationModal {...p} />);
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(p.onClose).toHaveBeenCalledTimes(1);
        // the unlabeled X icon button is the first button in the DOM
        await userEvent.click(screen.getAllByRole('button')[0]);
        expect(p.onClose).toHaveBeenCalledTimes(2);
        expect(p.onConfirm).not.toHaveBeenCalled();
    });

    it('styles the confirm button as dangerous when requested', () => {
        render(<ConfirmationModal {...props({ isDanger: true })} />);
        expect(screen.getByRole('button', { name: 'Confirm' }).className).toMatch(/bg-red-600/);
    });

    it('uses the primary style by default', () => {
        render(<ConfirmationModal {...props()} />);
        expect(screen.getByRole('button', { name: 'Confirm' }).className).toMatch(/bg-blue-600/);
    });
});

describe('ErrorBoundary', () => {
    const Boom = () => { throw new Error('render exploded'); };

    it('renders children when nothing throws', () => {
        render(<ErrorBoundary><p>fine</p></ErrorBoundary>);
        expect(screen.getByText('fine')).toBeInTheDocument();
    });

    it('shows a fallback and logs when a child throws', () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        render(<ErrorBoundary><Boom /></ErrorBoundary>);
        expect(screen.getByText('Something went wrong')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
        expect(spy.mock.calls.some((c) => String(c[0]).includes('ErrorBoundary caught'))).toBe(true);
    });

    it('the reload button reloads the page', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const reload = vi.fn();
        const original = window.location;
        Object.defineProperty(window, 'location', { value: { reload }, writable: true, configurable: true });
        try {
            render(<ErrorBoundary><Boom /></ErrorBoundary>);
            await userEvent.click(screen.getByRole('button', { name: 'Reload page' }));
            expect(reload).toHaveBeenCalled();
        } finally {
            Object.defineProperty(window, 'location', { value: original, writable: true, configurable: true });
        }
    });

    it('does not leak the error message to the user', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        render(<ErrorBoundary><Boom /></ErrorBoundary>);
        expect(screen.queryByText(/render exploded/)).not.toBeInTheDocument();
    });
});

describe('PageLoader', () => {
    it('shows the brand and the default message', () => {
        render(<PageLoader />);
        expect(screen.getByText('Vikas Milk Dairy')).toBeInTheDocument();
        expect(screen.getByText('Loading…')).toBeInTheDocument();
    });

    it('shows a custom message', () => {
        render(<PageLoader message="Signing in…" />);
        expect(screen.getByText('Signing in…')).toBeInTheDocument();
    });
});

describe('CategoryNavigator', () => {
    const cats = [{ name: 'Milk', count: 5 }, { name: 'Curd', count: 3 }, { name: 'Ghee', count: 4 }];

    it('lists categories with their counts and a total', () => {
        render(<CategoryNavigator categories={cats} activeCategory="Milk" />);
        expect(screen.getByText('Categories')).toBeInTheDocument();
        expect(screen.getByText('Categories').parentElement).toHaveTextContent('3'); // total badge
        expect(screen.getByRole('button', { name: /Milk\s*5/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Curd\s*3/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Ghee\s*4/ })).toBeInTheDocument();
    });

    it('highlights only the active category', () => {
        render(<CategoryNavigator categories={cats} activeCategory="Curd" />);
        expect(screen.getByRole('button', { name: /Curd/ }).className).toMatch(/bg-blue-50/);
        expect(screen.getByRole('button', { name: /Milk/ }).className).not.toMatch(/bg-blue-50/);
    });

    it('collapses and expands when the header is clicked', async () => {
        render(<CategoryNavigator categories={cats} activeCategory="" />);
        await userEvent.click(screen.getByText('Categories'));
        expect(screen.queryByRole('button', { name: /Milk/ })).not.toBeInTheDocument();
        await userEvent.click(screen.getByText('Categories'));
        expect(screen.getByRole('button', { name: /Milk/ })).toBeInTheDocument();
    });

    it('scrolls smoothly to the category section when clicked', async () => {
        const target = document.createElement('div');
        target.id = 'category-Curd';
        target.getBoundingClientRect = () => ({ top: 300 });
        document.body.appendChild(target);
        window.scrollTo.mockClear();
        render(<CategoryNavigator categories={cats} activeCategory="" />);
        await userEvent.click(screen.getByRole('button', { name: /Curd/ }));
        expect(window.scrollTo).toHaveBeenCalledWith({ top: 300 + window.pageYOffset - 20, behavior: 'smooth' });
        target.remove();
    });

    it('does nothing when the section element is missing', async () => {
        window.scrollTo.mockClear();
        render(<CategoryNavigator categories={cats} activeCategory="" />);
        await userEvent.click(screen.getByRole('button', { name: /Milk/ }));
        expect(window.scrollTo).not.toHaveBeenCalled();
    });
});

describe('Notification', () => {
    it('renders nothing without a message', () => {
        const { container } = render(<Notification message="" />);
        expect(container).toBeEmptyDOMElement();
    });

    it('success shows a modal-style confirmation with an OK button', async () => {
        const onClose = vi.fn();
        render(<Notification type="success" message="Saved!" onClose={onClose} />);
        expect(screen.getByText('Success!')).toBeInTheDocument();
        expect(screen.getByText('Saved!')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'OK' }));
        expect(onClose).toHaveBeenCalled();
    });

    it('error shows the message and OK dismisses', async () => {
        const onClose = vi.fn();
        render(<Notification type="error" message="Name already exists" onClose={onClose} />);
        expect(screen.getByText('Something went wrong')).toBeInTheDocument();
        expect(screen.getByText('Name already exists')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'OK' }));
        expect(onClose).toHaveBeenCalled();
    });

    it('clicking the backdrop dismisses but clicking the card does not', async () => {
        const onClose = vi.fn();
        const { container } = render(<Notification type="success" message="Saved!" onClose={onClose} />);
        await userEvent.click(screen.getByText('Saved!'));
        expect(onClose).not.toHaveBeenCalled();
        await userEvent.click(container.querySelector('.fixed.inset-0'));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it.each([
        'Prisma client error', 'database is down', 'connector failed', 'FATAL: boom', 'ECONNREFUSED 127.0.0.1',
        'timeout of 90000ms exceeded', 'Internal Server Error', 'Network Error', 'bad SQL syntax', 'connection reset',
    ])('hides technical error text: %s', (msg) => {
        render(<Notification type="error" message={msg} />);
        expect(screen.queryByText(msg)).not.toBeInTheDocument();
        expect(screen.getByText(/server is experiencing issues/i)).toBeInTheDocument();
    });

    it('does not sanitise non-error notifications', () => {
        render(<Notification type="info" message="Database backup complete" />);
        expect(screen.getByText('Database backup complete')).toBeInTheDocument();
    });

    it('info and warning render as toasts with a close button', async () => {
        const onClose = vi.fn();
        const { rerender } = render(<Notification type="info" message="FYI" onClose={onClose} />);
        expect(screen.getByText('FYI').closest('div').className).toMatch(/bg-blue-600/);
        await userEvent.click(screen.getByRole('button'));
        expect(onClose).toHaveBeenCalled();
        rerender(<Notification type="warning" message="Careful" onClose={onClose} />);
        expect(screen.getByText('Careful').closest('div').className).toMatch(/bg-amber-500/);
    });

    it('toasts have no close button when onClose is omitted', () => {
        render(<Notification type="info" message="FYI" />);
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('unknown types fall back to the info style', () => {
        render(<Notification type="weird" message="hmm" />);
        expect(screen.getByText('hmm').closest('div').className).toMatch(/bg-blue-600/);
    });

    it('auto-dismisses after the default 5s', () => {
        vi.useFakeTimers();
        const onClose = vi.fn();
        render(<Notification type="info" message="soon gone" onClose={onClose} />);
        act(() => { vi.advanceTimersByTime(4999); });
        expect(onClose).not.toHaveBeenCalled();
        act(() => { vi.advanceTimersByTime(2); });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('respects a custom duration and duration=0 (sticky)', () => {
        vi.useFakeTimers();
        const onClose = vi.fn();
        const { unmount } = render(<Notification type="info" message="custom" onClose={onClose} duration={1000} />);
        act(() => { vi.advanceTimersByTime(1001); });
        expect(onClose).toHaveBeenCalledTimes(1);
        unmount();

        const sticky = vi.fn();
        render(<Notification type="info" message="sticky" onClose={sticky} duration={0} />);
        act(() => { vi.advanceTimersByTime(60000); });
        expect(sticky).not.toHaveBeenCalled();
    });

    it('cancels the timer on unmount', () => {
        vi.useFakeTimers();
        const onClose = vi.fn();
        const { unmount } = render(<Notification type="info" message="x" onClose={onClose} />);
        unmount();
        act(() => { vi.advanceTimersByTime(10000); });
        expect(onClose).not.toHaveBeenCalled();
    });
});
