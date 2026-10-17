/**
 * ProductPicker tests — optional multi-select product search with chips.
 */
import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ProductPicker from './ProductPicker';

const PRODUCTS = [
  { id: 1, name: 'Milk 500ml', unit: 'pkt' },
  { id: 2, name: 'Curd 1kg', unit: null },
  { id: 3, name: 'Paneer' },
];

const Harness = ({ initial = [], onChange = () => {}, products = PRODUCTS }) => {
  const [value, setValue] = useState(initial);
  return <ProductPicker products={products} value={value} onChange={(items) => { setValue(items); onChange(items); }} />;
};
const search = () => screen.getByPlaceholderText(/search and add products/i);

describe('ProductPicker', () => {
  it('shows a quantity box with the product\'s unit for each chosen product, and reports what is typed', () => {
    const onChange = vi.fn();
    render(<Harness initial={[{ id: 1, quantity: '' }, { id: 2, quantity: '' }]} onChange={onChange} />);
    expect(screen.getByText('pkt')).toBeInTheDocument();
    expect(screen.getByText('qty')).toBeInTheDocument(); // product without a unit
    const box = screen.getByLabelText('Quantity of Milk 500ml');
    expect(box).toHaveAttribute('type', 'number');
    fireEvent.change(box, { target: { value: '2.5' } });
    expect(onChange).toHaveBeenLastCalledWith([{ id: 1, quantity: '2.5' }, { id: 2, quantity: '' }]);
    expect(box).toHaveValue(2.5);
  });

  it('lists every product on focus, with the unit when there is one', () => {
    render(<Harness />);
    fireEvent.focus(search());
    expect(screen.getByText('Milk 500ml')).toBeInTheDocument();
    expect(screen.getByText('· pkt')).toBeInTheDocument();
    expect(screen.getByText('Curd 1kg')).toBeInTheDocument();
    expect(screen.getByText('Paneer')).toBeInTheDocument();
  });

  it('filters by the search text, ignoring case', () => {
    render(<Harness />);
    fireEvent.change(search(), { target: { value: '  CUR ' } });
    expect(screen.getByText('Curd 1kg')).toBeInTheDocument();
    expect(screen.queryByText('Milk 500ml')).not.toBeInTheDocument();
  });

  it('says so when nothing matches', () => {
    render(<Harness />);
    fireEvent.change(search(), { target: { value: 'zzz' } });
    expect(screen.getByText('No matching products')).toBeInTheDocument();
  });

  it('adds several products as chips, clears the search each time, and hides chosen ones from the list', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(search(), { target: { value: 'milk' } });
    fireEvent.mouseDown(screen.getByText('Milk 500ml'));
    expect(search()).toHaveValue('');
    fireEvent.change(search(), { target: { value: 'paneer' } });
    fireEvent.mouseDown(screen.getByText('Paneer'));

    expect(onChange).toHaveBeenLastCalledWith([{ id: 1, quantity: '' }, { id: 3, quantity: '' }]);
    expect(screen.getByRole('button', { name: 'Remove Milk 500ml' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Paneer' })).toBeInTheDocument();

    fireEvent.focus(search());
    expect(screen.queryByText('Milk 500ml', { selector: 'li' })).not.toBeInTheDocument();
    expect(screen.getByText('Curd 1kg')).toBeInTheDocument();
  });

  it('removes a product with its chip button', () => {
    const onChange = vi.fn();
    render(<Harness initial={[{ id: 1, quantity: '' }, { id: 2, quantity: '' }]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Milk 500ml' }));
    expect(onChange).toHaveBeenCalledWith([{ id: 2, quantity: '' }]);
    expect(screen.queryByRole('button', { name: 'Remove Milk 500ml' })).not.toBeInTheDocument();
  });

  it('ignores selected ids that are no longer in the product list', () => {
    render(<Harness initial={[{ id: 1, quantity: '' }, { id: 99, quantity: '' }]} />);
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(1);
  });

  it('uses a custom label', () => {
    render(<ProductPicker products={PRODUCTS} value={[]} onChange={() => {}} label="Items" />);
    expect(screen.getByText('Items')).toBeInTheDocument();
  });
});
