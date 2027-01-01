import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Modal from './Modal';

const mount = (props) => {
  const onClose = vi.fn();
  render(<Modal title="Edit thing" subtitle="Line under it" onClose={onClose} {...props}><p>Body</p></Modal>);
  return onClose;
};

describe('Modal', () => {
  it('is a named dialog that closes from the X and with Escape', () => {
    const onClose = mount();
    expect(screen.getByRole('dialog', { name: 'Edit thing' })).toHaveTextContent('Line under it');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('cannot be closed while busy', () => {
    const onClose = mount({ busy: true });
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});
