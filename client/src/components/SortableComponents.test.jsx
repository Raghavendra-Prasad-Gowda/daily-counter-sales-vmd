/**
 * SortableCategoryHeader / SortableProductRow tests.
 * Rendered inside real dnd-kit contexts (useSortable needs them), in a table body.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { describe, it, expect, vi } from 'vitest';
import { SortableCategoryHeader, SortableProductRow } from './SortableComponents';

const inTable = (ui, ids = ['Milk', 1]) =>
  render(
    <DndContext>
      <SortableContext items={ids}>
        <table><tbody>{ui}</tbody></table>
      </SortableContext>
    </DndContext>
  );

const headerProps = (over = {}) => ({
  category: 'Milk', categoryProducts: [{ id: 1 }, { id: 2 }, { id: 3 }], isCollapsed: false, onToggle: vi.fn(),
  completionPercentage: 66.6, filledCount: 2, totalCount: 3, categoryTotalAmount: 1234.5, categoryTotalProfit: 300,
  isAggregated: false, ...over,
});

describe('SortableCategoryHeader', () => {
  it('shows the name, item count and sales total, with an anchor id for scrolling', () => {
    const { container } = inTable(<SortableCategoryHeader {...headerProps()} />);
    expect(screen.getByText('Milk')).toBeInTheDocument();
    expect(screen.getByText('3 items')).toBeInTheDocument();
    expect(screen.getByText('Sales: ₹1,234.50')).toBeInTheDocument();
    expect(container.querySelector('tr#category-Milk')).toBeInTheDocument();
  });

  it('entry mode shows completion progress and hides profit', () => {
    inTable(<SortableCategoryHeader {...headerProps()} />);
    expect(screen.getByText('2/3 filled (67%)')).toBeInTheDocument();
    expect(screen.queryByText(/Profit:/)).not.toBeInTheDocument();
  });

  it.each([
    [100, 'bg-green-500', 'text-green-700'],
    [50, 'bg-blue-500', 'text-blue-700'],
    [10, 'bg-yellow-500', 'text-yellow-700'],
    [0, 'bg-gray-300', 'text-gray-500'],
  ])('progress at %i%% is coloured %s', (pct, barClass, textClass) => {
    const { container } = inTable(<SortableCategoryHeader {...headerProps({ completionPercentage: pct })} />);
    expect(container.querySelector(`.h-full.${barClass}`)).toBeInTheDocument();
    expect(container.querySelector(`span.${textClass}`)).toBeInTheDocument();
  });

  it('the progress bar width follows the percentage', () => {
    const { container } = inTable(<SortableCategoryHeader {...headerProps({ completionPercentage: 40 })} />);
    expect(container.querySelector('.h-full')).toHaveStyle({ width: '40%' });
  });

  it('aggregated mode shows profit and no progress bar', () => {
    inTable(<SortableCategoryHeader {...headerProps({ isAggregated: true })} />);
    expect(screen.getByText('Profit: ₹300.00')).toBeInTheDocument();
    expect(screen.queryByText(/filled/)).not.toBeInTheDocument();
  });

  it('the chevron toggles collapse', () => {
    const onToggle = vi.fn();
    inTable(<SortableCategoryHeader {...headerProps({ onToggle })} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('shows a drag handle only when drag-and-drop is enabled', () => {
    const { container, rerender } = inTable(<SortableCategoryHeader {...headerProps()} />);
    expect(container.querySelector('.cursor-grab')).not.toBeInTheDocument();
    rerender(
      <DndContext><SortableContext items={['Milk']}><table><tbody>
        <SortableCategoryHeader {...headerProps({ enableDragDrop: true })} />
      </tbody></table></SortableContext></DndContext>
    );
    expect(container.querySelector('.cursor-grab')).toBeInTheDocument();
  });

  it('spans the number of columns it is given', () => {
    const { container } = inTable(<SortableCategoryHeader {...headerProps({ colSpan: 9 })} />);
    expect(container.querySelector('td')).toHaveAttribute('colspan', '9');
  });
});

const product = { id: 1, name: 'Toned Milk 500ml', type: 'Toned', unit: 'pkt' };
const rowData = (over = {}) => ({ stock_received: '20', stock_3pm_received: '2', route_return: '1', night_stock: '5', ...over });
const rowProps = (over = {}) => ({
  product, data: rowData(), openingStock: 10, handleInputChange: vi.fn(), isDisabled: false, isAggregated: false,
  calculateRow: vi.fn(() => ({ totalFlow: 30, soldQty: 25, totalCost: 1250, sellingPrice: 50, totalProfit: 250 })),
  ...over,
});

describe('SortableProductRow — entry mode', () => {
  it('shows the product type (falling back to name), unit, opening stock and computed values', () => {
    const props = rowProps();
    inTable(<SortableProductRow {...props} />);
    expect(screen.getByText('Toned')).toBeInTheDocument();
    expect(screen.getByText('pkt')).toBeInTheDocument();
    expect(screen.getByText('10.00')).toBeInTheDocument();  // opening
    expect(screen.getByText('30.00')).toBeInTheDocument();  // total flow
    expect(screen.getByText('25.00')).toBeInTheDocument();  // sold
    expect(screen.getByText('50.00')).toBeInTheDocument();  // price
    expect(screen.getByText('₹1,250.00')).toBeInTheDocument();
    expect(props.calculateRow).toHaveBeenCalledWith(1, props.data);
  });

  it('falls back to the product name when there is no type', () => {
    inTable(<SortableProductRow {...rowProps({ product: { ...product, type: null } })} />);
    expect(screen.getByText('Toned Milk 500ml')).toBeInTheDocument();
  });

  it('shows — when the opening stock is not known yet', () => {
    inTable(<SortableProductRow {...rowProps({ openingStock: null })} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('has stock-received and night-stock inputs that report changes by field name', () => {
    const handleInputChange = vi.fn();
    inTable(<SortableProductRow {...rowProps({ handleInputChange })} />);
    const [received, night] = screen.getAllByRole('spinbutton');
    expect(received).toHaveValue(20);
    expect(night).toHaveValue(5);
    fireEvent.change(received, { target: { value: '21' } });
    fireEvent.change(night, { target: { value: '4' } });
    expect(handleInputChange).toHaveBeenCalledWith(1, 'stock_received', '21');
    expect(handleInputChange).toHaveBeenCalledWith(1, 'night_stock', '4');
  });

  it('inputs refuse negatives in the browser (min 0, step 0.01)', () => {
    inTable(<SortableProductRow {...rowProps()} />);
    screen.getAllByRole('spinbutton').forEach((i) => {
      expect(i).toHaveAttribute('min', '0');
      expect(i).toHaveAttribute('step', '0.01');
    });
  });

  it('3 PM and route-return inputs exist only for shifts with route return', () => {
    const handleInputChange = vi.fn();
    const { unmount } = inTable(<SortableProductRow {...rowProps({ handleInputChange })} />);
    expect(screen.getAllByRole('spinbutton')).toHaveLength(2);
    unmount();

    inTable(<SortableProductRow {...rowProps({ hasRouteReturn: true, handleInputChange })} />);
    const inputs = screen.getAllByRole('spinbutton');
    expect(inputs).toHaveLength(4);
    const [received, threePm, returns] = inputs;
    fireEvent.change(threePm, { target: { value: '3' } });
    fireEvent.change(returns, { target: { value: '2' } });
    expect(received).toHaveValue(20);
    expect(handleInputChange).toHaveBeenCalledWith(1, 'stock_3pm_received', '3');
    expect(handleInputChange).toHaveBeenCalledWith(1, 'route_return', '2');
  });

  it('a missing 3 PM value renders as an empty input', () => {
    inTable(<SortableProductRow {...rowProps({ hasRouteReturn: true, data: rowData({ stock_3pm_received: undefined }) })} />);
    expect(screen.getAllByRole('spinbutton')[1]).toHaveValue(null);
  });

  it('disables every input when locked', () => {
    inTable(<SortableProductRow {...rowProps({ isDisabled: true, hasRouteReturn: true })} />);
    screen.getAllByRole('spinbutton').forEach((i) => expect(i).toBeDisabled());
  });

  it('marks negative values in red and negative sold quantity in red', () => {
    inTable(<SortableProductRow {...rowProps({
      hasRouteReturn: true,
      data: rowData({ stock_received: '-1', stock_3pm_received: '-2', route_return: '-3', night_stock: '-4' }),
      calculateRow: () => ({ totalFlow: 1, soldQty: -5, totalCost: -250, sellingPrice: 50, totalProfit: 0 }),
    })} />);
    screen.getAllByRole('spinbutton').forEach((i) => expect(i.className).toMatch(/border-red-500/));
    expect(screen.getByText('-5.00')).toHaveClass('text-red-600');
  });

  it('has no profit column in entry mode', () => {
    inTable(<SortableProductRow {...rowProps()} />);
    // name, opening, received, total flow, night stock, sold, price, sales
    expect(screen.getAllByRole('cell')).toHaveLength(8);
    expect(screen.queryByText('₹250.00')).not.toBeInTheDocument();
  });
});

describe('SortableProductRow — aggregated mode', () => {
  const aggProps = (over = {}) => rowProps({
    isAggregated: true,
    data: { stock_5am: '11', stock_12pm: '6', stock_3pm: '2', route_return: '1', night_stock: '3' },
    ...over,
  });

  it('shows the four stock columns read-only plus profit', () => {
    inTable(<SortableProductRow {...aggProps()} />);
    expect(screen.queryAllByRole('spinbutton').length).toBe(1); // only night stock remains an input
    expect(screen.getByText('11.00', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getByText('6.00', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getByText('₹250.00')).toBeInTheDocument(); // profit
    expect(screen.getAllByRole('cell')).toHaveLength(12);
  });

  it('shows — for stock columns that have no number', () => {
    inTable(<SortableProductRow {...aggProps({ data: { stock_5am: '10', night_stock: '3' } })} />);
    expect(screen.getAllByText('—').length).toBe(3);
  });
});

describe('SortableProductRow — drag handle', () => {
  it('appears only when drag-and-drop is enabled', () => {
    const { container, unmount } = inTable(<SortableProductRow {...rowProps()} />);
    expect(container.querySelector('svg.w-3.h-3')).not.toBeInTheDocument();
    unmount();
    const second = inTable(<SortableProductRow {...rowProps({ enableDragDrop: true })} />);
    expect(second.container.querySelector('svg.w-3.h-3')).toBeInTheDocument();
  });
});
