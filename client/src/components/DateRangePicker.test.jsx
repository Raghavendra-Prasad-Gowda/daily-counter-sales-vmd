/**
 * DateRangePicker — keeps the range valid.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import DateRangePicker from './DateRangePicker';

const mount = () => {
  const onChange = vi.fn();
  render(<DateRangePicker fromDate="2026-04-01" toDate="2026-04-03" maxDate="2026-04-03" onChange={onChange} />);
  return onChange;
};

describe('DateRangePicker', () => {
  it('ignores a cleared date box rather than asking for an empty date', () => {
    const onChange = mount();
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '' } });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('moves the other end along when the range would be back to front', () => {
    const onChange = mount();
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-04-05' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-03-30' } });
    expect(onChange.mock.calls).toEqual([['2026-04-05', '2026-04-05'], ['2026-03-30', '2026-03-30']]);
  });
});
