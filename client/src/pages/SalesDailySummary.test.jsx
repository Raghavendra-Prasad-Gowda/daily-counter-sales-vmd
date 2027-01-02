/**
 * SalesDailySummary tests — the salesperson's read-only daily summary (same view as the admin one,
 * from the salesperson endpoint: no "Added by", no ledger links).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: SalesDailySummary } = await import('./SalesDailySummary');

const summary = (over = {}) => ({
  date: '2026-10-16',
  rows: [{ customer_id: 2, name: 'A Anil', mobile: '9000000001', credit_given: 320, recovered: 200, balance_owed: 620, products: [{ id: 1, name: 'Milk', unit: 'Packets', quantity: 8 }], payment_modes: ['UPI'], added_by: ['admin'] }],
  totals: { credit_given: 320, recovered: 200, balance_owed: 620 },
  total_outstanding: 1570,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-16T08:00:00+05:30'));
  api.get.mockImplementation(() => resolved(summary()));
});
afterEach(() => vi.useRealTimers());

const mount = () => render(<MemoryRouter><SalesDailySummary /></MemoryRouter>);

describe('SalesDailySummary', () => {
  it('reads the salesperson endpoint and links back to customer credit', async () => {
    mount();
    expect(await screen.findByText('A Anil')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/sales-credit/daily-summary', { params: { date: '2026-10-16', page: 1, limit: 25 } });
    expect(screen.getByRole('link', { name: /Back to customer credit/ })).toHaveAttribute('href', '/sales-credit');
    expect(screen.queryByRole('link', { name: /View by salesperson/ })).not.toBeInTheDocument();
  });

  it('labels the outstanding figure as the salesperson\'s own, not all customers', async () => {
    mount();
    await screen.findByText('A Anil');
    expect(screen.getByText('Your outstanding')).toBeInTheDocument();
    expect(screen.getByText('Unpaid from credit you gave')).toBeInTheDocument();
    expect(screen.queryByText('Total outstanding (all customers)')).not.toBeInTheDocument();
  });

  it('has no ledger column or links, and shows who added entries in the views', async () => {
    mount();
    await screen.findByText('A Anil');
    expect(screen.queryByRole('link', { name: /Open ledger/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Ledger')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Credit given' }));
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/sales-credit/daily-summary', { params: { date: '2026-10-16', page: 1, limit: 25, view: 'credit' } }));
    expect(await screen.findByText('Milk × 8 Packets')).toBeInTheDocument();
    expect(screen.getByText('Added by')).toBeInTheDocument();
    expect(screen.getByText('admin')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Recovered' }));
    expect(await screen.findByText('UPI')).toBeInTheDocument();
  });
});
