/**
 * SalesCreditReport tests — the salesperson's "My Credit Report" page: the credit report over the month so far,
 * read from the salesperson endpoint.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: SalesCreditReport } = await import('./SalesCreditReport');

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-21T08:00:00+05:30'));
  api.get.mockImplementation(() => resolved({
    from: '2026-12-01', to: '2026-12-21',
    rows: [{ id: 1, type: 'CREDIT_GIVEN', amount: 300, entry_date: '2026-12-02', customer_id: 2, customer_name: 'A Anil', customer_mobile: '9000000001', payment_mode: null, note: null, products: [], created_by: 5, created_by_name: 'priya' }],
    pagination: { total: 1, page: 1, limit: 25, totalPages: 1 },
    totals: { credit_given: 300, recovered: 0, entries: 1 },
  }));
});
afterEach(() => vi.useRealTimers());

describe('SalesCreditReport', () => {
  it('shows the month so far from the salesperson endpoint and links back to customer credit', async () => {
    render(<MemoryRouter><SalesCreditReport /></MemoryRouter>);
    expect(await screen.findByText('A Anil')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My Credit Report' })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/sales-credit/report', { params: { from: '2026-12-01', to: '2026-12-21', page: 1, limit: 25 } });
    expect(screen.getByRole('link', { name: /Back to customer credit/ })).toHaveAttribute('href', '/sales-credit');
  });
});
