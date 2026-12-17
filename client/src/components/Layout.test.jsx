/**
 * Layout tests — role-based navigation, user menu, logout confirmation.
 * (Nav links render twice: desktop sidebar + mobile drawer.)
 */
import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Layout from './Layout';

const logout = vi.fn();
let currentUser;
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: currentUser, logout }) }));

const mount = (route = '/') =>
  render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<div>home content</div>} />
          <Route path="customers" element={<div>customers content</div>} />
        </Route>
        <Route path="/login" element={<div>login page</div>} />
      </Routes>
    </MemoryRouter>
  );

const labels = () => [...new Set(screen.getAllByRole('link').map((a) => a.textContent.trim()).filter(Boolean))];

const admin = { id: 1, username: 'manager', role: 'admin', isSuperAdmin: false };
const superAdmin = { ...admin, username: 'boss', isSuperAdmin: true };
const salesperson = { id: 2, username: 'ravi', role: 'salesperson' };

beforeEach(() => { vi.clearAllMocks(); currentUser = admin; });

describe('Layout — desktop sidebar', () => {
  it('shows the app version in the sidebar footer', () => {
    mount();
    expect(screen.getAllByTestId('app-version').length).toBeGreaterThan(0);
  });

  it('stretches the full page height with a sticky inner panel, so the blue never stops short on a long page', () => {
    const { container } = mount();
    const aside = container.querySelector('aside');
    expect(aside).toHaveClass('shrink-0');
    expect(aside).not.toHaveClass('fixed'); // a fixed, viewport-high sidebar left white space below it
    expect(aside.firstElementChild).toHaveClass('sticky', 'top-0', 'h-screen');
  });
});

describe('Layout — navigation by role', () => {
  it('admin sees every admin page including Customer Credit, but not Audit Logs', () => {
    mount();
    const nav = labels();
    ['Dashboard', 'Daily Sales Counter', 'Aggregated Sales', 'Aggregated Credit', 'Sales Breakdown', 'Products', 'Categories', 'Rate Sheet', 'Reports', 'Customer Credit', 'Users', 'Settings']
      .forEach((l) => expect(nav).toContain(l));
    expect(nav).not.toContain('Audit Logs');
  });

  it('Aggregated Credit is its own admin item, right below Aggregated Sales', () => {
    mount();
    const nav = labels();
    expect(nav.indexOf('Aggregated Credit')).toBe(nav.indexOf('Aggregated Sales') + 1);
    expect(screen.getAllByRole('link', { name: 'Aggregated Credit' })[0])
      .toHaveAttribute('href', '/customers/daily-summary/salespersons');
  });

  it('super admin additionally sees Audit Logs', () => {
    currentUser = superAdmin;
    mount();
    expect(labels()).toContain('Audit Logs');
  });

  it('salesperson sees Dashboard, Daily Sales Counter, Customer Credit and Settings — no admin pages', () => {
    currentUser = salesperson;
    mount();
    expect(labels().sort()).toEqual(['Customer Credit', 'Daily Sales Counter', 'Dashboard', 'Settings'].sort());
    expect(screen.getAllByRole('link', { name: 'Customer Credit' })[0]).toHaveAttribute('href', '/sales-credit');
  });

  it('a super-admin flag on a salesperson does not reveal Audit Logs', () => {
    currentUser = { ...salesperson, isSuperAdmin: true };
    mount();
    expect(labels()).not.toContain('Audit Logs');
  });

  it('links point at the right paths', () => {
    mount();
    expect(screen.getAllByRole('link', { name: 'Customer Credit' })[0]).toHaveAttribute('href', '/customers');
    expect(screen.getAllByRole('link', { name: 'Rate Sheet' })[0]).toHaveAttribute('href', '/rates');
  });

  it('marks the current page with aria-current and renders the routed content', () => {
    mount('/customers');
    expect(screen.getByText('customers content')).toBeInTheDocument();
    const active = screen.getAllByRole('link', { name: 'Customer Credit' })[0];
    expect(active).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { name: 'Users' })[0]).not.toHaveAttribute('aria-current');
  });

  it('shows the active page title in the top bar', () => {
    mount('/customers');
    expect(screen.getByRole('heading', { level: 2, name: 'Customer Credit' })).toBeInTheDocument();
  });
});

describe('Layout — mobile drawer', () => {
  it('opens and closes from the hamburger / X buttons', () => {
    const { container } = mount();
    const drawer = container.querySelector('.-translate-x-full');
    expect(drawer).toBeInTheDocument();
    fireEvent.click(container.querySelector('button.touch-manipulation'));
    expect(container.querySelector('.translate-x-0')).toBeInTheDocument();
    fireEvent.click(container.querySelector('.bg-black\\/50'));
    expect(container.querySelector('.-translate-x-full')).toBeInTheDocument();
  });

  it('closes after choosing a link', () => {
    const { container } = mount();
    fireEvent.click(container.querySelector('button.touch-manipulation'));
    const drawerLink = within(container.querySelector('.translate-x-0')).getByRole('link', { name: 'Customer Credit' });
    fireEvent.click(drawerLink);
    expect(screen.getByText('customers content')).toBeInTheDocument();
    expect(container.querySelector('.-translate-x-full')).toBeInTheDocument();
  });
});

describe('Layout — user menu and logout', () => {
  const openMenu = () => fireEvent.click(screen.getByRole('button', { name: /manager/i }));

  it('shows the signed-in user and a Settings link in the dropdown', () => {
    mount();
    openMenu();
    expect(screen.getAllByText('manager').length).toBeGreaterThan(1);
    const settings = screen.getAllByRole('link', { name: 'Settings' }).find((a) => a.className.includes('px-4 py-2.5'));
    expect(settings).toHaveAttribute('href', '/settings');
  });

  it('closes the dropdown when clicking outside', () => {
    const { container } = mount();
    openMenu();
    fireEvent.click(container.querySelector('div.fixed.inset-0.z-40:not([class*="bg-black"])'));
    expect(screen.queryByText('Logout', { selector: 'span' })).not.toBeInTheDocument();
  });

  it('asks for confirmation before logging out; cancelling keeps the session', () => {
    mount();
    openMenu();
    fireEvent.click(screen.getByText('Logout', { selector: 'span' }));
    expect(screen.getByText('Confirm Logout')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Confirm Logout')).not.toBeInTheDocument();
    expect(logout).not.toHaveBeenCalled();
  });

  it('confirming logs out and returns to the login page', async () => {
    mount();
    openMenu();
    fireEvent.click(screen.getByText('Logout', { selector: 'span' }));
    const modal = screen.getByText('Confirm Logout').closest('.fixed');
    fireEvent.click(within(modal).getByRole('button', { name: 'Logout' }));
    expect(logout).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByText('login page')).toBeInTheDocument());
  });

  it('the mobile drawer also offers logout', () => {
    const { container } = mount();
    fireEvent.click(container.querySelector('button.touch-manipulation'));
    fireEvent.click(within(container.querySelector('.translate-x-0')).getByRole('button', { name: /logout/i }));
    expect(screen.getByText('Confirm Logout')).toBeInTheDocument();
  });
});
