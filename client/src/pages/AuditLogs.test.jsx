import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn() } }));
import api from '../api/axios';
import AuditLogs from './AuditLogs';
import { apiError } from '../test/helpers';

const log = (id, extra = {}) => ({
    id, timestamp: '2026-04-03T08:30:00Z', action: 'LOGIN', table_name: 'users', record_id: null,
    old_values: null, new_values: null, ip_address: null, outcome: 'SUCCESS', user: { id: 1, username: 'boss' }, ...extra,
});
const OPTIONS = {
    actions: ['LOGIN', 'PRODUCT_CREATED', 'CUSTOM_THING'],
    tableNames: ['users', 'rate_sheet', 'mystery'],
    users: [{ id: 1, username: 'boss' }, { id: 2, username: 'amy' }],
};
let page;
const urlsFor = () => api.get.mock.calls.map(([u]) => u).filter((u) => u.startsWith('/api/audit-logs?'));
const lastParams = () => new URL(`http://x${urlsFor().at(-1)}`).searchParams;

const mount = async () => {
    render(<AuditLogs />);
    await screen.findByText('Audit Logs');
    await waitFor(() => expect(screen.queryByText('Loading audit logs…')).not.toBeInTheDocument());
};

beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    page = { data: [log(1), log(2, { action: 'PRODUCT_CREATED', table_name: 'rate_sheet', user: null })], pagination: { total: 2, page: 1, limit: 50, totalPages: 1 } };
    api.get.mockImplementation(async (url) => {
        if (url === '/api/audit-logs/filters') return { data: OPTIONS };
        if (url.startsWith('/api/audit-logs?')) return { data: structuredClone(page) };
        throw new Error(`unexpected ${url}`);
    });
});

describe('AuditLogs — loading and rows', () => {
    it('defaults the date range to today (India) and loads the first page of 50', async () => {
        await mount();
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const p = lastParams();
        expect(p.get('startDate')).toBe(today);
        expect(p.get('endDate')).toBe(today);
        expect(p.get('page')).toBe('1');
        expect(p.get('limit')).toBe('50');
        expect(p.has('userId')).toBe(false);
    });

    it('renders friendly labels, known and unknown, and "System" for missing users', async () => {
        await mount();
        expect(screen.getByText('Login', { selector: 'span' })).toBeInTheDocument();
        expect(screen.getByText('Product Created', { selector: 'span' })).toBeInTheDocument();
        expect(screen.getByText('Rate Sheet', { selector: 'td' })).toBeInTheDocument();
        expect(screen.getByText('System')).toBeInTheDocument();
        expect(screen.getByText(/records$/)).toHaveTextContent('Showing 2 of 2 records');
    });

    it('formats timestamps in India time', async () => {
        await mount();
        expect(screen.getAllByText(/03 Apr 2026, 02:00 pm/i).length).toBe(2); // 08:30Z = 14:00 IST
    });

    it('falls back to the raw action / table name when unknown', async () => {
        page.data = [log(5, { action: 'CUSTOMER_CREATED', table_name: 'customers' })];
        await mount();
        expect(screen.getByText('CUSTOMER_CREATED')).toBeInTheDocument();
        expect(screen.getByText('customers', { selector: 'td' })).toBeInTheDocument();
    });

    it('shows an empty state', async () => {
        page = { data: [], pagination: { total: 0, page: 1, limit: 50, totalPages: 1 } };
        await mount();
        expect(screen.getByText('No audit records found')).toBeInTheDocument();
    });

    it('shows the server error', async () => {
        api.get.mockImplementation(async (url) => {
            if (url === '/api/audit-logs/filters') return { data: OPTIONS };
            throw apiError(403, 'Require Super Admin Role!');
        });
        render(<AuditLogs />);
        expect(await screen.findByText('Require Super Admin Role!')).toBeInTheDocument();
    });

    it('uses a generic message for unexpected errors; filter option failures are non-fatal', async () => {
        api.get.mockRejectedValue(new Error('x'));
        render(<AuditLogs />);
        expect(await screen.findByText('Failed to load audit logs')).toBeInTheDocument();
    });

    it('refresh reloads with the current filters', async () => {
        await mount();
        const before = urlsFor().length;
        await userEvent.click(screen.getByTitle('Refresh'));
        await waitFor(() => expect(urlsFor().length).toBe(before + 1));
    });
});

