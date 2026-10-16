import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ConfirmationModal from './ConfirmationModal';

const base = { onClose: vi.fn(), onConfirm: vi.fn(), title: 'Delete item?', message: 'This cannot be undone.' };

describe('ConfirmationModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<ConfirmationModal {...base} isOpen={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows title, message and default button labels when open', () => {
    render(<ConfirmationModal {...base} isOpen />);
    expect(screen.getByText('Delete item?')).toBeInTheDocument();
    expect(screen.getByText('This cannot be undone.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('supports custom button labels', () => {
    render(<ConfirmationModal {...base} isOpen confirmText="Yes, archive" cancelText="Not now" />);
    expect(screen.getByRole('button', { name: 'Yes, archive' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });

  it('Cancel only closes', () => {
    const onClose = vi.fn(); const onConfirm = vi.fn();
    render(<ConfirmationModal {...base} onClose={onClose} onConfirm={onConfirm} isOpen />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('the X button only closes', () => {
    const onClose = vi.fn(); const onConfirm = vi.fn();
    const { container } = render(<ConfirmationModal {...base} onClose={onClose} onConfirm={onConfirm} isOpen />);
    fireEvent.click(container.querySelector('button.text-gray-400'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('Confirm runs the action first, then closes', () => {
    const order = [];
    render(<ConfirmationModal {...base} isOpen onConfirm={() => order.push('confirm')} onClose={() => order.push('close')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(order).toEqual(['confirm', 'close']);
  });

  it('danger mode uses red styling; default uses blue', () => {
    const { container, rerender } = render(<ConfirmationModal {...base} isOpen />);
    expect(container.querySelector('.bg-blue-100')).toBeInTheDocument();
    rerender(<ConfirmationModal {...base} isOpen isDanger />);
    expect(container.querySelector('.bg-red-100')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' }).className).toMatch(/bg-red-600/);
  });
});
