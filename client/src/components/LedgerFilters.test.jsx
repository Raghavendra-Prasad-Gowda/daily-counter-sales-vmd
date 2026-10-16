/**
 * LedgerFilters tests — collapsible bar with one control per filterable column.
 */
import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import LedgerFilters from './LedgerFilters';
import { EMPTY_FILTERS } from '../utils/ledgerFilters';

const OPTIONS = {
  users: [{ id: 1, name: 'admin' }, { id: 5, name: 'priya' }],
  products: [{ id: 10, name: 'Milk 500ml' }, { id: 12, name: 'Curd 1kg' }],
};

const Harness = ({ initial = EMPTY_FILTERS, onChange = () => {}, matching = 4, total = 60 }) => {
  const [filters, setFilters] = useState(initial);
  return <LedgerFilters filters={filters} onChange={(f) => { setFilters(f); onChange(f); }} options={OPTIONS} matching={matching} total={total} />;
};
const openBar = () => fireEvent.click(screen.getByRole('button', { name: /^filters/i }));

describe('LedgerFilters', () => {
  it('is collapsed until the Filters button is clicked', () => {
    render(<Harness />);
    expect(screen.queryByLabelText('Type')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^filters/i })).toHaveAttribute('aria-expanded', 'false');
    openBar();
    expect(screen.getByLabelText('Type')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^filters/i })).toHaveAttribute('aria-expanded', 'true');
    openBar();
    expect(screen.queryByLabelText('Type')).not.toBeInTheDocument();
  });

  it('has a control for each filterable column', () => {
    render(<Harness />);
    openBar();
    ['Date from', 'Date to', 'Type', 'Product', 'Added by', 'Note contains', 'Min amount (₹)', 'Max amount (₹)']
      .forEach((label) => expect(screen.getByLabelText(label)).toBeInTheDocument());
  });

  it('offers the types, and only the people and products from this ledger', () => {
    render(<Harness />);
    openBar();
    expect(screen.getByRole('option', { name: 'Payment received' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Opening balance' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'priya' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Curd 1kg' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'All products' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Everyone' })).toBeInTheDocument();
  });

  it('reports each change with the other filters kept', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    openBar();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'PAYMENT' } });
    fireEvent.change(screen.getByLabelText('Added by'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Product'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Note contains'), { target: { value: 'wed' } });
    fireEvent.change(screen.getByLabelText('Date from'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('Date to'), { target: { value: '2026-02-01' } });
    fireEvent.change(screen.getByLabelText('Min amount (₹)'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Max amount (₹)'), { target: { value: '99' } });
    expect(onChange).toHaveBeenLastCalledWith({
      type: 'PAYMENT', created_by: '5', product_id: '10', q: 'wed', from: '2026-01-01', to: '2026-02-01', min_amount: '10', max_amount: '99',
    });
  });

  it('keeps the date pickers from crossing each other', () => {
    render(<Harness initial={{ ...EMPTY_FILTERS, from: '2026-01-01', to: '2026-02-01' }} />);
    openBar();
    expect(screen.getByLabelText('Date from')).toHaveAttribute('max', '2026-02-01');
    expect(screen.getByLabelText('Date to')).toHaveAttribute('min', '2026-01-01');
  });

  it('shows no count, match text or clear button when nothing is filtered', () => {
    render(<Harness />);
    expect(screen.queryByText(/entries match/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /clear filters/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/active filters/)).not.toBeInTheDocument();
  });

  it('shows the active count, how many entries match, and clears everything', () => {
    const onChange = vi.fn();
    render(<Harness initial={{ ...EMPTY_FILTERS, type: 'PAYMENT', q: 'x' }} onChange={onChange} matching={4} total={60} />);
    expect(screen.getByLabelText('2 active filters')).toHaveTextContent('2');
    expect(screen.getByText('4 of 60 entries match')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    expect(onChange).toHaveBeenCalledWith(EMPTY_FILTERS);
    expect(screen.queryByText(/entries match/)).not.toBeInTheDocument();
  });

  it('copes with missing options', () => {
    render(<LedgerFilters filters={EMPTY_FILTERS} onChange={() => {}} options={undefined} matching={0} total={0} />);
    openBar();
    expect(screen.getByRole('option', { name: 'All products' })).toBeInTheDocument();
  });
});
