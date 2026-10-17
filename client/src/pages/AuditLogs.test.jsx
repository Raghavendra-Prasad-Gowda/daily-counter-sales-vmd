/**
 * AuditLogs page tests — loading, filters, expansion, pagination, labels.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected, fieldByLabel } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

const { default: AuditLogs } = await import('./AuditLogs');

const log = (id, over = {}) => ({
  id, action: 'LOGIN', table_name: 'users', record_id: null, old_values: null, new_values: null,
  ip_address: null, outcome: 'SUCCESS', timestamp: '2026-04-03T10:00:00.000Z',
  user: { id: 1, username: 'boss', role: 'admin' }, ...over,
});

const page = (data, pagination = {}) => ({
  data, pagination: { total: data.length, page: 1, limit: 50, totalPages: 1, ...pagination },
});

const filterOptions = {
  actions: ['LOGIN', 'CUSTOMER_CREATED', 'SOMETHING_NEW'],
  tableNames: ['users', 'customer_ledger_entries', 'mystery_table'],
  users: [{ id: 1, username: 'boss' }, { id: 2, username: 'ravi' }],
};

let logsResponse;
const lastLogsUrl = () => api.get.mock.calls.map((c) => c[0]).filter((u) => u.startsWith('/api/audit-logs?')).at(-1);
const params = () => new URLSearchParams(lastLogsUrl().split('?')[1]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-03T06:00:00Z'));
  logsResponse = page([log(1), log(2, { action: 'FAILED_LOGIN', outcome: 'FAILURE', user: null })]);
  api.get.mockImplementation((url) => resolved(url === '/api/audit-logs/filters' ? filterOptions : logsResponse));
});
afterEach(() => vi.useRealTimers());

const mount = () => render(<AuditLogs />);

describe('AuditLogs — loading and display', () => {
  it('shows a loader, then the records with a count', async () => {
    mount();
    expect(screen.getByText('Loading audit logs…')).toBeInTheDocument();
    expect(await screen.findByText('Failed Login')).toBeInTheDocument();
    expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 2 of 2 records/);
  });

  it('defaults both dates to today (India) and asks for page 1 of 50', async () => {
    mount();
    await screen.findByText('Failed Login');
    expect(params().get('startDate')).toBe('2026-04-03');
    expect(params().get('endDate')).toBe('2026-04-03');
    expect(params().get('page')).toBe('1');
    expect(params().get('limit')).toBe('50');
    expect(params().has('userId')).toBe(false);
  });

  it('labels users, system actions and timestamps in India time', async () => {
    mount();
    await screen.findByText('Failed Login');
    expect(screen.getAllByText('boss').length).toBeGreaterThan(0);
    expect(screen.getByText('System')).toBeInTheDocument(); // log with no user
    expect(screen.getAllByText(/3 Apr 2026, 03:30 pm/i).length).toBeGreaterThan(0); // 10:00 UTC = 15:30 IST
  });

  it('shows an empty state with no records', async () => {
    logsResponse = page([]);
    mount();
    expect(await screen.findByText('No audit records found')).toBeInTheDocument();
  });

  it('shows the server error', async () => {
    api.get.mockImplementation((url) => (url === '/api/audit-logs/filters' ? resolved(filterOptions) : rejected('Require Super Admin Role!', 403)));
    mount();
    expect(await screen.findByText('Require Super Admin Role!')).toBeInTheDocument();
  });

  it('keeps working when the filter options cannot be loaded', async () => {
    api.get.mockImplementation((url) => (url === '/api/audit-logs/filters' ? rejected('x', 500) : resolved(logsResponse)));
    mount();
    expect(await screen.findByText('Failed Login')).toBeInTheDocument();
  });
});

describe('AuditLogs — friendly names', () => {
  it('knows the customer-ledger actions and areas', async () => {
    logsResponse = page([
      log(1, { action: 'CUSTOMER_CREATED', table_name: 'customers' }),
      log(2, { action: 'LEDGER_ENTRY_REVERSED', table_name: 'customer_ledger_entries' }),
      log(3, { action: 'LEDGER_ENTRY_UPDATED', table_name: 'customer_ledger_entries' }),
      log(4, { action: 'LEDGER_ENTRY_DELETED', table_name: 'customer_ledger_entries' }),
    ]);
    mount();
    await screen.findByText('Customer Created', { selector: 'span' });
    expect(screen.getByText('Ledger Entry Reversed', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Payment Edited', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Payment Deleted', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Customers', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getAllByText('Customer Ledger', { selector: 'td' })).toHaveLength(3); // reversed, edited, deleted
  });

  it('falls back to the raw name for unknown actions and areas', async () => {
    logsResponse = page([log(1, { action: 'BRAND_NEW_ACTION', table_name: 'brand_new_table' })]);
    mount();
    expect(await screen.findByText('BRAND_NEW_ACTION')).toBeInTheDocument();
    expect(screen.getByText('brand_new_table')).toBeInTheDocument();
  });

  it('builds the filter dropdowns from the server options using friendly labels', async () => {
    const { container } = mount();
    await screen.findByText('Failed Login');
    const actionSelect = fieldByLabel(container, 'Action');
    expect(within(actionSelect).getAllByRole('option').map((o) => o.textContent)).toEqual(['All Actions', 'Login', 'Customer Created', 'SOMETHING_NEW']);
    const areaSelect = fieldByLabel(container, 'Area');
    expect(within(areaSelect).getAllByRole('option').map((o) => o.textContent)).toEqual(['All Areas', 'Users', 'Customer Ledger', 'mystery_table']);
    expect(within(fieldByLabel(container, 'User')).getAllByRole('option').map((o) => o.textContent)).toEqual(['All Users', 'boss', 'ravi']);
  });
});

describe('AuditLogs — filtering', () => {
  it('sends the chosen user / action / area / dates and resets to page 1', async () => {
    const { container } = mount();
    await screen.findByText('Failed Login');

    fireEvent.change(fieldByLabel(container, 'User'), { target: { value: '2' } });
    await waitFor(() => expect(params().get('userId')).toBe('2'));
    fireEvent.change(fieldByLabel(container, 'Action'), { target: { value: 'LOGIN' } });
    await waitFor(() => expect(params().get('action')).toBe('LOGIN'));
    fireEvent.change(fieldByLabel(container, 'Area'), { target: { value: 'users' } });
    await waitFor(() => expect(params().get('tableName')).toBe('users'));
    fireEvent.change(fieldByLabel(container, 'From Date'), { target: { value: '2026-03-01' } });
    await waitFor(() => expect(params().get('startDate')).toBe('2026-03-01'));
    expect(params().get('page')).toBe('1');
  });

  it('caps the date pickers at today', async () => {
    const { container } = mount();
    await screen.findByText('Failed Login');
    expect(fieldByLabel(container, 'From Date')).toHaveAttribute('max', '2026-04-03');
    expect(fieldByLabel(container, 'To Date')).toHaveAttribute('max', '2026-04-03');
  });

  it('clearing a date drops it from the query', async () => {
    const { container } = mount();
    await screen.findByText('Failed Login');
    fireEvent.change(fieldByLabel(container, 'From Date'), { target: { value: '' } });
    await waitFor(() => expect(params().has('startDate')).toBe(false));
  });

  it('Refresh reloads with the current filters', async () => {
    mount();
    await screen.findByText('Failed Login');
    const before = api.get.mock.calls.length;
    fireEvent.click(screen.getByTitle('Refresh'));
    await waitFor(() => expect(api.get.mock.calls.length).toBe(before + 1));
  });
});

describe('AuditLogs — row details', () => {
  const detailed = () => page([log(7, {
    action: 'USER_UPDATED', table_name: 'users', record_id: 42, ip_address: '10.0.0.5',
    old_values: { role: 'salesperson', shift_id: null }, new_values: { role: 'admin', shift_id: 2 },
  })]);

  it('expands to show before / after values, record id, IP and outcome, and collapses again', async () => {
    logsResponse = detailed();
    mount();
    await screen.findByText('User Updated');
    fireEvent.click(screen.getAllByLabelText('Expand row')[0]);

    expect(screen.getByText('Before')).toBeInTheDocument();
    expect(screen.getByText('After')).toBeInTheDocument();
    expect(screen.getByText('salesperson')).toBeInTheDocument();
    expect(screen.getByText('admin')).toBeInTheDocument();
    expect(screen.getByText('—', { selector: 'span.text-gray-800' })).toBeInTheDocument(); // null shift_id
    expect(screen.getByText('#42')).toBeInTheDocument();
    expect(screen.getByText('10.0.0.5')).toBeInTheDocument();
    expect(screen.getByText('SUCCESS')).toHaveClass('text-green-600');

    fireEvent.click(screen.getByLabelText('Collapse row'));
    expect(screen.queryByText('Before')).not.toBeInTheDocument();
  });

  it('the "View" button also toggles, and failures are shown in red', async () => {
    logsResponse = page([log(8, { outcome: 'FAILURE', ip_address: '1.2.3.4' })]);
    mount();
    await screen.findByText('Login', { selector: 'span' });
    fireEvent.click(screen.getByRole('button', { name: /view/i }));
    expect(screen.getByText('FAILURE')).toHaveClass('text-red-600');
    expect(screen.getByRole('button', { name: /hide/i })).toBeInTheDocument();
  });

  it('rows without any detail cannot be expanded', async () => {
    mount();
    await screen.findByText('Failed Login');
    expect(screen.queryByLabelText('Expand row')).not.toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});

describe('AuditLogs — pagination', () => {
  it('shows the page position only when there is more than one page', async () => {
    mount();
    await screen.findByText('Failed Login');
    expect(screen.queryByText(/Page 1 of/)).not.toBeInTheDocument();
  });

  it('shows Page X of Y when paginated', async () => {
    logsResponse = page([log(1)], { total: 120, page: 2, totalPages: 3 });
    mount();
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();
    expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 1 of 120 records/);
  });

  it('Prev / Next request the neighbouring page and are disabled at the ends', async () => {
    logsResponse = page([log(1)], { total: 120, page: 1, totalPages: 3 });
    mount();
    await screen.findByText('Page 1 of 3');
    expect(screen.getByRole('button', { name: /prev/i })).toBeDisabled();

    logsResponse = page([log(2)], { total: 120, page: 2, totalPages: 3 });
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => expect(params().get('page')).toBe('2'));
    await screen.findByText('Page 2 of 3');

    logsResponse = page([log(3)], { total: 120, page: 3, totalPages: 3 });
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await screen.findByText('Page 3 of 3');
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();

    logsResponse = page([log(2)], { total: 120, page: 2, totalPages: 3 });
    fireEvent.click(screen.getByRole('button', { name: /prev/i }));
    await waitFor(() => expect(params().get('page')).toBe('2'));
  });
});
