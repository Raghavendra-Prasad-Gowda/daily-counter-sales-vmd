/**
 * Pagination tests — range summary and Prev / Next behaviour.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import Pagination from './Pagination';

const block = (page, total, limit = 25) => ({ total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });

describe('Pagination', () => {
  it('renders nothing without a pagination block or without rows', () => {
    const { container, rerender } = render(<Pagination pagination={null} onPageChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<Pagination pagination={block(1, 0)} onPageChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the visible range and the total with the given noun', () => {
    render(<Pagination pagination={block(2, 60)} onPageChange={() => {}} noun="entries" />);
    expect(screen.getByText('26–50')).toBeInTheDocument();
    expect(screen.getByText('60')).toBeInTheDocument();
    expect(screen.getByText(/entries/)).toBeInTheDocument();
  });

  it('caps the range at the total on the last page', () => {
    render(<Pagination pagination={block(3, 52)} onPageChange={() => {}} />);
    expect(screen.getByText('51–52')).toBeInTheDocument();
  });

  it('has no buttons when there is a single page', () => {
    render(<Pagination pagination={block(1, 10)} onPageChange={() => {}} />);
    expect(screen.getByText('1–10')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('disables Prev on the first page and Next on the last', () => {
    const { rerender } = render(<Pagination pagination={block(1, 60)} onPageChange={() => {}} />);
    expect(screen.getByRole('button', { name: /prev/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /next/i })).toBeEnabled();
    rerender(<Pagination pagination={block(3, 60)} onPageChange={() => {}} />);
    expect(screen.getByRole('button', { name: /prev/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();
  });

  it('asks for the previous or next page number', () => {
    const onPageChange = vi.fn();
    render(<Pagination pagination={block(2, 60)} onPageChange={onPageChange} />);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    fireEvent.click(screen.getByRole('button', { name: /prev/i }));
    expect(onPageChange.mock.calls).toEqual([[3], [1]]);
  });
});
