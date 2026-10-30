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
  it('shows username, mobile, role badge, shift, status and a super-admin marker', async () => {
    mount();
    await screen.findByText('ravi', { selector: 'td' });
    expect(api.get).toHaveBeenCalledWith('/api/users', expect.any(Object));
    expect(api.get).toHaveBeenCalledWith('/api/shifts', expect.any(Object));

    const ravi = rowOf('ravi');
    expect(within(ravi).getByText('Salesperson')).toBeInTheDocument();
    expect(within(ravi).getByText('Morning (05:00)')).toBeInTheDocument();
    expect(within(ravi).getByText('Active')).toBeInTheDocument();

    expect(within(rowOf('manager')).getByText('Inactive')).toBeInTheDocument();
    expect(within(rowOf('manager')).getByText('—')).toBeInTheDocument();
    expect(within(rowOf('legacy')).getByText('Store Manager')).toBeInTheDocument();
    expect(within(rowOf('boss')).getByText('Super Admin')).toBeInTheDocument();
    expect(rowOf('boss').querySelector('svg[title="Super Admin"], svg title')).toBeTruthy();
  });

  it('super admin accounts cannot be deleted from the UI', async () => {
    mount();
    await screen.findByText('boss', { selector: 'td' });
    expect(within(rowOf('boss')).getByTitle('Cannot delete super admin users')).toBeDisabled();
    expect(within(rowOf('ravi')).getByTitle('Delete User')).toBeEnabled();
  });

  it('searches by username or mobile', async () => {
    mount();
    await screen.findByText('ravi', { selector: 'td' });
    const box = screen.getByPlaceholderText('Search by username or mobile...');
    fireEvent.change(box, { target: { value: '9000000004' } });
    expect(screen.getByText('boss', { selector: 'td' })).toBeInTheDocument();
    expect(screen.queryByText('ravi', { selector: 'td' })).not.toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'MAN' } });
    expect(screen.getByText('manager', { selector: 'td' })).toBeInTheDocument();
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

  it('a regular admin can only create salespeople', async () => {
    const f = await open();
    const roles = within(fieldByLabel(f, 'Role')).getAllByRole('option').map((o) => o.value);
    expect(roles).toEqual(['salesperson']);
    expect(screen.getByText(/only create salesperson users/i)).toBeInTheDocument();
  });

  it('a super admin can also create admins (and then no shift is asked for)', async () => {
    currentUser = { role: 'admin', isSuperAdmin: true };
    const f = await open();
    expect(within(fieldByLabel(f, 'Role')).getAllByRole('option').map((o) => o.value)).toEqual(['salesperson', 'admin', 'super_admin']);
    expect(fieldByLabel(f, 'Shift Assignment')).toBeInTheDocument();
    fireEvent.change(fieldByLabel(f, 'Role'), { target: { value: 'admin' } });
    expect(within(f).queryByText('Shift Assignment')).not.toBeInTheDocument();
  });

  it('requires an 8+ character password', async () => {
    const f = await open();
    const pw = fieldByLabel(f, 'Password');
    expect(pw).toBeRequired();
    expect(pw).toHaveAttribute('minlength', '8');
  });

  it('registers the user with a numeric shift id, then confirms and reloads', async () => {
    api.post.mockResolvedValue({ data: {} });
    const f = await open();
    fireEvent.change(fieldByLabel(f, 'Username'), { target: { value: 'newbie' } });
    fireEvent.change(fieldByLabel(f, 'Mobile Number'), { target: { value: '9111111111' } });
    fireEvent.change(fieldByLabel(f, 'Password'), { target: { value: 'longenough1' } });
    fireEvent.change(fieldByLabel(f, 'Shift Assignment'), { target: { value: '2' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Create User' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/auth/register', {
      username: 'newbie', mobile: '9111111111', password: 'longenough1', role: 'salesperson', shift_id: 2,
    }));
    expect(await screen.findByText('User created successfully')).toBeInTheDocument();
  });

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

  it('prefills the form, has no password field, and PUTs changes with the Active flag', async () => {
    api.put.mockResolvedValue({ data: {} });
    const f = await open();
    expect(fieldByLabel(f, 'Username')).toHaveValue('ravi');
    expect(fieldByLabel(f, 'Mobile Number')).toHaveValue('9000000001');
    expect(fieldByLabel(f, 'Shift Assignment')).toHaveValue('1');
    expect(within(f).queryByText('Password')).not.toBeInTheDocument();

    fireEvent.change(fieldByLabel(f, 'Shift Assignment'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText('Active Account'));
    fireEvent.click(within(f).getByRole('button', { name: 'Update User' }));

    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/users/2', {
      username: 'ravi', mobile: '9000000001', role: 'salesperson', shift_id: 2, is_active: false,
    }));
    expect(await screen.findByText('User updated successfully')).toBeInTheDocument();
  });

  it('prefills blanks for a missing mobile and shift', async () => {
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

  it('posts the new password for that user and confirms', async () => {
    api.post.mockResolvedValue({ data: {} });
    const f = await open();
    const input = within(f).getByPlaceholderText('Enter new password');
    expect(input).toHaveAttribute('minlength', '8');
    fireEvent.change(input, { target: { value: 'brandnew123' } });
    fireEvent.click(within(f).getByRole('button', { name: /reset password/i }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/users/2/reset-password', { password: 'brandnew123' }));
    expect(await screen.findByText('Password reset successfully')).toBeInTheDocument();
  });

  it('shows the server message on failure', async () => {
    api.post.mockImplementation(() => rejected('You do not have permission to reset this user\'s password', 403));
    const f = await open();
    fireEvent.change(within(f).getByPlaceholderText('Enter new password'), { target: { value: 'brandnew123' } });
    fireEvent.click(within(f).getByRole('button', { name: /reset password/i }));
    expect(await screen.findByText(/permission to reset/)).toBeInTheDocument();
  });

  it('Cancel closes without calling the API', async () => {
    const f = await open();
    fireEvent.click(within(f).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByPlaceholderText('Enter new password')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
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

  it('shows each admin\'s MFA state and a dash for non-admins', async () => {
    api.get.mockImplementation((url) => resolved(url === '/api/users' ? withMfa() : shifts));
    mount();
    await screen.findByText('manager', { selector: 'td' });
    expect(within(rowOf('manager')).getByText('On')).toBeInTheDocument();
    expect(within(rowOf('boss')).getByText('Required')).toBeInTheDocument();
    expect(within(rowOf('ravi')).queryByText(/^(On|Off|Required)$/)).not.toBeInTheDocument();
  });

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
  it('confirms, deletes and reloads', async () => {
    api.delete.mockResolvedValue({ data: {} });
    mount();
    await screen.findByText('ravi', { selector: 'td' });
    fireEvent.click(within(rowOf('ravi')).getByTitle('Delete User'));
    expect(screen.getByText('Are you sure you want to delete user "ravi"?')).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/users/2'));
    expect(await screen.findByText('User deleted successfully')).toBeInTheDocument();
  });

  it('explains why deletion was refused (user has history)', async () => {
    api.delete.mockImplementation(() => rejected("Cannot delete user 'ravi' because they have associated records. Please deactivate the account instead."));
    mount();
    await screen.findByText('ravi', { selector: 'td' });
    fireEvent.click(within(rowOf('ravi')).getByTitle('Delete User'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/Please deactivate the account instead/)).toBeInTheDocument();
  });

  it('cancelling does nothing', async () => {
    mount();
    await screen.findByText('ravi', { selector: 'td' });
    fireEvent.click(within(rowOf('ravi')).getByTitle('Delete User'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.delete).not.toHaveBeenCalled();
  });
});
