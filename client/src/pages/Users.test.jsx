/**
 * Users page tests — list, search, create/edit rules by role, reset password, delete.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockApi, resolved, rejected, fieldByLabel } from '../test/helpers';

const api = mockApi();
let currentUser;
vi.mock('../api/axios', () => ({ default: api }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: currentUser }) }));

const { default: Users } = await import('./Users');

const shifts = [
  { id: 1, name: 'Morning', login_time: '05:00' },
  { id: 2, name: 'Midday', login_time: '12:00' },
];
const roster = () => [
  { id: 2, username: 'ravi', mobile: '9000000001', role: 'salesperson', shift_id: 1, shift: shifts[0], is_active: true, is_super_admin: false, created_at: '2026-03-01T00:00:00Z' },
  { id: 3, username: 'manager', mobile: null, role: 'admin', shift_id: null, shift: null, is_active: false, is_super_admin: false, created_at: '2026-03-02T00:00:00Z' },
  { id: 4, username: 'boss', mobile: '9000000004', role: 'admin', shift_id: null, shift: null, is_active: true, is_super_admin: true, created_at: '2026-03-03T00:00:00Z' },
  { id: 5, username: 'legacy', mobile: '', role: 'user', shift_id: null, shift: null, is_active: true, is_super_admin: false, created_at: '2026-03-04T00:00:00Z' },
];

beforeEach(() => {
  vi.clearAllMocks();
  currentUser = { role: 'admin', isSuperAdmin: false, username: 'manager' };
  api.get.mockImplementation((url) => resolved(url === '/api/users' ? roster() : shifts));
});

const mount = () => render(<Users />);
const rowOf = (name) => screen.getByText(name, { selector: 'td' }).closest('tr');
const form = (title) => screen.getByRole('heading', { name: title }).closest('div.relative').querySelector('form');

describe('Users — list', () => {

  it('super admin accounts cannot be deleted from the UI', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    mount();
    await screen.findByText('boss', { selector: 'td' });
    expect(within(rowOf('boss')).getByTitle('Cannot delete super admin users')).toBeDisabled();
    expect(within(rowOf('ravi')).getByTitle('Delete User')).toBeEnabled();
  });

  it('a regular admin gets no actions on admin accounts', async () => {
    mount();
    await screen.findByText('manager', { selector: 'td' });
    expect(within(rowOf('manager')).getByText('Super admin only')).toBeInTheDocument();
    expect(within(rowOf('manager')).queryByRole('button')).not.toBeInTheDocument();
    expect(within(rowOf('ravi')).getByTitle('Reset Password')).toBeInTheDocument();
  });

  it('a super admin can act on admin accounts', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    mount();
    await screen.findByText('manager', { selector: 'td' });
    for (const title of ['Edit User', 'Reset Password', 'Delete User']) {
      expect(within(rowOf('manager')).getByTitle(title)).toBeEnabled();
    }
  });

  it('paginates ten per page', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...roster()[0], id: 100 + i, username: `user${String(i).padStart(2, '0')}` }));
    api.get.mockImplementation((url) => resolved(url === '/api/users' ? many : shifts));
    mount();
    await screen.findByText('user00', { selector: 'td' });
    expect(screen.queryByText('user10', { selector: 'td' })).not.toBeInTheDocument();
    expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 1 to 10 of 12/);
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByText('user10', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /previous/i }));
    expect(screen.getByText('user00', { selector: 'td' })).toBeInTheDocument();
  });

  it('shows the server message if loading fails', async () => {
    api.get.mockImplementation(() => rejected('Require Admin Role!', 403));
    mount();
    expect(await screen.findByText('Require Admin Role!')).toBeInTheDocument();
  });
});

describe('Users — create', () => {
  const open = async () => {
    mount();
    await screen.findByText('ravi', { selector: 'td' });
    fireEvent.click(screen.getByRole('button', { name: /add user/i }));
    return form('Add New User');
  };

  it('sends shift_id null when no shift is chosen', async () => {
    api.post.mockResolvedValue({ data: {} });
    const f = await open();
    fireEvent.change(fieldByLabel(f, 'Username'), { target: { value: 'noshift' } });
    fireEvent.change(fieldByLabel(f, 'Password'), { target: { value: 'longenough1' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Create User' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].shift_id).toBeNull();
  });

  it('shows the server message on failure and keeps the form open', async () => {
    api.post.mockImplementation(() => rejected('Username already exists'));
    const f = await open();
    fireEvent.change(fieldByLabel(f, 'Username'), { target: { value: 'ravi' } });
    fireEvent.change(fieldByLabel(f, 'Password'), { target: { value: 'longenough1' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Create User' }));
    expect(await screen.findByText('Username already exists')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Add New User' })).toBeInTheDocument();
  });

  it('the X and Cancel buttons close without saving', async () => {
    const f = await open();
    fireEvent.click(within(f).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('heading', { name: 'Add New User' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /add user/i }));
    const close = screen.getByRole('heading', { name: 'Add New User' }).closest('div.relative').querySelector(':scope > button');
    fireEvent.click(close);
    expect(screen.queryByRole('heading', { name: 'Add New User' })).not.toBeInTheDocument();
  });
});

describe('Users — edit', () => {
  const open = async (name = 'ravi') => {
    mount();
    await screen.findByText(name, { selector: 'td' });
    fireEvent.click(within(rowOf(name)).getByTitle('Edit User'));
    return form('Edit User');
  };

  it('prefills blanks for a missing mobile and shift', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    const f = await open('manager');
    expect(fieldByLabel(f, 'Mobile Number')).toHaveValue('');
    expect(screen.getByLabelText('Active Account')).not.toBeChecked();
  });

  it('shows the server message when the update is refused', async () => {
    api.put.mockImplementation(() => rejected('You do not have permission to edit this user', 403));
    const f = await open();
    fireEvent.click(within(f).getByRole('button', { name: 'Update User' }));
    expect(await screen.findByText('You do not have permission to edit this user')).toBeInTheDocument();
  });
});

describe('Users — reset password', () => {
  const open = async () => {
    mount();
    await screen.findByText('ravi', { selector: 'td' });
    fireEvent.click(within(rowOf('ravi')).getByTitle('Reset Password'));
    return screen.getByRole('heading', { name: 'Reset Password' }).closest('div.relative').querySelector('form');
  };

  it('shows the server message on failure', async () => {
    api.post.mockImplementation(() => rejected('You do not have permission to reset this user\'s password', 403));
    const f = await open();
    fireEvent.change(within(f).getByPlaceholderText('Enter new password'), { target: { value: 'brandnew123' } });
    fireEvent.click(within(f).getByRole('button', { name: /reset password/i }));
    expect(await screen.findByText(/permission to reset/)).toBeInTheDocument();
  });
});

describe('Users — super admin role', () => {
  const openEdit = async (name) => {
    mount();
    await screen.findByText(name, { selector: 'td' });
    fireEvent.click(within(rowOf(name)).getByTitle('Edit User'));
    return screen.getByRole('heading', { name: /edit user/i }).closest('div.relative').querySelector('form');
  };

  it('labels a super admin\'s row "Super Admin"', async () => {
    mount();
    await screen.findByText('boss', { selector: 'td' });
    expect(within(rowOf('boss')).getByText('Super Admin')).toBeInTheDocument();
    expect(within(rowOf('manager')).getByText('Admin')).toBeInTheDocument();
  });

  it('creating a super admin posts role "super_admin"', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    api.post.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('ravi', { selector: 'td' });
    fireEvent.click(screen.getByRole('button', { name: /add user/i }));
    const f = form('Add New User');
    fireEvent.change(fieldByLabel(f, 'Username'), { target: { value: 'root2' } });
    fireEvent.change(fieldByLabel(f, 'Password'), { target: { value: 'secret123' } });
    fireEvent.change(fieldByLabel(f, 'Role'), { target: { value: 'super_admin' } });
    fireEvent.submit(f);
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].role).toBe('super_admin');
  });

  it('editing a super admin shows the Super Admin role and offers only Admin or Super Admin (never Salesperson)', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    const f = await openEdit('boss');
    const role = fieldByLabel(f, 'Role');
    expect(role).toHaveValue('super_admin');
    expect(role).toBeEnabled();
    expect(within(role).getAllByRole('option').map((o) => o.value)).toEqual(['admin', 'super_admin']);
    expect(screen.getByText(/choose admin to remove/i)).toBeInTheDocument();
  });

  it('choosing Admin for a super admin warns what is lost and saves role "admin"', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    api.put.mockResolvedValue({ data: {} });
    const f = await openEdit('boss');
    fireEvent.change(fieldByLabel(f, 'Role'), { target: { value: 'admin' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/boss will lose super admin rights/i);
    fireEvent.submit(f);
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].role).toBe('admin');
  });

  it('shows the server message when a demotion is refused (e.g. the root super admin)', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    api.put.mockRejectedValue({ response: { data: { message: 'The root super admin account cannot be demoted.' } } });
    const f = await openEdit('boss');
    fireEvent.change(fieldByLabel(f, 'Role'), { target: { value: 'admin' } });
    fireEvent.submit(f);
    expect(await screen.findByText('The root super admin account cannot be demoted.')).toBeInTheDocument();
  });

  it('a super admin can only be deactivated after choosing Admin', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    const f = await openEdit('boss');
    const active = within(f).getByRole('checkbox', { name: 'Active Account' });
    expect(active).toBeDisabled();
    expect(within(f).getByText('Change to Admin to deactivate')).toBeInTheDocument();
    fireEvent.change(fieldByLabel(f, 'Role'), { target: { value: 'admin' } });
    expect(active).toBeEnabled();
  });

  it('a regular admin never sees the Super Admin option', async () => {
    mount();
    await screen.findByText('ravi', { selector: 'td' });
    fireEvent.click(screen.getByRole('button', { name: /add user/i }));
    const opts = within(fieldByLabel(form('Add New User'), 'Role')).getAllByRole('option').map((o) => o.value);
    expect(opts).toEqual(['salesperson']);
  });
});

describe('Users — MFA', () => {
  const withMfa = () => roster().map((u) => (u.id === 3 ? { ...u, mfa_enabled: true } : u.id === 4 ? { ...u, mfa_required: true } : u));

  it('a regular admin gets no require-MFA control', async () => {
    mount();
    await screen.findByText('manager', { selector: 'td' });
    expect(screen.queryByTitle(/MFA for/)).not.toBeInTheDocument();
  });

  it('a super admin can require MFA for an admin after confirming', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    api.put.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('manager', { selector: 'td' });
    expect(within(rowOf('ravi')).queryByTitle(/MFA for/)).not.toBeInTheDocument();
    fireEvent.click(within(rowOf('manager')).getByTitle('Require MFA for manager'));
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Require MFA' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/users/3/mfa-required', { required: true }));
    expect(await screen.findByText('MFA required for manager')).toBeInTheDocument();
  });

  it('lifting the requirement sends required:false', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    api.get.mockImplementation((url) => resolved(url === '/api/users' ? withMfa() : shifts));
    api.put.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('boss', { selector: 'td' });
    fireEvent.click(within(rowOf('boss')).getByTitle('Stop requiring MFA for boss'));
    fireEvent.click(screen.getByRole('button', { name: 'Stop Requiring' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/users/4/mfa-required', { required: false }));
    expect(await screen.findByText('MFA no longer required for boss')).toBeInTheDocument();
  });

  it('shows the server message when the change is refused', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    api.put.mockImplementation(() => rejected('MFA is only available for admin accounts'));
    mount();
    await screen.findByText('manager', { selector: 'td' });
    fireEvent.click(within(rowOf('manager')).getByTitle('Require MFA for manager'));
    fireEvent.click(screen.getByRole('button', { name: 'Require MFA' }));
    expect(await screen.findByText('MFA is only available for admin accounts')).toBeInTheDocument();
  });
});

describe('Users — delete', () => {
  it('shows the server message when the delete is refused', async () => {
    api.delete.mockImplementation(() => rejected('Cannot delete user with records'));
    mount();
    await screen.findByText('ravi', { selector: 'td' });
    fireEvent.click(within(rowOf('ravi')).getByTitle('Delete User'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Cannot delete user with records')).toBeInTheDocument();
  });
});
