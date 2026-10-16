/**
 * Dashboard tests — stats cards, role-based visibility, sales donut, errors.
 * Only Date is faked so promises and RTL polling keep working.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved } from '../test/helpers';

const api = mockApi();
let currentUser;
vi.mock('../api/axios', () => ({ default: api }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: currentUser }) }));

const { default: Dashboard } = await import('./Dashboard');

const admin = { role: 'admin', username: 'm' };
const salesperson = { role: 'salesperson', username: 'r' };

const item = (name, total_sales) => ({ productName: name, total_sales });

const report = (over = {}) => ({
  totalAmount: 125000.5, totalProfit: 25000, topProduct: 'Toned Milk',
  items: [item('Toned Milk', 80000), item('Curd', 45000.5)], ...over,
});

const stubApi = (rep = report(), products = [{ id: 1 }, { id: 2 }, { id: 3 }]) => {
  api.get.mockImplementation((url) => resolved(url.startsWith('/api/reports') ? rep : products));
};

const mount = () => render(<MemoryRouter><Dashboard /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-03T06:00:00Z'));
  currentUser = admin;
});
afterEach(() => vi.useRealTimers());

describe('Dashboard — loading and fetching', () => {
  it('shows a loader, then fetches today\'s report (India date) and the product list', async () => {
    stubApi();
    mount();
    expect(screen.getByText('Loading dashboard…')).toBeInTheDocument();
    await screen.findByText('Total Sales');
    expect(api.get).toHaveBeenCalledWith('/api/reports/daily/2026-04-03', expect.any(Object));
    expect(api.get).toHaveBeenCalledWith('/api/products', expect.any(Object));
  });

  it('refetches for a newly chosen date and caps the picker at today', async () => {
    stubApi();
    const { container } = mount();
    await screen.findByText('Total Sales');
    const input = container.querySelector('input[type="date"]');
    expect(input).toHaveAttribute('max', '2026-04-03');
    fireEvent.change(input, { target: { value: '2026-04-01' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/reports/daily/2026-04-01', expect.any(Object)));
  });

  it('shows an error notification when loading fails', async () => {
    api.get.mockRejectedValue(new Error('boom'));
    mount();
    expect(await screen.findByText('Failed to load dashboard data. Please refresh.')).toBeInTheDocument();
  });

  it('stays silent when the request was cancelled (navigation / date change)', async () => {
    api.get.mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'CanceledError' }));
    mount();
    await screen.findByText('Total Sales');
    expect(screen.queryByText(/Failed to load/)).not.toBeInTheDocument();
  });
});

describe('Dashboard — admin view', () => {
  it('shows sales, profit, product count and the top product', async () => {
    stubApi();
    mount();
    expect((await screen.findAllByText('₹1,25,000.5')).length).toBeGreaterThan(0); // card + donut centre
    expect(screen.getByText('₹25,000')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getAllByText('Toned Milk').length).toBeGreaterThan(0);
    expect(screen.getByText('Daily Profit')).toBeInTheDocument();
  });

  it('links the cards to the report for the selected date', async () => {
    stubApi();
    mount();
    await screen.findByText('Total Sales');
    expect(screen.getByText('Total Sales').closest('a')).toHaveAttribute('href', '/reports?date=2026-04-03');
    expect(screen.getByText('Total Products').closest('a')).toHaveAttribute('href', '/products');
  });

  it('draws the sales distribution with percentages and totals', async () => {
    stubApi();
    mount();
    expect(await screen.findByText('Sales Distribution')).toBeInTheDocument();
    expect(screen.getByText('64.0%')).toBeInTheDocument(); // 80000 / 125000.5
    expect(screen.getByText('36.0%')).toBeInTheDocument();
    expect(screen.getByText('₹1,25,000.5', { selector: 'span.text-lg' })).toBeInTheDocument();
  });

  it('groups everything beyond the top five into "Others"', async () => {
    const many = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n, i) => item(n, 700 - i * 100)); // 700..100
    stubApi(report({ items: many }));
    mount();
    expect(await screen.findByText('Others')).toBeInTheDocument();
    expect(screen.queryByText('G')).not.toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('E')).toBeInTheDocument();
    expect(screen.queryByText('F')).not.toBeInTheDocument();
    // Others = F(200) + G(100) = 300 of 2800 total
    expect(screen.getAllByText('₹300').length).toBeGreaterThan(0);
  });

  it('shows an empty state when nothing was sold', async () => {
    stubApi(report({ items: [], totalAmount: 0, totalProfit: 0, topProduct: null }));
    mount();
    expect(await screen.findByText('No sales data recorded for this date.')).toBeInTheDocument();
    expect(screen.getByText('N/A')).toBeInTheDocument();
  });

  it('treats a missing profit as zero', async () => {
    stubApi(report({ totalProfit: undefined }));
    mount();
    expect(await screen.findByText('₹0')).toBeInTheDocument();
  });
});

describe('Dashboard — salesperson view', () => {
  it('hides profit and the distribution chart, and does not link to reports', async () => {
    currentUser = salesperson;
    stubApi(report({ totalProfit: undefined }));
    mount();
    await screen.findByText('Total Sales');
    expect(screen.queryByText('Daily Profit')).not.toBeInTheDocument();
    expect(screen.queryByText('Sales Distribution')).not.toBeInTheDocument();
    expect(screen.getByText('Total Sales').closest('a').getAttribute('href')).not.toMatch(/reports/);
    expect(screen.getByText('Top Product').closest('a').getAttribute('href')).not.toMatch(/reports/);
  });

  it('treats the super-admin flag as admin for display purposes', async () => {
    currentUser = { role: 'salesperson', isSuperAdmin: true };
    stubApi();
    mount();
    expect(await screen.findByText('Daily Profit')).toBeInTheDocument();
  });
});
