import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Notification from './Notification';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('Notification — rendering', () => {
  it('renders nothing without a message', () => {
    const { container } = render(<Notification type="success" message="" onClose={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('success is a full-screen overlay with the message', () => {
    render(<Notification type="success" message="Saved!" onClose={vi.fn()} />);
    expect(screen.getByText('Success!')).toBeInTheDocument();
    expect(screen.getByText('Saved!')).toBeInTheDocument();
  });

  it('error is a full-screen overlay with the message', () => {
    render(<Notification type="error" message="Name is required" onClose={vi.fn()} />);
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText('Name is required')).toBeInTheDocument();
  });

  it('info and warning are toasts; unknown types fall back to info styling', () => {
    const { container, rerender } = render(<Notification type="info" message="FYI" onClose={vi.fn()} />);
    expect(container.querySelector('.bg-blue-600')).toBeInTheDocument();
    rerender(<Notification type="warning" message="Careful" onClose={vi.fn()} />);
    expect(container.querySelector('.bg-amber-500')).toBeInTheDocument();
    rerender(<Notification type="weird" message="?" onClose={vi.fn()} />);
    expect(container.querySelector('.bg-blue-600')).toBeInTheDocument();
  });

  it('a toast without onClose has no dismiss button', () => {
    render(<Notification type="info" message="FYI" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('Notification — error message sanitising', () => {
  it.each(['Prisma P2002 failed', 'database is down', 'ECONNREFUSED 127.0.0.1', 'request timeout', 'Internal Server Error', 'Network Error', 'bad SQL syntax', 'connection reset', 'FATAL: boom', 'connector error'])(
    'hides the technical message "%s"',
    (raw) => {
      render(<Notification type="error" message={raw} onClose={vi.fn()} />);
      expect(screen.queryByText(raw)).not.toBeInTheDocument();
      expect(screen.getByText(/server is experiencing issues/i)).toBeInTheDocument();
    }
  );

  it('keeps ordinary validation messages intact', () => {
    render(<Notification type="error" message="Password must be at least 8 characters" onClose={vi.fn()} />);
    expect(screen.getByText('Password must be at least 8 characters')).toBeInTheDocument();
  });

  it('never rewrites success messages', () => {
    render(<Notification type="success" message="Database backed up" onClose={vi.fn()} />);
    expect(screen.getByText('Database backed up')).toBeInTheDocument();
  });
});

describe('Notification — dismissal', () => {
  it('auto-closes after the default 5 seconds', () => {
    const onClose = vi.fn();
    render(<Notification type="info" message="hi" onClose={onClose} />);
    act(() => { vi.advanceTimersByTime(4999); });
    expect(onClose).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('honours a custom duration and a duration of 0 (sticky)', () => {
    const fast = vi.fn(); const sticky = vi.fn();
    render(<Notification type="info" message="a" onClose={fast} duration={1000} />);
    render(<Notification type="warning" message="b" onClose={sticky} duration={0} />);
    act(() => { vi.advanceTimersByTime(60000); });
    expect(fast).toHaveBeenCalledTimes(1);
    expect(sticky).not.toHaveBeenCalled();
  });

  it('cancels the timer when unmounted', () => {
    const onClose = vi.fn();
    const { unmount } = render(<Notification type="info" message="hi" onClose={onClose} />);
    unmount();
    act(() => { vi.advanceTimersByTime(10000); });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('the OK button and the backdrop close an overlay; clicking the card does not', () => {
    const onClose = vi.fn();
    const { container } = render(<Notification type="success" message="Done" onClose={onClose} duration={0} />);
    fireEvent.click(screen.getByText('Done'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(container.querySelector('.fixed.inset-0'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('the toast close button closes it', () => {
    const onClose = vi.fn();
    render(<Notification type="info" message="hi" onClose={onClose} duration={0} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onClose).toHaveBeenCalled();
  });
});
