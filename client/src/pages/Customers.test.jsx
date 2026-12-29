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

const auth = { user: { isSuperAdmin: false } };
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));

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
  auth.user = { isSuperAdmin: false };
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
    // Match the loader by its text: dnd-kit mounts its own hidden role="status" live region a moment later.
    expect(screen.queryByRole('status', { name: /Loading customers/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Loading customers…')).not.toBeInTheDocument();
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
});

describe('Customers — split view', () => {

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

describe('Customers — Pending / Cleared filter', () => {
  const lastParams = () => api.get.mock.calls.filter(([u]) => u === '/api/customers').at(-1)[1].params;

  it('combines with the search box', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: 'Pending' }));
    fireEvent.change(screen.getByPlaceholderText(/search by name or mobile/i), { target: { value: 'rav' } });
    await waitFor(() => expect(lastParams()).toEqual({ include_inactive: false, page: 1, limit: 100, status: 'pending', search: 'rav' }));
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

  it('keeps Total outstanding to what is owed and shows the advance held beside it', async () => {
    withAdvance();
    mount();
    await screen.findByText('Seena');
    expect(screen.getAllByText('₹1,500.00')[0]).toHaveClass('text-red-600'); // the header total: not reduced by the advance
    expect(screen.getByText('Advance held ₹5,758.50')).toHaveClass('text-purple-600');
    expect(screen.getByText('3 customers · 1 pending · 1 advance')).toBeInTheDocument();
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

  it('shows the server message and keeps the form open when creation fails', async () => {
    api.post.mockImplementation(() => rejected('An active customer with this name already exists'));
    const form = await openForm();
    fill(form, 'Ravi Kumar', '9000000000');
    save(form);
    expect(await screen.findByText('An active customer with this name already exists')).toBeInTheDocument();
    expect(screen.getByText('Add New Customer')).toBeInTheDocument();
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

  it('cancelling the confirmation does not delete', async () => {
    mount();
    await screen.findByText('Sita Devi');
    openRow('Sita Devi');
    fireEvent.click(await screen.findByLabelText('Delete Sita Devi'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.delete).not.toHaveBeenCalled();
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

describe('Customers — reset balances (super admin)', () => {
  const openDialog = async () => {
    auth.user = { isSuperAdmin: true };
    mount();
    await screen.findByText('Ravi Kumar');
    fireEvent.click(screen.getByRole('button', { name: 'Reset Balances' }));
    const dialog = screen.getByRole('dialog', { name: 'Reset credit balances' });
    await within(dialog).findByRole('option', { name: 'Ravi Kumar' });
    return dialog;
  };
  const choose = (dialog, value, word = 'RESET') => {
    fireEvent.change(within(dialog).getByLabelText('Customer'), { target: { value } });
    fireEvent.change(within(dialog).getByLabelText('Type RESET to confirm'), { target: { value: word } });
  };
  const submit = (dialog) => within(dialog).getByRole('button', { name: 'Delete entries' });

  it('is not offered to an ordinary admin', async () => {
    mount();
    await screen.findByText('Ravi Kumar');
    expect(screen.queryByRole('button', { name: 'Reset Balances' })).not.toBeInTheDocument();
  });

  it('needs both a choice and the word RESET', async () => {
    const dialog = await openDialog();
    expect(submit(dialog)).toBeDisabled();
    choose(dialog, '1', 'reset');
    expect(submit(dialog)).toBeDisabled();
    choose(dialog, '1');
    expect(submit(dialog)).toBeEnabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Reset credit balances' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('resets one customer and reports how many entries went', async () => {
    api.post.mockReturnValue(resolved({ customers_reset: 1, entries_deleted: 1 }));
    const dialog = await openDialog();
    choose(dialog, '1');
    fireEvent.click(submit(dialog));
    expect(await screen.findByText('Balances reset: 1 entry deleted')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith('/api/customers/reset', { customer_id: 1, confirm: 'RESET' });
    expect(screen.queryByRole('dialog', { name: 'Reset credit balances' })).not.toBeInTheDocument();
  });

  it('lists only active customers by name, and can reset all', async () => {
    api.post.mockReturnValue(resolved({ customers_reset: 2, entries_deleted: 5 }));
    const dialog = await openDialog();
    expect(api.get).toHaveBeenCalledWith('/api/customers', { params: { include_inactive: false, limit: 100, page: 1 } });
    choose(dialog, 'all');
    fireEvent.click(submit(dialog));
    expect(await screen.findByText('Balances reset: 5 entries deleted')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith('/api/customers/reset', { all: true, confirm: 'RESET' });
  });

  it('shows a spinner and blocks both buttons while the reset runs', async () => {
    api.post.mockImplementation(() => new Promise(() => {}));
    const dialog = await openDialog();
    choose(dialog, 'all');
    fireEvent.click(submit(dialog));
    expect(within(dialog).getByRole('button', { name: 'Deleting…' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(within(dialog).getByRole('status')).toHaveTextContent('Deleting entries');
  });

  it('keeps the dialog open and shows the server message when the reset fails', async () => {
    api.post.mockImplementation(() => rejected('Require Super Admin Role!'));
    const dialog = await openDialog();
    choose(dialog, 'all');
    fireEvent.click(submit(dialog));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Require Super Admin Role!');
    expect(submit(dialog)).toBeEnabled();
  });

  it('offers All customers while the names load, and can try again after a failure', async () => {
    auth.user = { isSuperAdmin: true };
    mount();
    await screen.findByText('Ravi Kumar');
    const working = api.get.getMockImplementation();
    api.get.mockImplementation(() => rejected('Could not read customers'));
    fireEvent.click(screen.getByRole('button', { name: 'Reset Balances' }));
    const dialog = screen.getByRole('dialog', { name: 'Reset credit balances' });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Loading customer names');
    choose(dialog, 'all');
    expect(submit(dialog)).toBeEnabled();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not read customers');
    api.get.mockImplementation(working);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(await within(dialog).findByRole('option', { name: 'Ravi Kumar' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says so when the customer list cannot be loaded', async () => {
    auth.user = { isSuperAdmin: true };
    mount();
    await screen.findByText('Ravi Kumar');
    api.get.mockImplementation(() => rejected('Could not read customers'));
    fireEvent.click(screen.getByRole('button', { name: 'Reset Balances' }));
    expect(await screen.findByText('Could not read customers')).toBeInTheDocument();
  });
});
