/**
 * Customers page tests — list, search, inactive toggle, create, delete, restore.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockApi, resolved, rejected, fieldByLabel } from '../test/helpers';

const api = mockApi();
vi.mock('../api/axios', () => ({ default: api }));

// jsdom has no layout, so a real drag cannot run: keep the latest DndContext props and fire onDragEnd by hand.
const dnd = { props: null };
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, DndContext: (props) => { dnd.props = props; return <actual.DndContext {...props} />; } };
});
const dragEnd = (activeId, overId) => act(async () => { await dnd.props.onDragEnd({ active: { id: activeId }, over: overId === null ? null : { id: overId } }); });

const { default: Customers } = await import('./Customers');

const ravi = { id: 1, name: 'Ravi Kumar', mobile: '9876543210', is_active: true, balance: 1500, created_by_name: 'admin' };
const sita = { id: 2, name: 'Sita Devi', mobile: null, is_active: true, balance: 0, created_by_name: 'priya' };
const old = { id: 3, name: 'Old Customer', mobile: '1111111111', is_active: false, balance: 0 };

const pageOf = (n, total, limit = 25) => ({ total, page: n, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
const listResponse = (customers, total = 1500, pagination = pageOf(1, customers.length)) =>
  resolved({ customers, total_outstanding: total, pagination });
const mount = () => render(<MemoryRouter><Customers /></MemoryRouter>);

// Opening a customer also loads their ledger and the product list, so the mock routes by URL.
const ledgerResponse = (c) => resolved({
  customer: { id: c.id, name: c.name, mobile: c.mobile, is_active: c.is_active },
  balance: c.balance,
  entries: [],
  pagination: pageOf(1, 0),
  entries_total: 0,
  filter_options: { users: [], products: [] },
});
const serve = (listFn = () => listResponse([ravi, sita]), all = [ravi, sita, old]) =>
  api.get.mockImplementation((url, cfg) => {
    const ledger = /^\/api\/customers\/(\d+)\/ledger$/.exec(url);
    if (ledger) return ledgerResponse(all.find((c) => c.id === Number(ledger[1])));
    if (url === '/api/products') return resolved([]);
    return listFn(cfg);
  });
const openRow = (name) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
const ledgerCalls = () => api.get.mock.calls.filter(([u]) => /\/ledger$/.test(u));

beforeEach(() => {
  vi.clearAllMocks();
  serve();
});

describe('Customers — list', () => {
  it('shows the app loading spinner (not plain text) while fetching', async () => {
    let finish;
    api.get.mockImplementation(() => new Promise((r) => { finish = () => r({ data: { customers: [ravi], total_outstanding: 0, pagination: pageOf(1, 1) } }); }));
    mount();
    expect(screen.getByRole('status')).toHaveTextContent('Loading customers…');
    finish();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('lists each customer with mobile and balance, plus the total outstanding — no ledger is opened yet', async () => {
    mount();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('Sita Devi')).toBeInTheDocument();
    expect(screen.getByText('9876543210')).toBeInTheDocument();
    expect(screen.getAllByText('₹1,500.00')).toHaveLength(2); // total + Ravi's row
    expect(screen.getByText('₹0.00')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/customers', { params: { include_inactive: false, page: 1, limit: 100 } });
    expect(ledgerCalls()).toHaveLength(0);
    expect(screen.getByText('Select a customer')).toBeInTheDocument();
  });

  it('shows "—" for a missing mobile number', async () => {
    mount();
    await screen.findByText('Sita Devi');
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows how many customers there are and how many still owe money', async () => {
    serve(() => resolved({ customers: [ravi, sita], total_outstanding: 1500, pending_count: 1, pagination: pageOf(1, 2) }));
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByText('2 customers · 1 pending · 0 advance')).toBeInTheDocument();
  });

  it('shows an empty state when there are no customers', async () => {
    api.get.mockImplementation(() => listResponse([], 0));
    mount();
    expect(await screen.findByText('No customers found')).toBeInTheDocument();
  });

  it('shows an error when loading fails', async () => {
    api.get.mockImplementation(() => rejected('Require Admin Role!', 403));
    mount();
    expect(await screen.findByText('Require Admin Role!')).toBeInTheDocument();
  });

  it('colours owed balances red and settled ones green', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(within(screen.getByRole('button', { name: /^Ravi Kumar/ })).getByText('₹1,500.00').className).toMatch(/text-red-600/);
    expect(within(screen.getByRole('button', { name: /^Sita Devi/ })).getByText('₹0.00').className).toMatch(/text-green-600/);
  });
});

describe('Customers — split view', () => {
  it('clicking a customer opens their ledger on the right, with Record Payment and Add Credit', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    openRow('Ravi Kumar');
    expect(await screen.findByRole('button', { name: /record payment/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /add credit/i })).toBeInTheDocument();
    expect(ledgerCalls().map(([u]) => u)).toEqual(['/api/customers/1/ledger']);
    expect(screen.queryByText('Select a customer')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Ravi Kumar/ })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: /^Sita Devi/ })).not.toHaveAttribute('aria-current');
  });

  it('switching customer loads the other ledger and moves the highlight', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    openRow('Ravi Kumar');
    await screen.findByRole('button', { name: /record payment/i });
    openRow('Sita Devi');
    await waitFor(() => expect(ledgerCalls().map(([u]) => u)).toEqual(['/api/customers/1/ledger', '/api/customers/2/ledger']));
    expect(screen.getByRole('button', { name: /^Sita Devi/ })).toHaveAttribute('aria-current', 'true');
    expect(await screen.findByRole('button', { name: /record payment/i })).toBeEnabled(); // Sita owes nothing, but can still pay in advance
  });

  it('shows who created the open customer as a purple chip, and nothing when unknown', async () => {
    serve(() => listResponse([ravi, { ...sita, created_by_name: null }]));
    mount();
    await screen.findByText('Ravi Kumar');
    openRow('Ravi Kumar');
    expect(await screen.findByText('Created by admin')).toHaveClass('bg-purple-100', 'rounded-full');
    openRow('Sita Devi');
    await waitFor(() => expect(screen.queryByText('Created by admin')).not.toBeInTheDocument());
    expect(document.querySelector('.bg-purple-100')).toBeNull();
  });

  it('keeps the open customer when a search hides them from the list', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    openRow('Ravi Kumar');
    await screen.findByRole('button', { name: /record payment/i });
    serve(() => listResponse([sita]));
    fireEvent.change(screen.getByPlaceholderText(/search by name or mobile/i), { target: { value: 'sita' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Ravi Kumar/ })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /record payment/i })).toBeEnabled();
    expect(ledgerCalls()).toHaveLength(1); // no reload of the ledger
  });

  it('refreshes the list balances after a payment is recorded in the ledger', async () => {
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    openRow('Ravi Kumar');
    fireEvent.click(await screen.findByRole('button', { name: /record payment/i }));
    const form = screen.getByRole('heading', { name: 'Record Payment' }).parentElement.querySelector('form');
    fireEvent.change(fieldByLabel(form, 'Amount'), { target: { value: '500' } });
    const listCalls = () => api.get.mock.calls.filter(([u]) => u === '/api/customers').length;
    const before = listCalls();
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers/1/entries', expect.objectContaining({ type: 'PAYMENT', amount: 500 })));
    await waitFor(() => expect(listCalls()).toBe(before + 1));
  });

  it('shows the list and the ledger side by side at every screen size — nothing is hidden or swapped', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    const list = screen.getByRole('complementary', { name: 'Customers' });
    const detail = screen.getByRole('region', { name: 'Customer ledger' });
    const hiddenAtAnySize = (el) => [...el.classList].some((c) => /(^|:)hidden$/.test(c));
    expect(list.parentElement).toHaveClass('flex-row'); // never stacked
    expect(hiddenAtAnySize(list)).toBe(false);
    expect(hiddenAtAnySize(detail)).toBe(false);

    openRow('Ravi Kumar');
    await screen.findByRole('button', { name: /record payment/i });
    expect(hiddenAtAnySize(list)).toBe(false); // opening a customer does not replace the list
    expect(hiddenAtAnySize(detail)).toBe(false);
    expect(screen.getByPlaceholderText(/search by name or mobile/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Customers$/ })).not.toBeInTheDocument(); // no "back to list" button any more
  });

  it('the list can be collapsed to a thin rail and expanded again', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    const list = screen.getByRole('complementary', { name: 'Customers' });
    const card = () => list.querySelector('ul').closest('.rounded-xl');
    expect(screen.queryByRole('button', { name: 'Expand customer list' })).not.toBeInTheDocument();
    expect(list).toHaveClass('sm:w-72');
    expect(card()).not.toHaveClass('hidden');

    fireEvent.click(screen.getByRole('button', { name: 'Collapse customer list' }));
    expect(list).toHaveClass('sm:w-14');
    expect(card()).toHaveClass('hidden');
    openRow('Ravi Kumar'); // the ledger still works while the list is a rail
    expect(await screen.findByRole('button', { name: /record payment/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expand customer list' }));
    expect(list).toHaveClass('sm:w-72');
    expect(card()).not.toHaveClass('hidden');
    expect(screen.queryByRole('button', { name: 'Expand customer list' })).not.toBeInTheDocument();
  });
});

describe('Customers — list folds away on tablet widths', () => {
  const setNarrow = (matches) => { window.matchMedia = vi.fn().mockReturnValue({ matches }); };
  afterEach(() => { delete window.matchMedia; });

  it('below xl, opening a customer folds the list into its rail so the ledger gets the width', async () => {
    setNarrow(true);
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.queryByRole('button', { name: 'Expand customer list' })).not.toBeInTheDocument();
    openRow('Ravi Kumar');
    expect(await screen.findByRole('button', { name: 'Expand customer list' })).toBeInTheDocument();
    expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 1279px)');
    expect(screen.getByRole('complementary', { name: 'Customers' })).toHaveClass('sm:w-14');
    expect(await screen.findByRole('button', { name: /record payment/i })).toBeInTheDocument();
  });

  it('on a wide screen the list stays open when a customer is opened', async () => {
    setNarrow(false);
    mount();
    await screen.findByText('Ravi Kumar');
    openRow('Ravi Kumar');
    expect(await screen.findByRole('button', { name: /record payment/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Expand customer list' })).not.toBeInTheDocument();
  });
});

describe('Customers — Pending / Cleared filter', () => {
  const lastParams = () => api.get.mock.calls.filter(([u]) => u === '/api/customers').at(-1)[1].params;

  it('starts on All and asks the server for pending or cleared customers', async () => {
    serve(() => listResponse([ravi], 1500));
    mount();
    await screen.findByText('Ravi Kumar');
    const group = screen.getByRole('group', { name: 'Filter by balance' });
    expect(within(group).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(lastParams()).not.toHaveProperty('status');

    fireEvent.click(within(group).getByRole('button', { name: 'Pending' }));
    await waitFor(() => expect(lastParams()).toEqual({ include_inactive: false, page: 1, limit: 100, status: 'pending' }));
    expect(within(group).getByRole('button', { name: 'Pending' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(within(group).getByRole('button', { name: 'Cleared' }));
    await waitFor(() => expect(lastParams().status).toBe('cleared'));

    fireEvent.click(within(group).getByRole('button', { name: 'All' }));
    await waitFor(() => expect(lastParams()).not.toHaveProperty('status'));
  });

  it('combines with the search box', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: 'Pending' }));
    fireEvent.change(screen.getByPlaceholderText(/search by name or mobile/i), { target: { value: 'rav' } });
    await waitFor(() => expect(lastParams()).toEqual({ include_inactive: false, page: 1, limit: 100, status: 'pending', search: 'rav' }));
  });
});

describe('Customers — daily summary link', () => {
  it('has a Daily Summary button next to Add Customer that opens the summary page', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByRole('link', { name: /daily summary/i })).toHaveAttribute('href', '/customers/daily-summary');
    expect(screen.getByRole('button', { name: /add customer/i })).toBeInTheDocument();
  });
});

describe('Customers — empty list', () => {
  it('shows the empty message in the list and keeps the right side ready', async () => {
    serve(() => listResponse([], 0, pageOf(1, 0)));
    mount();
    expect(await screen.findByText('No customers found')).toBeInTheDocument();
    expect(screen.getByText('0 customers · 0 pending · 0 advance')).toBeInTheDocument();
    expect(screen.getByText('Select a customer')).toBeInTheDocument();
  });
});

describe('Customers — advance (excess amount)', () => {
  const seena = { id: 6, name: 'Seena', mobile: '9000000006', is_active: true, balance: -5758.5, created_by_name: 'admin' };
  const withAdvance = () => serve(() => resolved({
    customers: [ravi, sita, seena], total_outstanding: 1500, total_advance: 5758.5, pending_count: 1, advance_count: 1, pagination: pageOf(1, 3),
  }), [ravi, sita, seena, old]);

  it('shows an advance as "Adv ₹…" in purple, owed in red and settled in green — never a minus sign', async () => {
    withAdvance();
    mount();
    await screen.findByText('Seena');
    const advance = within(screen.getByRole('button', { name: /^Seena/ })).getByText('Adv ₹5,758.50');
    expect(advance).toHaveClass('text-purple-600');
    expect(screen.queryByText(/-₹/)).not.toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: /^Ravi Kumar/ })).getByText('₹1,500.00')).toHaveClass('text-red-600');
    expect(within(screen.getByRole('button', { name: /^Sita Devi/ })).getByText('₹0.00')).toHaveClass('text-green-600');
    expect(screen.getByText('SE')).toHaveClass('bg-purple-100'); // the avatar follows the same colour
  });

  it('keeps Total outstanding to what is owed and shows the advance held beside it', async () => {
    withAdvance();
    mount();
    await screen.findByText('Seena');
    expect(screen.getAllByText('₹1,500.00')[0]).toHaveClass('text-red-600'); // the header total: not reduced by the advance
    expect(screen.getByText('Advance held ₹5,758.50')).toHaveClass('text-purple-600');
    expect(screen.getByText('3 customers · 1 pending · 1 advance')).toBeInTheDocument();
  });

  it('hides the "Advance held" line when nobody holds an advance', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.queryByText(/Advance held/)).not.toBeInTheDocument();
  });

  it('has an Advance filter that asks the server for status=advance', async () => {
    withAdvance();
    mount();
    await screen.findByText('Seena');
    const group = screen.getByRole('group', { name: 'Filter by balance' });
    fireEvent.click(within(group).getByRole('button', { name: 'Advance' }));
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: false, page: 1, limit: 100, status: 'advance' } }));
    expect(within(group).getByRole('button', { name: 'Advance' })).toHaveAttribute('aria-pressed', 'true');
  });

  it("has Today's Credit / Today's Recovery filters that ask the server for activity=… and show today's amount", async () => {
    const todays = { ...ravi, today_amount: 250 };
    serve(() => resolved({ customers: [todays], total_outstanding: 1500, total_advance: 0, pending_count: 1, advance_count: 0, pagination: pageOf(1, 1) }), [ravi]);
    mount();
    await screen.findByText('Ravi Kumar');
    const group = screen.getByRole('group', { name: 'Filter by balance' });
    fireEvent.click(within(group).getByRole('button', { name: "Today's Credit" }));
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: false, page: 1, limit: 100, activity: 'credit_today' } }));
    expect(within(group).getByRole('button', { name: "Today's Credit" })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('Credit today ₹250.00')).toHaveClass('text-red-600');
    fireEvent.click(within(group).getByRole('button', { name: "Today's Recovery" }));
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: false, page: 1, limit: 100, activity: 'recovery_today' } }));
    expect(await screen.findByText('Paid today ₹250.00')).toHaveClass('text-green-600');
  });

  it('opening a customer with an advance shows "Advance held" on the right as well', async () => {
    withAdvance();
    mount();
    await screen.findByText('Seena');
    openRow('Seena');
    expect(await screen.findByText('Advance held')).toBeInTheDocument(); // the ledger header label (the list shows "Adv …")
    expect(screen.getByRole('button', { name: /record payment/i })).toBeEnabled();
  });
});

describe('Customers — search and inactive toggle', () => {
  it('searches on the server (debounced) so it covers every page', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    api.get.mockImplementation(() => listResponse([sita], 1500));
    const box = screen.getByPlaceholderText(/search by name or mobile/i);
    fireEvent.change(box, { target: { value: ' sita ' } });
    await waitFor(() => expect(screen.queryByText('Ravi Kumar')).not.toBeInTheDocument()); // waits out the debounce
    expect(screen.getByText('Sita Devi')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: false, page: 1, limit: 100, search: 'sita' } });
  });

  it('sends one request for a burst of keystrokes', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    const before = api.get.mock.calls.filter(([u]) => u === '/api/customers').length;
    const box = screen.getByPlaceholderText(/search by name or mobile/i);
    ['s', 'si', 'sit', 'sita'].forEach((v) => fireEvent.change(box, { target: { value: v } }));
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/customers', expect.objectContaining({ params: expect.objectContaining({ search: 'sita' }) })));
    expect(api.get.mock.calls.filter(([u]) => u === '/api/customers').length).toBe(before + 1);
  });

  it('shows the empty state when the search matches nobody', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    api.get.mockImplementation(() => listResponse([], 1500, pageOf(1, 0)));
    fireEvent.change(screen.getByPlaceholderText(/search by name or mobile/i), { target: { value: 'zzz' } });
    expect(await screen.findByText('No customers found')).toBeInTheDocument();
    expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
  });

  it('reloads with include_inactive and offers Restore (not Delete) for deleted customers', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    serve(() => listResponse([ravi, old]));
    fireEvent.click(screen.getByLabelText('Show deleted customers'));
    expect(await screen.findByText('Old Customer')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/api/customers', { params: { include_inactive: true, page: 1, limit: 100 } });
    expect(screen.getByText('Deleted')).toBeInTheDocument();

    openRow('Old Customer');
    expect(await screen.findByLabelText('Restore Old Customer')).toBeInTheDocument();
    expect(screen.queryByLabelText('Delete Old Customer')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /record payment/i })).not.toBeInTheDocument(); // nothing can be added to a deleted customer

    openRow('Ravi Kumar');
    expect(await screen.findByLabelText('Delete Ravi Kumar')).toBeInTheDocument();
    expect(screen.queryByLabelText('Restore Ravi Kumar')).not.toBeInTheDocument();
  });
});

describe('Customers — one scrolling list (no pages)', () => {
  const people = Array.from({ length: 230 }, (_, i) => ({ ...ravi, id: i + 1, name: `Person ${i + 1}` }));
  const servePaged = () => api.get.mockImplementation((_url, cfg) => {
    const { page = 1, limit = 25 } = cfg?.params || {};
    return listResponse(people.slice((page - 1) * limit, page * limit), 9999, pageOf(page, people.length, limit));
  });

  it('has no pager: every customer is in one scrolling list, read 100 at a time behind the scenes', async () => {
    servePaged();
    mount();
    expect(await screen.findByText('Person 230')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Customer list' })).toHaveClass('overflow-y-auto');
    expect(screen.getAllByRole('listitem')).toHaveLength(230);
    expect(screen.queryByRole('button', { name: /next/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /prev/i })).not.toBeInTheDocument();
    const pages = api.get.mock.calls.filter(([u]) => u === '/api/customers').map(([, c]) => c.params.page);
    expect(pages).toEqual([1, 2, 3]);
    expect(screen.getByText(/230 customers/)).toBeInTheDocument();
  });

  it('keeps the total outstanding for all customers', async () => {
    servePaged();
    mount();
    await screen.findByText('Person 230');
    expect(screen.getByText('₹9,999.00')).toBeInTheDocument();
  });

  it('search and the deleted toggle reload the whole matching list', async () => {
    servePaged();
    mount();
    await screen.findByText('Person 230');
    fireEvent.click(screen.getByLabelText('Show deleted customers'));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/customers', { params: { include_inactive: true, page: 1, limit: 100 } }));
    fireEvent.change(screen.getByPlaceholderText(/search by name or mobile/i), { target: { value: 'pers' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/customers', { params: { include_inactive: true, page: 1, limit: 100, search: 'pers' } }));
  });

  it('shows the server message when a later page fails to load', async () => {
    api.get.mockImplementation((_url, cfg) => (cfg?.params?.page === 2 ? rejected('Could not load more customers', 500) : listResponse(people.slice(0, 100), 1, pageOf(1, 230, 100))));
    mount();
    expect(await screen.findByText('Could not load more customers')).toBeInTheDocument();
  });

  it('a slow older answer cannot overwrite a newer one', async () => {
    let releaseFirst;
    api.get.mockImplementationOnce(() => new Promise((r) => { releaseFirst = () => r({ data: { customers: [ravi], total_outstanding: 0, pagination: pageOf(1, 1, 100) } }); }));
    api.get.mockImplementation(() => listResponse([sita], 0, pageOf(1, 1, 100)));
    mount();
    fireEvent.click(await screen.findByLabelText('Show deleted customers')); // a newer request than the first, still pending
    await screen.findByText('Sita Devi');
    await act(async () => { releaseFirst(); });
    expect(screen.queryByText('Ravi Kumar')).not.toBeInTheDocument();
    expect(screen.getByText('Sita Devi')).toBeInTheDocument();
  });
});

describe('Customers — create', () => {
  const openForm = async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add customer/i }));
    return screen.getByText('Add New Customer').parentElement.querySelector('form');
  };
  const fill = (form, name, mobile) => {
    fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: name } });
    fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: mobile } });
  };
  const save = (form) => fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

  it('has just a Name and a Mobile field — no opening balance or products', async () => {
    const form = await openForm();
    expect([...form.querySelectorAll('label')].map((l) => l.textContent.trim())).toEqual(['Name', 'Mobile']);
    expect(form.querySelectorAll('input')).toHaveLength(2);
    expect(within(form).queryByText(/opening balance/i)).not.toBeInTheDocument();
    expect(within(form).queryByPlaceholderText(/search and add products/i)).not.toBeInTheDocument();
    expect(within(form).queryByText(/optional/i)).not.toBeInTheDocument();
  });

  it('does not load products any more', async () => {
    await openForm();
    expect(api.get).not.toHaveBeenCalledWith('/api/products');
  });

  it('both fields are mandatory', async () => {
    const form = await openForm();
    expect(fieldByLabel(form, 'Name')).toBeRequired();
    expect(fieldByLabel(form, 'Mobile')).toBeRequired();
    expect(fieldByLabel(form, 'Mobile')).toHaveAttribute('type', 'tel');
    expect(fieldByLabel(form, 'Mobile')).toHaveAttribute('maxlength', '20');
  });

  it('will not submit without a mobile number (no request is sent)', async () => {
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: 'No Mobile' } });
    save(form);
    await new Promise((r) => setTimeout(r, 50));
    expect(api.post).not.toHaveBeenCalled();
    expect(fieldByLabel(form, 'Mobile')).toBeInvalid();
  });

  it('will not submit without a name, or with a mobile that is clearly not a number', async () => {
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: '9000000000' } });
    save(form);
    expect(fieldByLabel(form, 'Name')).toBeInvalid();

    fill(form, 'Bad Mobile', 'abc');
    save(form);
    expect(fieldByLabel(form, 'Mobile')).toBeInvalid();
    fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: '12345' } });
    expect(fieldByLabel(form, 'Mobile')).toBeInvalid();
    await new Promise((r) => setTimeout(r, 50));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('accepts common mobile formats in the browser', async () => {
    const form = await openForm();
    for (const mobile of ['9876543210', '+91 98765 43210', '98765-43210', '+919876543210', ' 9876543210 ']) {
      fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: mobile } });
      expect(fieldByLabel(form, 'Mobile'), mobile).toBeValid();
    }
  });

  it('sends only the trimmed name and mobile, closes the form and reloads', async () => {
    api.post.mockResolvedValue({ data: {} });
    const form = await openForm();
    fill(form, '  New Person ', ' 9000000000 ');
    save(form);

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers', { name: 'New Person', mobile: '9000000000' }));
    expect(await screen.findByText('Customer created successfully')).toBeInTheDocument();
    expect(screen.queryByText('Add New Customer')).not.toBeInTheDocument();
    expect(api.get.mock.calls.length).toBeGreaterThanOrEqual(2); // initial + reload
  });

  it('shows the server message and keeps the form open when creation fails', async () => {
    api.post.mockImplementation(() => rejected('An active customer with this name already exists'));
    const form = await openForm();
    fill(form, 'Ravi Kumar', '9000000000');
    save(form);
    expect(await screen.findByText('An active customer with this name already exists')).toBeInTheDocument();
    expect(screen.getByText('Add New Customer')).toBeInTheDocument();
  });

  it('shows the server reason for a mobile number it rejects', async () => {
    api.post.mockImplementation(() => rejected('Enter a valid mobile number (10–15 digits)'));
    const form = await openForm();
    fill(form, 'Someone', '0000000000');
    save(form);
    expect(await screen.findByText('Enter a valid mobile number (10–15 digits)')).toBeInTheDocument();
  });

  it('falls back to a generic message when the failure has no server text', async () => {
    api.post.mockRejectedValue(new Error('network'));
    const form = await openForm();
    fill(form, 'Someone', '9000000000');
    save(form);
    expect(await screen.findByText('Failed to create customer')).toBeInTheDocument();
  });

  it('Cancel closes the form without calling the API', async () => {
    const form = await openForm();
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Add New Customer')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('starts blank each time it is opened', async () => {
    const form = await openForm();
    fill(form, 'Typed', '9000000000');
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /add customer/i }));
    const again = screen.getByText('Add New Customer').parentElement.querySelector('form');
    expect(fieldByLabel(again, 'Name')).toHaveValue('');
    expect(fieldByLabel(again, 'Mobile')).toHaveValue('');
  });
});

describe('Customers — delete and restore', () => {
  it('asks for confirmation, then deletes and reloads', async () => {
    api.delete.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Sita Devi');
    expect(screen.queryByLabelText('Delete Sita Devi')).not.toBeInTheDocument(); // deleting lives on the open customer
    openRow('Sita Devi');
    fireEvent.click(await screen.findByLabelText('Delete Sita Devi'));
    expect(screen.getByText(/Delete "Sita Devi"\?/)).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();

    const ledgerLoads = ledgerCalls().length;
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/customers/2'));
    expect(await screen.findByText('Customer deleted')).toBeInTheDocument();
    await waitFor(() => expect(ledgerCalls().length).toBe(ledgerLoads + 1)); // the open ledger is reloaded
  });

  it('cancelling the confirmation does not delete', async () => {
    mount();
    await screen.findByText('Sita Devi');
    openRow('Sita Devi');
    fireEvent.click(await screen.findByLabelText('Delete Sita Devi'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('shows the server reason when deletion is refused (balance not settled)', async () => {
    api.delete.mockImplementation(() => rejected('Cannot delete: customer still owes ₹1500.00. Settle the balance first.'));
    mount();
    await screen.findByText('Ravi Kumar');
    openRow('Ravi Kumar');
    fireEvent.click(await screen.findByLabelText('Delete Ravi Kumar'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/still owes ₹1500\.00/)).toBeInTheDocument();
  });

  it('restores a deleted customer', async () => {
    api.patch.mockResolvedValue({ data: {} });
    serve(() => listResponse([old]));
    mount();
    fireEvent.click(screen.getByLabelText('Show deleted customers'));
    fireEvent.click(await screen.findByRole('button', { name: /^Old Customer/ }));
    fireEvent.click(await screen.findByLabelText('Restore Old Customer'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/customers/3/restore'));
    expect(await screen.findByText('Customer restored')).toBeInTheDocument();
  });

  it('falls back to a generic message when the server gives none', async () => {
    api.delete.mockRejectedValue({});
    mount();
    await screen.findByText('Sita Devi');
    openRow('Sita Devi');
    fireEvent.click(await screen.findByLabelText('Delete Sita Devi'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Failed to delete customer')).toBeInTheDocument();
  });
});

describe('Customers — duplicate name check while adding', () => {
  const openForm = async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /add customer/i }));
    return screen.getByText('Add New Customer').parentElement.querySelector('form');
  };
  const type = (form, name) => fireEvent.change(fieldByLabel(form, 'Name'), { target: { value: name } });
  const saveButton = (form) => within(form).getByRole('button', { name: 'Save' });
  const checkCalls = () => api.get.mock.calls.filter(([u, c]) => u === '/api/customers' && c.params.limit === 100 && c.params.page === undefined);
  // The check asks the list endpoint for names like the one typed; the fake answers from a small fixed list.
  const everyone = [ravi, sita, { ...old, name: 'Old Customer' }];
  const answerChecks = (fn = (search) => everyone.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()))) =>
    serve((cfg) => (cfg.params.limit === 100 && cfg.params.page === undefined
      ? resolved({ customers: fn(cfg.params.search), total_outstanding: 0, pagination: pageOf(1, 1, 100) })
      : listResponse([ravi, sita])));

  it('tells the person the name is taken, marks the field and disables Save — without calling create', async () => {
    answerChecks();
    const form = await openForm();
    type(form, 'Ravi Kumar');
    const alert = await within(form).findByRole('alert');
    expect(alert).toHaveTextContent('A customer named “Ravi Kumar” already exists');
    expect(fieldByLabel(form, 'Name')).toHaveAttribute('aria-invalid', 'true');
    expect(fieldByLabel(form, 'Name')).toHaveClass('border-red-500');
    expect(saveButton(form)).toBeDisabled();
    fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: '9000000000' } });
    fireEvent.submit(form); // Enter key
    await new Promise((r) => setTimeout(r, 30));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('Cancel closes the form even while the name-taken warning is showing', async () => {
    answerChecks();
    const form = await openForm();
    type(form, 'Ravi Kumar');
    await within(form).findByRole('alert');
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Add New Customer')).not.toBeInTheDocument();
  });

  it('ignores case and extra spaces, like the server does, and searches with the tidied name', async () => {
    answerChecks();
    const form = await openForm();
    type(form, '  ravi    KUMAR ');
    expect(await within(form).findByRole('alert')).toHaveTextContent('already exists');
    expect(checkCalls().at(-1)[1].params).toEqual({ search: 'ravi KUMAR', include_inactive: false, limit: 100 });
  });

  it('clears the warning as soon as the name changes to a free one', async () => {
    answerChecks();
    const form = await openForm();
    type(form, 'Ravi Kumar');
    await within(form).findByRole('alert');
    type(form, 'Ravi Kumari');
    await waitFor(() => expect(within(form).queryByRole('alert')).not.toBeInTheDocument());
    expect(fieldByLabel(form, 'Name')).not.toHaveAttribute('aria-invalid');
    expect(saveButton(form)).toBeEnabled();
  });

  it('a name that merely contains another one is fine (only an exact match counts)', async () => {
    answerChecks();
    const form = await openForm();
    type(form, 'Ravi');
    await waitFor(() => expect(checkCalls().length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 30));
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument();
    expect(saveButton(form)).toBeEnabled();
  });

  it('does not count a deleted customer as a clash (the server lets the name be reused)', async () => {
    answerChecks(() => [{ ...ravi, is_active: false }]);
    const form = await openForm();
    type(form, 'Ravi Kumar');
    await waitFor(() => expect(checkCalls().length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 30));
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('waits for typing to settle: one check for a burst of keystrokes, none for a blank name', async () => {
    answerChecks();
    const form = await openForm();
    type(form, '   ');
    ['R', 'Ra', 'Rav', 'Ravi'].forEach((v) => type(form, v));
    await waitFor(() => expect(checkCalls().length).toBe(1));
    expect(checkCalls()[0][1].params.search).toBe('Ravi');
  });

  it('a failed check never blocks saving — the server still validates', async () => {
    serve((cfg) => (cfg.params.limit === 100 && cfg.params.page === undefined ? rejected('boom', 500) : listResponse([ravi, sita])));
    api.post.mockResolvedValue({ data: {} });
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: '9000000000' } });
    type(form, 'Brand New');
    await waitFor(() => expect(checkCalls().length).toBe(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(saveButton(form));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/customers', { name: 'Brand New', mobile: '9000000000' }));
  });

  it('if the server still says the name exists (someone just added it), the same warning appears and Save is disabled', async () => {
    api.post.mockImplementation(() => rejected('An active customer with this name already exists'));
    const form = await openForm();
    fireEvent.change(fieldByLabel(form, 'Mobile'), { target: { value: '9000000000' } });
    type(form, 'Fresh Name');
    fireEvent.click(saveButton(form));
    expect(await within(form).findByRole('alert')).toHaveTextContent('A customer named “Fresh Name” already exists');
    expect(saveButton(form)).toBeDisabled();
  });

  it('starts clean when the form is reopened', async () => {
    answerChecks();
    const form = await openForm();
    type(form, 'Ravi Kumar');
    await within(form).findByRole('alert');
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /add customer/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});


describe('Customers — reorder', () => {
  const names = () => screen.getAllByRole('listitem').map((li) => li.textContent);
  const confirmModal = (title) => screen.getByRole('heading', { name: title }).closest('.bg-white');
  const startReordering = async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /Reorder customers/ }));
    expect(screen.getByRole('heading', { name: 'Reorder customers' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start reordering' }));
    await screen.findByRole('button', { name: 'Reorder Ravi Kumar' }); // the whole list is loaded first
  };

  it('has no drag handles until reordering is started and confirmed', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.queryByRole('button', { name: 'Reorder Ravi Kumar' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reorder customers/ })).toBeInTheDocument();
  });

  it('declining the first confirmation leaves reordering off', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /Reorder customers/ }));
    fireEvent.click(within(confirmModal('Reorder customers')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: 'Reorder Ravi Kumar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save order' })).not.toBeInTheDocument();
  });

  it('after confirming, shows handles, Save order and Cancel, and locks the rest of the page', async () => {
    await startReordering();
    expect(screen.getByRole('button', { name: 'Reorder Ravi Kumar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reorder Sita Devi' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save order' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reorder customers/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Search customers')).toBeDisabled();
    expect(screen.getByRole('button', { name: /Add Customer/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Ravi Kumar/ })).toBeDisabled(); // rows do not open a customer meanwhile
  });

  it('dragging only rearranges the list on screen — nothing is sent until saved', async () => {
    await startReordering();
    await dragEnd(1, 2);
    expect(api.patch).not.toHaveBeenCalled();
    expect(names()[0]).toContain('Sita Devi');
    expect(names()[1]).toContain('Ravi Kumar');
  });

  it('Save order asks to confirm, then saves the order and shows a success message', async () => {
    api.patch.mockResolvedValue({ data: {} });
    await startReordering();
    await dragEnd(1, 2);
    fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
    expect(screen.getByRole('heading', { name: 'Save new order' })).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
    fireEvent.click(within(confirmModal('Save new order')).getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/customers/reorder', { customerIds: [2, 1] }));
    expect(await screen.findByText('Customer order saved')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reorder Ravi Kumar' })).not.toBeInTheDocument(); // reordering is over
    expect(screen.getByRole('button', { name: /Reorder customers/ })).toBeInTheDocument();
  });

  it('declining the save confirmation keeps the draft and sends nothing', async () => {
    await startReordering();
    await dragEnd(1, 2);
    fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
    fireEvent.click(within(confirmModal('Save new order')).getByRole('button', { name: 'Cancel' }));
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save order' })).toBeInTheDocument();
    expect(names()[0]).toContain('Sita Devi');
  });

  it('Cancel throws the draft away and restores the original order, without saving', async () => {
    await startReordering();
    await dragEnd(1, 2);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.patch).not.toHaveBeenCalled();
    expect(names()[0]).toContain('Ravi Kumar');
    expect(screen.getByText(/order was not changed/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reorder Ravi Kumar' })).not.toBeInTheDocument();
  });

  it('Save order with nothing moved just leaves reordering, with no popup and no request', async () => {
    await startReordering();
    fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
    expect(screen.queryByRole('heading', { name: 'Save new order' })).not.toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.getByText('The order was not changed.')).toBeInTheDocument();
  });

  it('a drop in place or outside the list changes nothing', async () => {
    await startReordering();
    await dragEnd(1, 1);
    await dragEnd(1, null);
    expect(names()[0]).toContain('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
    expect(screen.queryByRole('heading', { name: 'Save new order' })).not.toBeInTheDocument();
  });

  it('a failed save shows the server message and keeps the draft so it can be saved again', async () => {
    api.patch.mockImplementationOnce(() => rejected('Order not saved')).mockResolvedValue({ data: {} });
    await startReordering();
    await dragEnd(1, 2);
    fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
    fireEvent.click(within(confirmModal('Save new order')).getByRole('button', { name: 'Save order' }));
    expect(await screen.findByText('Order not saved')).toBeInTheDocument();
    expect(names()[0]).toContain('Sita Devi'); // draft intact, still reordering
    expect(screen.getByRole('button', { name: 'Save order' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
    fireEvent.click(within(confirmModal('Save new order')).getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Customer order saved')).toBeInTheDocument();
  });

  it('the Reorder button is unavailable with fewer than two customers', async () => {
    serve(() => listResponse([ravi]));
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.getByRole('button', { name: /Reorder customers/ })).toBeDisabled();
  });

  it('a drag outside reorder mode is ignored', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    await dragEnd(1, 2);
    expect(api.patch).not.toHaveBeenCalled();
    expect(names()[0]).toContain('Ravi Kumar');
  });

  it('deleting a customer still uses the Delete button on its confirmation', async () => {
    api.delete.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('Ravi Kumar');
    openRow('Ravi Kumar');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Ravi Kumar' }));
    expect(within(confirmModal('Delete Customer')).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });
});

describe('Customers — reorder rows', () => {
  const startReordering = async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: /Reorder customers/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Start reordering' }));
    await screen.findByRole('button', { name: 'Reorder Ravi Kumar' });
  };
  const row = (name) => screen.getByRole('button', { name: `Reorder ${name}` }).closest('li');

  it('is a single-column scrolling list of rows (no grid) while reordering', async () => {
    await startReordering();
    const list = screen.getByRole('list', { name: 'Customer list' });
    expect(list.className).not.toMatch(/grid/);
    expect(list.className).toMatch(/divide-y/);
    expect(list.className).toMatch(/overflow-y-auto/);
    expect(list.className).toMatch(/max-h-\[80vh\]/);
  });

  it('uses the full width: the list column is full width and the ledger section is hidden', async () => {
    await startReordering();
    expect(screen.getByRole('complementary', { name: 'Customers' }).className).toMatch(/\bw-full\b/);
    expect(document.querySelector('section[aria-label="Customer ledger"]').className).toMatch(/\bhidden\b/);
  });

  it('puts "No. N" and the three move buttons on the right of each row', async () => {
    await startReordering();
    const li = row('Ravi Kumar');
    const controls = within(li).getByText('No. 1').parentElement;
    expect(within(controls).getByRole('button', { name: 'Move Ravi Kumar to top' })).toBeInTheDocument();
    expect(within(controls).getByRole('button', { name: 'Move Ravi Kumar up' })).toBeInTheDocument();
    expect(within(controls).getByRole('button', { name: 'Move Ravi Kumar down' })).toBeInTheDocument();
  });

  it('the numbers follow the rows when one is moved, and the initials badge is not shown', async () => {
    await startReordering();
    expect(within(row('Ravi Kumar')).getByText('RA')).toHaveClass('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Move Ravi Kumar down' }));
    expect(within(row('Ravi Kumar')).getByText('No. 2')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(within(items[0]).getByText('No. 1')).toBeInTheDocument();
    expect(items[0]).not.toBe(row('Ravi Kumar'));
    expect(items.every((li, i) => within(li).queryByText(`No. ${i + 1}`))).toBe(true);
  });
});

describe('Customers — reorder across pages', { timeout: 20000 }, () => { // 130 rows: slow under a parallel full run
  const names = () => screen.getAllByRole('listitem').map((li) => li.textContent);
  const confirmModal = (title) => screen.getByRole('heading', { name: title }).closest('.bg-white');
  const many = Array.from({ length: 130 }, (_, i) => ({ id: i + 1, name: `Cust ${i + 1}`, mobile: null, is_active: true, balance: 0 }));
  // The list endpoint pages by `limit`; the reorder screen must read every page, not just the first.
  const servePaged = () => serve((cfg) => {
    const { page = 1, limit = 25 } = cfg?.params || {};
    return listResponse(many.slice((page - 1) * limit, page * limit), 0, pageOf(page, many.length, limit));
  });
  const start = async () => {
    servePaged();
    mount();
    await screen.findByText('Cust 1');
    fireEvent.click(screen.getByRole('button', { name: /Reorder customers/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Start reordering' }));
    await screen.findByRole('button', { name: 'Reorder Cust 130' });
  };

  it('loads every customer, not just the first page, so one from page 2 can be moved', async () => {
    await start();
    expect(names()).toHaveLength(130);
    expect(api.get.mock.calls.some(([u, c]) => u === '/api/customers' && c?.params?.page === 2 && c.params.limit === 100)).toBe(true);
    expect(screen.getByText(/Reordering all 130 customers/)).toBeInTheDocument();
  });

  it('Move to top brings a far-down customer to the first place; saving sends the whole list', async () => {
    api.patch.mockResolvedValue({ data: {} });
    await start();
    fireEvent.click(screen.getByRole('button', { name: 'Move Cust 60 to top' }));
    expect(names()[0]).toContain('Cust 60');
    fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
    fireEvent.click(within(confirmModal('Save new order')).getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    const ids = api.patch.mock.calls[0][1].customerIds;
    expect(ids).toHaveLength(130);
    expect(ids.slice(0, 3)).toEqual([60, 1, 2]);
  });

  it('Move up / down swap neighbours, and the ends are disabled', async () => {
    await start();
    expect(screen.getByRole('button', { name: 'Move Cust 1 up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Cust 1 to top' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Cust 130 down' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Move Cust 1 down' }));
    expect(names()[0]).toContain('Cust 2');
    expect(names()[1]).toContain('Cust 1');
    fireEvent.click(screen.getByRole('button', { name: 'Move Cust 1 up' }));
    expect(names()[0]).toContain('Cust 1');
  });

  it('Cancel leaves the saved order untouched and shows the normal list again', async () => {
    await start();
    fireEvent.click(screen.getByRole('button', { name: 'Move Cust 60 to top' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.patch).not.toHaveBeenCalled();
    expect(names()).toHaveLength(130);
    expect(names()[0]).toContain('Cust 1');
  });

  it('shows the server message and stays out of reorder mode when the list cannot be loaded', async () => {
    servePaged();
    mount();
    await screen.findByText('Cust 1');
    api.get.mockImplementation(() => rejected('Customers are unavailable right now', 500));
    fireEvent.click(screen.getByRole('button', { name: /Reorder customers/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Start reordering' }));
    expect(await screen.findByText('Customers are unavailable right now')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save order' })).not.toBeInTheDocument();
  });
});
