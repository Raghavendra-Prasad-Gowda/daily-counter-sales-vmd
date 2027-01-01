/**
 * App routing tests — the route guards decide who can reach which page.
 * Pages are stubbed to a label so the tests are about access, not content.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { Outlet } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeJwt } from './test/helpers';

vi.mock('./api/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('./VersionChecker', () => ({ default: () => null }));
vi.mock('./components/Layout', () => ({ default: () => <div data-testid="layout"><Outlet /></div> }));

const stub = (label) => ({ default: () => <div data-testid="page">{label}</div> });
vi.mock('./pages/Login', () => stub('Login'));
vi.mock('./pages/Dashboard', () => stub('Dashboard'));
vi.mock('./pages/DailyInventory', () => stub('DailyInventory'));
vi.mock('./pages/AggregatedInventory', () => stub('AggregatedInventory'));
vi.mock('./pages/CustomerCreditAggregate', () => stub('CustomerCreditAggregate'));
vi.mock('./pages/SalespersonBreakdown', () => stub('SalespersonBreakdown'));
vi.mock('./pages/Products', () => stub('Products'));
vi.mock('./pages/Categories', () => stub('Categories'));
vi.mock('./pages/Rates', () => stub('Rates'));
vi.mock('./pages/Reports', () => stub('Reports'));
vi.mock('./pages/Users', () => stub('Users'));
vi.mock('./pages/Settings', () => stub('Settings'));
vi.mock('./pages/AuditLogs', () => stub('AuditLogs'));
vi.mock('./pages/Customers', () => stub('Customers'));
vi.mock('./pages/CustomerLedger', () => stub('CustomerLedger'));
vi.mock('./pages/CustomerDailySummary', () => stub('CustomerDailySummary'));
vi.mock('./pages/SalesCredit', () => stub('SalesCredit'));
vi.mock('./pages/SalesCreditReport', () => stub('SalesCreditReport'));
vi.mock('./pages/BulkEntry', () => stub('BulkEntry'));

const { default: App } = await import('./App');

const signIn = (user) => {
  localStorage.setItem('token', fakeJwt(3600));
  localStorage.setItem('user', JSON.stringify(user));
};
const goto = (path) => {
  window.history.pushState({}, '', path);
  return render(<App />);
};
const page = () => screen.getByTestId('page').textContent;

const salesperson = { id: 2, username: 'ravi', role: 'salesperson' };
const admin = { id: 3, username: 'manager', role: 'admin', isSuperAdmin: false };
const superAdmin = { id: 1, username: 'boss', role: 'admin', isSuperAdmin: true };

const ADMIN_ONLY = [
  ['/aggregated', 'AggregatedInventory'],
  ['/breakdown', 'SalespersonBreakdown'],
  ['/products', 'Products'],
  ['/categories', 'Categories'],
  ['/rates', 'Rates'],
  ['/users', 'Users'],
  ['/reports', 'Reports'],
  ['/customers', 'Customers'],
  ['/customers/7', 'CustomerLedger'],
  ['/customers/bulk', 'BulkEntry'], // must not be swallowed by /customers/:id
  ['/customers/daily-summary', 'CustomerDailySummary'], // must not be swallowed by /customers/:id
  ['/customers/daily-summary/salespersons', 'CustomerCreditAggregate'],
];

beforeEach(() => { vi.clearAllMocks(); });

describe('App routing — unknown addresses', () => {
  it('goes home when signed in', () => {
    signIn(salesperson);
    goto('/no-such-page');
    expect(page()).toBe('Dashboard');
  });

  it('goes to login when signed out', () => {
    localStorage.clear();
    goto('/no-such-page');
    expect(page()).toBe('Login');
  });
});

describe('App routing — logged out', () => {
  it('the login page is public and has no app shell', () => {
    goto('/login');
    expect(page()).toBe('Login');
    expect(screen.queryByTestId('layout')).not.toBeInTheDocument();
  });

  it.each(['/', '/inventory', '/settings', '/users', '/customers', '/customers/daily-summary', '/sales-credit', '/sales-credit/report', '/audit-logs'])('%s redirects to login', (path) => {
    goto(path);
    expect(page()).toBe('Login');
  });

  it('an expired session is treated as logged out', () => {
    localStorage.setItem('token', fakeJwt(-60));
    localStorage.setItem('user', JSON.stringify(admin));
    goto('/users');
    expect(page()).toBe('Login');
  });
});

describe('App routing — salesperson', () => {
  beforeEach(() => signIn(salesperson));

  it.each([['/', 'Dashboard'], ['/inventory', 'DailyInventory'], ['/settings', 'Settings'], ['/sales-credit', 'SalesCredit'], ['/sales-credit/report', 'SalesCreditReport'], ['/sales-credit/bulk', 'BulkEntry']])('can open %s', (path, label) => {
    goto(path);
    expect(page()).toBe(label);
    expect(screen.getByTestId('layout')).toBeInTheDocument();
  });

  it.each([...ADMIN_ONLY, ['/audit-logs', 'AuditLogs']])('is bounced from %s to the dashboard', (path) => {
    goto(path);
    expect(page()).toBe('Dashboard');
  });
});

describe('App routing — admin', () => {
  beforeEach(() => signIn(admin));

  it.each(['/sales-credit', '/sales-credit/report', '/sales-credit/bulk'])('is bounced from the salesperson page %s (admins use /customers)', (path) => {
    goto(path);
    expect(page()).toBe('Dashboard');
  });

  it.each([['/', 'Dashboard'], ['/inventory', 'DailyInventory'], ['/settings', 'Settings'], ...ADMIN_ONLY])('can open %s', (path, label) => {
    goto(path);
    expect(page()).toBe(label);
  });

  it('cannot open the audit log (super admin only)', () => {
    goto('/audit-logs');
    expect(page()).toBe('Dashboard');
  });
});

describe('App routing — super admin', () => {
  beforeEach(() => signIn(superAdmin));

  it('can open the audit log', () => {
    goto('/audit-logs');
    expect(page()).toBe('AuditLogs');
  });

  it.each(ADMIN_ONLY)('and every admin page (%s)', (path, label) => {
    goto(path);
    expect(page()).toBe(label);
  });
});

describe('App routing — a super-admin flag without the admin role', () => {
  it('does not unlock the audit log', () => {
    signIn({ id: 9, username: 'odd', role: 'salesperson', isSuperAdmin: true });
    goto('/audit-logs');
    expect(page()).toBe('Dashboard');
  });
});
