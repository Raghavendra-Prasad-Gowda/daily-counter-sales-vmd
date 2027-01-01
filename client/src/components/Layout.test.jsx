/**
 * Layout tests — role-based navigation, user menu, logout confirmation.
 * (Nav links render twice: desktop sidebar + mobile drawer.)
 */
import React from 'react';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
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
          <Route path="*" element={<div>other content</div>} />
        </Route>
        <Route path="/login" element={<div>login page</div>} />
      </Routes>
    </MemoryRouter>
  );

const labels = () => [...new Set(screen.getAllByRole('link').map((a) => a.textContent.trim()).filter(Boolean))];

const admin = { id: 1, username: 'manager', role: 'admin', isSuperAdmin: false };
const salesperson = { id: 2, username: 'ravi', role: 'salesperson' };

beforeEach(() => { vi.clearAllMocks(); currentUser = admin; });

describe('Layout — desktop sidebar', () => {
  it('shows the app version in the sidebar footer', () => {
    const { container } = mount();
    expect(container.querySelector('aside [data-testid="app-version"]')).not.toBeNull();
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

  it('Aggregated Credit is its own admin item, right below Aggregated Sales', () => {
    mount();
    const nav = labels();
    expect(nav.indexOf('Aggregated Credit')).toBe(nav.indexOf('Aggregated Sales') + 1);
    expect(screen.getAllByRole('link', { name: 'Aggregated Credit' })[0])
      .toHaveAttribute('href', '/customers/daily-summary/salespersons');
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

  it('gives a salesperson a My Credit Report tab (and nobody else)', () => {
    currentUser = salesperson;
    mount();
    expect(screen.getAllByRole('link', { name: 'My Credit Report' })[0]).toHaveAttribute('href', '/sales-credit/report');
    expect(screen.getAllByRole('link', { name: 'Customer Credit' })[0]).toHaveAttribute('href', '/sales-credit');
    cleanup();
    currentUser = admin;
    mount();
    expect(screen.queryByRole('link', { name: 'My Credit Report' })).not.toBeInTheDocument();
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

  it('closes the dropdown when clicking outside', () => {
    const { container } = mount();
    openMenu();
    fireEvent.click(container.querySelector('div.fixed.inset-0.z-40:not([class*="bg-black"])'));
    expect(screen.queryByText('Logout', { selector: 'span' })).not.toBeInTheDocument();
  });

  it('the mobile drawer also offers logout', () => {
    const { container } = mount();
    fireEvent.click(container.querySelector('button.touch-manipulation'));
    fireEvent.click(within(container.querySelector('.translate-x-0')).getByRole('button', { name: /logout/i }));
    expect(screen.getByText('Confirm Logout')).toBeInTheDocument();
  });
});

describe('Layout — top bar page name', () => {
  it.each([
    ['/customers/bulk', 'Customer Credit'],
    ['/customers/7', 'Customer Credit'],
    ['/customers/daily-summary/salespersons', 'Aggregated Credit'],
    ['/', 'Dashboard'],
  ])('names %s "%s"', (route, name) => {
    mount(route);
    expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
  });
});
