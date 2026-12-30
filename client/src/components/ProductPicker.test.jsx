/**
 * ProductPicker tests — products picked by brand, with quantities.
 */
import React, { useState } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ProductPicker from './ProductPicker';

const PRODUCTS = [
  { id: 1, name: 'Nandini HM', unit: 'Liters', category: { name: 'NANDINI' } },
  { id: 2, name: 'Nandini BC', unit: 'Liters', category: { name: 'NANDINI' } },
  { id: 3, name: 'Jersey M', unit: null, category: { name: 'JERSEY' } },
  { id: 4, name: 'Loose item' },
];

const Harness = ({ initial = [], onChange = () => {}, products = PRODUCTS }) => {
  const [value, setValue] = useState(initial);
  return <ProductPicker products={products} value={value} onChange={(items) => { setValue(items); onChange(items); }} />;
};
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const search = () => screen.getByLabelText('Search product to add');
const listed = () => within(screen.getByRole('list')).queryAllByRole('listitem').map((li) => li.getAttribute('aria-label'));

describe('ProductPicker', () => {
  it('shows one brand at a time, with uncategorised products under Other', () => {
    render(<Harness />);
    expect(listed()).toEqual(['Nandini HM', 'Nandini BC']);
    click('JERSEY');
    expect(listed()).toEqual(['Jersey M']);
    click('Other');
    expect(listed()).toEqual(['Loose item']);
  });

  it('adds with +, changes the quantity, and removes when it drops below 1', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    click('Add Nandini HM');
    expect(onChange).toHaveBeenLastCalledWith([{ id: 1, quantity: '1' }]);
    click('More Nandini HM');
    expect(screen.getByLabelText('Quantity of Nandini HM')).toHaveValue('2');
    fireEvent.change(screen.getByLabelText('Quantity of Nandini HM'), { target: { value: '2.5555x' } });
    expect(screen.getByLabelText('Quantity of Nandini HM')).toHaveValue('2.555');
    click('Less Nandini HM');
    click('Less Nandini HM');
    click('Less Nandini HM');
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('searches across brands, then shows what was added under its brand with the quantity ready to type', () => {
    render(<Harness />);
    fireEvent.change(search(), { target: { value: '  JERS ' } });
    expect(listed()).toEqual(['Jersey M']);
    click('Add Jersey M');
    expect(search()).toHaveValue('');
    expect(listed()).toEqual(['Jersey M']);
    const quantity = screen.getByLabelText('Quantity of Jersey M');
    expect(quantity).toHaveFocus();
    expect([quantity.selectionStart, quantity.selectionEnd]).toEqual([0, 1]);
    fireEvent.change(search(), { target: { value: 'zzz' } });
    expect(screen.getByText('No matching products')).toBeInTheDocument();
    expect(fireEvent.keyDown(search(), { key: 'Enter' })).toBe(false); // does not submit the form
  });

  it('counts per brand and lists everything added under "Added"', () => {
    render(<Harness initial={[{ id: 1, quantity: '' }, { id: 3, quantity: '4' }, { id: 99, quantity: '1' }]} />);
    expect(screen.getByRole('button', { name: /NANDINI\s*1/ })).toBeInTheDocument();
    click(/Added \(2\)/);
    expect(screen.getByRole('list', { name: 'Added products' })).toBeInTheDocument();
    expect(listed()).toEqual(['Nandini HM', 'Jersey M']);
    click('Remove Jersey M');
    expect(listed()).toEqual(['Nandini HM']);
    click(/Added \(1\)/);
    expect(listed()).toEqual(['Nandini HM', 'Nandini BC']);
  });

  it('stops at 50 products', () => {
    const many = Array.from({ length: 51 }, (_, i) => ({ id: i + 1, name: `P${i + 1}` }));
    render(<Harness products={many} initial={many.slice(0, 50).map((p) => ({ id: p.id, quantity: '1' }))} />);
    expect(screen.getByRole('button', { name: 'Add P51' })).toBeDisabled();
    expect(screen.queryByRole('group', { name: 'Brands' })).not.toBeInTheDocument(); // one group needs no buttons
  });
});
