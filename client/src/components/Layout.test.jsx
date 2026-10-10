import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
import { useAuth } from '../context/AuthContext';
import Layout from './Layout';
import { ADMIN, SUPER_ADMIN, SALESPERSON, LocationProbe } from '../test/helpers';

const logout = vi.fn();
const mountAt = (route = '/') =>
    render(
        <MemoryRouter initialEntries={[route]}>
            <LocationProbe />
            <Routes>
                <Route element={<Layout />}>
                    <Route path="/" element={<div>dashboard-content</div>} />
                    <Route path="/products" element={<div>products-content</div>} />
                    <Route path="/settings" element={<div>settings-content</div>} />
                </Route>
                <Route path="/login" element={<div>login-page</div>} />
            </Routes>
        </MemoryRouter>
    );

const navLabels = () =>
    // desktop sidebar is the first <nav>
    within(document.querySelectorAll('nav')[0]).queryAllByRole('link').map((a) => a.textContent.trim());

beforeEach(() => {
    logout.mockReset();
    useAuth.mockReturnValue({ user: ADMIN, logout });
});

describe('Layout navigation by role', () => {
    it('admins see every admin page but not Audit Logs', () => {
        mountAt();
        expect(navLabels()).toEqual([
            'Dashboard', 'Daily Sales Counter', 'Aggregated Sales', 'Sales Breakdown', 'Products',
            'Categories', 'Rate Sheet', 'Reports', 'Customer Credit', 'Users', 'Settings',
        ]);
    });

    it('super admins additionally see Audit Logs', () => {
        useAuth.mockReturnValue({ user: SUPER_ADMIN, logout });
        mountAt();
        expect(navLabels()).toContain('Audit Logs');
    });

    it('salespeople only see Dashboard, Daily Sales Counter and Settings', () => {
        useAuth.mockReturnValue({ user: SALESPERSON, logout });
        mountAt();
        expect(navLabels()).toEqual(['Dashboard', 'Daily Sales Counter', 'Settings']);
    });

    it('renders no nav items for an unknown role', () => {
        useAuth.mockReturnValue({ user: { username: 'x', role: 'ghost' }, logout });
        mountAt();
        expect(navLabels()).toEqual([]);
    });

    it('marks the current page with aria-current', () => {
        mountAt('/products');
        const sidebar = within(document.querySelectorAll('nav')[0]);
        expect(sidebar.getByRole('link', { name: 'Products' })).toHaveAttribute('aria-current', 'page');
        expect(sidebar.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
    });

    it('renders the routed page inside the shell', () => {
        mountAt('/products');
        expect(screen.getByText('products-content')).toBeInTheDocument();
    });

    it('shows the current page title in the top bar', () => {
        mountAt('/products');
        expect(screen.getByRole('heading', { level: 2, name: 'Products' })).toBeInTheDocument();
    });

    it('navigates when a nav link is clicked', async () => {
        mountAt();
        await userEvent.click(within(document.querySelectorAll('nav')[0]).getByRole('link', { name: 'Products' }));
        expect(screen.getByTestId('location')).toHaveTextContent('/products');
        expect(screen.getByText('products-content')).toBeInTheDocument();
    });
});

describe('Layout user menu and logout', () => {
    it('shows the user initial, name and role in the top bar', () => {
        mountAt();
        expect(screen.getByText('B')).toBeInTheDocument();
        expect(screen.getByText('boss')).toBeInTheDocument();
        expect(screen.getByText('admin')).toBeInTheDocument();
    });

    it('opens the dropdown with a Settings link, and closes on backdrop click', async () => {
        mountAt();
        await userEvent.click(screen.getByText('boss'));
        expect(screen.getByText('Logout', { selector: 'span' })).toBeInTheDocument();
        const backdrop = document.querySelector('.fixed.inset-0.z-40:not(.lg\\:hidden)');
        await userEvent.click(backdrop);
        expect(screen.queryByText('Logout', { selector: 'span' })).not.toBeInTheDocument();
    });

    it('logout asks for confirmation first, then logs out and goes to /login', async () => {
        mountAt();
        await userEvent.click(screen.getByText('boss'));
        await userEvent.click(screen.getByText('Logout', { selector: 'span' }));

        expect(screen.getByText('Confirm Logout')).toBeInTheDocument();
        expect(logout).not.toHaveBeenCalled();

        await userEvent.click(screen.getAllByRole('button', { name: 'Logout' }).at(-1));
        expect(logout).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId('location')).toHaveTextContent('/login');
        expect(screen.queryByText('Confirm Logout')).not.toBeInTheDocument();
    });

    it('cancelling the confirmation keeps the user signed in', async () => {
        mountAt();
        await userEvent.click(screen.getByText('boss'));
        await userEvent.click(screen.getByText('Logout', { selector: 'span' }));
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(logout).not.toHaveBeenCalled();
        expect(screen.getByTestId('location')).toHaveTextContent('/');
        expect(screen.queryByText('Confirm Logout')).not.toBeInTheDocument();
    });
});

describe('Layout mobile drawer', () => {
    it('toggles the drawer from the hamburger and closes after choosing a link', async () => {
        mountAt();
        const drawer = document.querySelectorAll('nav')[1].closest('div.fixed');
        expect(drawer.className).toMatch(/-translate-x-full/);

        await userEvent.click(document.querySelector('.lg\\:hidden.fixed.top-0 button'));
        expect(drawer.className).toMatch(/translate-x-0/);

        await userEvent.click(within(document.querySelectorAll('nav')[1]).getByRole('link', { name: 'Products' }));
        expect(drawer.className).toMatch(/-translate-x-full/);
        expect(screen.getByTestId('location')).toHaveTextContent('/products');
    });

    it('the overlay closes the drawer', async () => {
        mountAt();
        const drawer = document.querySelectorAll('nav')[1].closest('div.fixed');
        await userEvent.click(document.querySelector('.lg\\:hidden.fixed.top-0 button'));
        expect(drawer.className).toMatch(/translate-x-0/);
        await userEvent.click(document.querySelector('.lg\\:hidden.fixed.inset-0'));
        expect(drawer.className).toMatch(/-translate-x-full/);
    });

    it('has its own Logout button that opens the same confirmation', async () => {
        mountAt();
        const drawer = document.querySelectorAll('nav')[1].closest('div.fixed');
        await userEvent.click(within(drawer).getByRole('button', { name: /Logout/ }));
        expect(screen.getByText('Confirm Logout')).toBeInTheDocument();
    });
});
