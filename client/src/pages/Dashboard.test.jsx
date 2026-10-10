import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('../api/axios', () => ({ default: { get: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import Dashboard from './Dashboard';
import { ADMIN, SALESPERSON, SUPER_ADMIN, renderAt } from '../test/helpers';

const REPORT = {
    totalAmount: 12345.5,
    totalProfit: 2500,
    topProduct: 'Toned Milk',
    items: [
        { productName: 'Toned Milk', total_sales: 5000 },
        { productName: 'Curd', total_sales: 3000 },
        { productName: 'Ghee', total_sales: 2000 },
        { productName: 'Butter', total_sales: 1000 },
        { productName: 'Paneer', total_sales: 800 },
        { productName: 'Lassi', total_sales: 300 },
        { productName: 'Buttermilk', total_sales: 200 },
    ],
};

const serve = (report = REPORT, products = [{}, {}, {}]) => {
    api.get.mockImplementation(async (url) => {
        if (url.startsWith('/api/reports/daily/')) return { data: report };
        if (url === '/api/products') return { data: products };
        throw new Error(`unexpected ${url}`);
    });
};
const mount = () => renderAt(<Dashboard />);

beforeEach(() => {
    api.get.mockReset();
    useAuth.mockReturnValue({ user: ADMIN });
    serve();
});

describe('Dashboard', () => {
    it('shows a loader, then fetches today\'s report and the product list', async () => {
        mount();
        expect(screen.getByText(/Loading dashboard/)).toBeInTheDocument();
        await screen.findByText(/Daily Sales Overview/);
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        expect(api.get).toHaveBeenCalledWith(`/api/reports/daily/${today}`, expect.any(Object));
        expect(api.get).toHaveBeenCalledWith('/api/products', expect.any(Object));
    });

    it('admin sees sales, profit, product count and top product', async () => {
        mount();
        await screen.findByText(/Daily Sales Overview/);
        expect(screen.getByText('₹12,345.5')).toBeInTheDocument();
        expect(screen.getByText('Daily Profit')).toBeInTheDocument();
        expect(screen.getByText('₹2,500')).toBeInTheDocument();
        expect(screen.getByText('Total Products')).toBeInTheDocument();
        expect(screen.getByTitle('Toned Milk')).toBeInTheDocument();
    });

    it('super admins are treated as admins even without the admin role flag check', async () => {
        useAuth.mockReturnValue({ user: SUPER_ADMIN });
        mount();
        expect(await screen.findByText('Daily Profit')).toBeInTheDocument();
    });

    it('salespeople do not see profit, the distribution chart, or report links', async () => {
        useAuth.mockReturnValue({ user: SALESPERSON });
        mount();
        await screen.findByText(/Daily Sales Overview/);
        expect(screen.queryByText('Daily Profit')).not.toBeInTheDocument();
        expect(screen.queryByText('Sales Distribution')).not.toBeInTheDocument();
        // Non-admin cards are not wired to the admin-only reports page
        expect(screen.getByText('Total Sales').closest('a').getAttribute('href')).not.toMatch(/reports/);
        expect(screen.getByText('Top Product').closest('a').getAttribute('href')).not.toMatch(/reports/);
        expect(screen.getByText('Total Products').closest('a')).toHaveAttribute('href', '/products');
    });

    it('admin stat cards link to the report for the selected date', async () => {
        mount();
        await screen.findByText(/Daily Sales Overview/);
        const date = document.querySelector('input[type="date"]').value;
        expect(screen.getByText('Total Sales').closest('a')).toHaveAttribute('href', `/reports?date=${date}`);
        expect(screen.getByRole('link', { name: 'View Full Report' })).toHaveAttribute('href', `/reports?date=${date}`);
    });

    it('distribution chart shows the top 5 products plus an "Others" bucket with percentages', async () => {
        mount();
        await screen.findByText('Sales Distribution');
        for (const name of ['Toned Milk', 'Curd', 'Ghee', 'Butter', 'Paneer']) {
            expect(screen.getAllByText(name).length).toBeGreaterThan(0);
        }
        expect(screen.queryByText('Lassi')).not.toBeInTheDocument();
        expect(screen.getByText('Others')).toBeInTheDocument();
        expect(screen.getByText('₹500')).toBeInTheDocument(); // 300 + 200
        expect(screen.getByText('40.7%')).toBeInTheDocument(); // 5000 / (5000+3000+2000+1000+800+500)
        expect(screen.getByText('₹12,300')).toBeInTheDocument(); // donut centre total
    });

    it('shows an empty state when there were no sales', async () => {
        serve({ totalAmount: 0, totalProfit: 0, topProduct: null, items: [] });
        mount();
        expect(await screen.findByText('No sales data recorded for this date.')).toBeInTheDocument();
        expect(screen.getByTitle('N/A')).toBeInTheDocument();
    });

    it('refetches when the date is changed', async () => {
        mount();
        await screen.findByText(/Daily Sales Overview/);
        fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-01-15' } });
        await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/reports/daily/2026-01-15', expect.any(Object)));
    });

    it('cannot pick a future date', async () => {
        mount();
        await screen.findByText(/Daily Sales Overview/);
        const max = document.querySelector('input[type="date"]').getAttribute('max');
        expect(max).toBe(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
    });

    it('shows a user-friendly error when loading fails', async () => {
        api.get.mockRejectedValue(new Error('Request failed'));
        mount();
        expect(await screen.findByText('Failed to load dashboard data. Please refresh.')).toBeInTheDocument();
    });

    it('ignores aborted requests', async () => {
        api.get.mockRejectedValue(Object.assign(new Error('x'), { name: 'CanceledError' }));
        mount();
        await screen.findByText(/Daily Sales Overview/);
        expect(screen.queryByText(/Failed to load/)).not.toBeInTheDocument();
    });

    it('cancels in-flight requests on unmount', async () => {
        let signal;
        api.get.mockImplementation((url, opts) => { signal = opts.signal; return new Promise(() => {}); });
        const { unmount } = mount();
        await waitFor(() => expect(signal).toBeDefined());
        unmount();
        expect(signal.aborted).toBe(true);
    });
});
