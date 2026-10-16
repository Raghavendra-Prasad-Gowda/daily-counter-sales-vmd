import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ErrorBoundary from './ErrorBoundary';

const Boom = ({ explode = true }) => {
  if (explode) throw new Error('kaboom');
  return <div>all good</div>;
};

let errorSpy;
beforeEach(() => { errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => errorSpy.mockRestore());

describe('ErrorBoundary', () => {
  it('renders children when nothing throws', () => {
    render(<ErrorBoundary><Boom explode={false} /></ErrorBoundary>);
    expect(screen.getByText('all good')).toBeInTheDocument();
  });

  it('shows a friendly fallback instead of crashing, without exposing the error text', () => {
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.queryByText(/kaboom/)).not.toBeInTheDocument();
  });

  it('logs the error for diagnosis', () => {
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    expect(errorSpy).toHaveBeenCalledWith('ErrorBoundary caught:', expect.any(Error), expect.any(String));
  });

  it('the Reload button reloads the page', () => {
    const reload = vi.fn();
    const original = window.location;
    delete window.location;
    window.location = { reload };
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    fireEvent.click(screen.getByRole('button', { name: /reload page/i }));
    expect(reload).toHaveBeenCalled();
    window.location = original;
  });
});