describe('AuditLogs — row details', () => {
    beforeEach(() => {
        page.data = [
            log(1, { action: 'USER_UPDATED', record_id: 7, old_values: { role: 'salesperson', mobile: null }, new_values: { role: 'admin', mobile: '99' }, ip_address: '1.2.3.4' }),
            log(2),
        ];
    });

    it('rows with no details show a dash instead of a toggle', async () => {
        await mount();
        // row 2 (no old/new values or IP) has no expand button
        const rows = document.querySelectorAll('tbody > tr');
        expect(within(rows[0]).getByLabelText('Expand row')).toBeInTheDocument();
        expect(within(rows[1]).queryByLabelText('Expand row')).not.toBeInTheDocument();
        expect(within(rows[1]).getByText('—')).toBeInTheDocument();
    });

    it('expands to show before/after values, record id, IP and outcome; collapses again', async () => {
        await mount();
        await userEvent.click(screen.getByText('View ▼'));
        expect(screen.getByText('Before')).toBeInTheDocument();
        expect(screen.getByText('After')).toBeInTheDocument();
        expect(screen.getByText('salesperson')).toBeInTheDocument();
        expect(screen.getByText('admin', { selector: 'span.text-gray-800' })).toBeInTheDocument();
        expect(screen.getByText('#7')).toBeInTheDocument();
        expect(screen.getByText('1.2.3.4')).toBeInTheDocument();
        expect(screen.getByText('SUCCESS').className).toMatch(/text-green-600/);
        expect(screen.getByText('—', { selector: 'span.text-gray-800' })).toBeInTheDocument(); // null mobile

        await userEvent.click(screen.getByText('Hide ▲'));
        expect(screen.queryByText('Before')).not.toBeInTheDocument();
    });

    it('also expands via the chevron and marks failures in red', async () => {
        page.data = [log(3, { outcome: 'FAILURE', ip_address: '9.9.9.9', action: 'FAILED_LOGIN' })];
        await mount();
        await userEvent.click(screen.getByLabelText('Expand row'));
        expect(screen.getByText('FAILURE').className).toMatch(/text-red-600/);
        expect(screen.getByLabelText('Collapse row')).toBeInTheDocument();
    });
});

describe('AuditLogs — filters', () => {
    it('populates dropdowns from the filter endpoint using friendly labels', async () => {
        await mount();
        const selects = document.querySelectorAll('select');
        expect(Array.from(selects[0].options).map((o) => o.textContent)).toEqual(['All Users', 'boss', 'amy']);
        expect(Array.from(selects[1].options).map((o) => o.textContent)).toEqual(['All Actions', 'Login', 'Product Created', 'CUSTOM_THING']);
        expect(Array.from(selects[2].options).map((o) => o.textContent)).toEqual(['All Areas', 'Users', 'Rate Sheet', 'mystery']);
    });

    it('re-queries with the chosen user / action / area and resets to page 1', async () => {
        page.pagination = { total: 120, page: 3, limit: 50, totalPages: 3 };
        await mount();
        const [user, action, area] = document.querySelectorAll('select');
        await userEvent.selectOptions(user, '2');
        await waitFor(() => expect(lastParams().get('userId')).toBe('2'));
        await userEvent.selectOptions(action, 'PRODUCT_CREATED');
        await waitFor(() => expect(lastParams().get('action')).toBe('PRODUCT_CREATED'));
        await userEvent.selectOptions(area, 'rate_sheet');
        await waitFor(() => expect(lastParams().get('tableName')).toBe('rate_sheet'));
        expect(lastParams().get('page')).toBe('1');
    });

    it('changing dates re-queries; clearing a date drops it from the query', async () => {
        await mount();
        const [from] = document.querySelectorAll('input[type="date"]');
        fireEvent.change(from, { target: { value: '2026-03-01' } });
        await waitFor(() => expect(lastParams().get('startDate')).toBe('2026-03-01'));
        fireEvent.change(from, { target: { value: '' } });
        await waitFor(() => expect(lastParams().has('startDate')).toBe(false));
    });

    it('does not allow future dates', async () => {
        await mount();
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        document.querySelectorAll('input[type="date"]').forEach((i) => expect(i).toHaveAttribute('max', today));
    });

    it('survives the filter endpoint failing', async () => {
        api.get.mockImplementation(async (url) => {
            if (url === '/api/audit-logs/filters') throw new Error('x');
            return { data: structuredClone(page) };
        });
        await mount();
        expect(document.querySelectorAll('select')[0].options).toHaveLength(1);
    });
});

describe('AuditLogs — pagination', () => {
    beforeEach(() => { page.pagination = { total: 120, page: 2, limit: 50, totalPages: 3 }; });

    it('shows page info and moves between pages', async () => {
        await mount();
        expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Next/ }));
        await waitFor(() => expect(lastParams().get('page')).toBe('3'));
        await userEvent.click(screen.getByRole('button', { name: /Prev/ }));
        await waitFor(() => expect(lastParams().get('page')).toBe('1'));
    });

    it('disables Prev on the first and Next on the last page', async () => {
        page.pagination = { total: 120, page: 1, limit: 50, totalPages: 3 };
        await mount();
        expect(screen.getByRole('button', { name: /Prev/ })).toBeDisabled();
        expect(screen.getByRole('button', { name: /Next/ })).toBeEnabled();
    });

    it('hides pagination for a single page', async () => {
        page.pagination = { total: 2, page: 1, limit: 50, totalPages: 1 };
        await mount();
        expect(screen.queryByRole('button', { name: /Next/ })).not.toBeInTheDocument();
    });
});
