import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

// Replace every page with a stub so this suite only exercises routing + guards.
// vi.mock factories are hoisted above imports, so the helper must be hoisted too (plain strings need no JSX runtime).
const { stub } = vi.hoisted(() => ({ stub: (name) => ({ default: () => `${name}-page` }) }));
vi.mock('./pages/Login', () => stub('login'));
vi.mock('./pages/Dashboard', () => stub('dashboard'));
vi.mock('./pages/DailyInventory', () => stub('inventory'));
vi.mock('./pages/AggregatedInventory', () => stub('aggregated'));
vi.mock('./pages/SalespersonBreakdown', () => stub('breakdown'));
vi.mock('./pages/Products', () => stub('products'));
vi.mock('./pages/Categories', () => stub('categories'));
vi.mock('./pages/Rates', () => stub('rates'));
vi.mock('./pages/Reports', () => stub('reports'));
vi.mock('./pages/Users', () => stub('users'));
vi.mock('./pages/Settings', () => stub('settings'));
vi.mock('./pages/AuditLogs', () => stub('audit'));
vi.mock('./pages/Customers', () => stub('customers'));
vi.mock('./pages/CustomerLedger', () => stub('ledger'));
vi.mock('./VersionChecker', () => ({ default: () => null }));
vi.mock('./api/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

import App from './App';
import { ADMIN, SUPER_ADMIN, SALESPERSON } from './test/helpers';

const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '');
const signIn = (user) => {
    localStorage.setItem('token', `${b64({ alg: 'x' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.s`);
    localStorage.setItem('user', JSON.stringify(user));
};
const visit = (path) => {
    window.history.pushState({}, '', path);
    return render(<App />);
};
const pageStub = (name) => screen.queryByText(`${name}-page`);

beforeEach(() => {
    window.history.pushState({}, '', '/');
});

describe('route guards — anonymous visitors', () => {
    it.each(['/', '/inventory', '/products', '/settings', '/audit-logs', '/customers/3'])(
        'redirect %s to the login page',
        async (path) => {
            visit(path);
            expect(await screen.findByText('login-page')).toBeInTheDocument();
            expect(window.location.pathname).toBe('/login');
        },
    );

    it('can open /login directly', async () => {
        visit('/login');
        expect(await screen.findByText('login-page')).toBeInTheDocument();
    });
});

describe('route guards — salesperson', () => {
    beforeEach(() => signIn(SALESPERSON));

    it.each([
        ['/', 'dashboard'],
        ['/inventory', 'inventory'],
        ['/settings', 'settings'],
    ])('can open %s', async (path, name) => {
        visit(path);
        expect(await screen.findByText(`${name}-page`)).toBeInTheDocument();
    });

    it.each(['/aggregated', '/breakdown', '/products', '/categories', '/rates', '/users', '/reports', '/customers', '/customers/9', '/audit-logs'])(
        'is bounced from %s to the dashboard',
        async (path) => {
            visit(path);
            expect(await screen.findByText('dashboard-page')).toBeInTheDocument();
            expect(window.location.pathname).toBe('/');
        },
    );

    it('is wrapped in the app shell (sidebar visible)', async () => {
        visit('/');
        await screen.findByText('dashboard-page');
        expect(screen.getAllByText('Vikas Milk Dairy').length).toBeGreaterThan(0);
    });
});

describe('route guards — admin', () => {
    beforeEach(() => signIn(ADMIN));

    it.each([
        ['/aggregated', 'aggregated'], ['/breakdown', 'breakdown'], ['/products', 'products'],
        ['/categories', 'categories'], ['/rates', 'rates'], ['/users', 'users'], ['/reports', 'reports'],
        ['/customers', 'customers'], ['/customers/5', 'ledger'], ['/settings', 'settings'], ['/inventory', 'inventory'],
    ])('can open %s', async (path, name) => {
        visit(path);
        expect(await screen.findByText(`${name}-page`)).toBeInTheDocument();
    });

    it('cannot open audit logs unless super admin', async () => {
        visit('/audit-logs');
        expect(await screen.findByText('dashboard-page')).toBeInTheDocument();
        expect(pageStub('audit')).not.toBeInTheDocument();
    });

    it('never renders a protected page for an unknown path', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        visit('/definitely-not-a-route');
        expect(pageStub('products')).not.toBeInTheDocument();
        expect(pageStub('login')).not.toBeInTheDocument();
    });

    // Known gap (see audit): there is no catch-all route, so unknown URLs render a blank screen.
    it.todo('shows a not-found page (or redirects home) for unknown paths');
});

describe('route guards — super admin', () => {
    it('can open audit logs', async () => {
        signIn(SUPER_ADMIN);
        visit('/audit-logs');
        expect(await screen.findByText('audit-page')).toBeInTheDocument();
    });
});

describe('route guards — expired / corrupt sessions', () => {
    it('an expired token sends the visitor to login', async () => {
        localStorage.setItem('token', `${b64({})}.${b64({ exp: 1 })}.s`);
        localStorage.setItem('user', JSON.stringify(ADMIN));
        visit('/products');
        expect(await screen.findByText('login-page')).toBeInTheDocument();
        expect(localStorage.getItem('token')).toBeNull();
    });
});
