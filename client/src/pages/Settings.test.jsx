/**
 * Settings page tests — profile view/edit, role restrictions, password change, layout tab.
 * InventoryForm is stubbed (it has its own suite).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApi, resolved, rejected, fieldByLabel } from '../test/helpers';

const api = mockApi();
let currentUser;
const formProps = { current: null };
vi.mock('../api/axios', () => ({ default: api }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: currentUser }) }));
vi.mock('../components/InventoryForm', () => ({
  default: (props) => { formProps.current = props; return <div data-testid="inventory-form">layout editor</div>; },
}));

const { default: Settings } = await import('./Settings');

const adminProfile = { id: 1, username: 'manager', mobile: '9000000000', role: 'admin', is_super_admin: false };
const salesProfile = { id: 2, username: 'ravi', mobile: null, role: 'salesperson', is_super_admin: false };

beforeEach(() => {
  vi.clearAllMocks();
  currentUser = { role: 'admin', username: 'manager' };
  api.get.mockImplementation(() => resolved(adminProfile));
});
afterEach(() => vi.useRealTimers());

const mount = () => render(<Settings />);

describe('Settings — profile view', () => {
  it('loads and shows the profile', async () => {
    mount();
    expect(await screen.findByText('manager')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/settings/profile');
    expect(screen.getByText('9000000000')).toBeInTheDocument();
    expect(screen.getByText('Admin')).toBeInTheDocument();
    expect(screen.queryByText('Super Admin')).not.toBeInTheDocument();
  });

  it('shows "Not set" for a missing mobile and the super-admin badge when applicable', async () => {
    api.get.mockImplementation(() => resolved({ ...adminProfile, mobile: null, is_super_admin: true }));
    mount();
    expect(await screen.findByText('Not set')).toBeInTheDocument();
    expect(screen.getByText('Super Admin')).toBeInTheDocument();
  });

  it('shows an error when the profile cannot be loaded', async () => {
    api.get.mockImplementation(() => rejected('x', 500));
    mount();
    expect(await screen.findByText('Failed to load profile. Please refresh.')).toBeInTheDocument();
  });

  it('tells salespeople they cannot change their username', async () => {
    currentUser = { role: 'salesperson' };
    api.get.mockImplementation(() => resolved(salesProfile));
    mount();
    expect(await screen.findByText(/Contact an admin to change your username/)).toBeInTheDocument();
    expect(screen.getByText('Salesperson')).toBeInTheDocument();
  });
});

describe('Settings — edit profile', () => {
  const edit = async () => {
    mount();
    await screen.findByText('manager');
    fireEvent.click(screen.getByRole('button', { name: /edit profile/i }));
    return screen.getByRole('button', { name: /save changes/i }).closest('form');
  };

  it('saves a new username and mobile and shows the new values', async () => {
    api.put.mockResolvedValue({ data: {} });
    const f = await edit();
    expect(fieldByLabel(f, 'Username')).toHaveValue('manager');
    fireEvent.change(fieldByLabel(f, 'Username'), { target: { value: 'manager2' } });
    fireEvent.change(fieldByLabel(f, 'Mobile Number'), { target: { value: '9111111111' } });
    fireEvent.click(within(f).getByRole('button', { name: /save changes/i }));

    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/settings/profile', { username: 'manager2', mobile: '9111111111' }));
    expect(await screen.findByText('Profile updated successfully!')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save changes/i })).not.toBeInTheDocument();
  });

  it('Cancel discards edits', async () => {
    const f = await edit();
    fireEvent.change(fieldByLabel(f, 'Username'), { target: { value: 'changed' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Cancel' }));
    expect(api.put).not.toHaveBeenCalled();
    expect(screen.getByText('manager')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /edit profile/i }));
    expect(fieldByLabel(screen.getByRole('button', { name: /save changes/i }).closest('form'), 'Username')).toHaveValue('manager');
  });

  it('shows the server message when the update fails', async () => {
    api.put.mockImplementation(() => rejected('Username already exists'));
    const f = await edit();
    fireEvent.click(within(f).getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText('Username already exists')).toBeInTheDocument();
  });

  it('a salesperson\'s username field is read-only', async () => {
    currentUser = { role: 'salesperson' };
    api.get.mockImplementation(() => resolved(salesProfile));
    mount();
    await screen.findByText('ravi');
    fireEvent.click(screen.getByRole('button', { name: /edit profile/i }));
    const f = screen.getByRole('button', { name: /save changes/i }).closest('form');
    expect(fieldByLabel(f, 'Username')).toBeDisabled();
    expect(within(f).getByText('(Read-only)')).toBeInTheDocument();
    expect(fieldByLabel(f, 'Mobile Number')).toBeEnabled();
  });

  it('clears the success notice after 3 seconds', async () => {
    api.put.mockResolvedValue({ data: {} });
    const f = await edit();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(within(f).getByRole('button', { name: /save changes/i }));
    await vi.waitFor(() => expect(screen.getByText('Profile updated successfully!')).toBeInTheDocument());
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(screen.queryByText('Profile updated successfully!')).not.toBeInTheDocument();
  });
});

describe('Settings — change password', () => {
  const open = async () => {
    mount();
    await screen.findByText('manager');
    fireEvent.click(screen.getByRole('button', { name: /^password$/i }));
    return screen.getByRole('button', { name: /change password/i }).closest('form');
  };
  const fillIn = (f, cur, next, confirm) => {
    fireEvent.change(fieldByLabel(f, 'Current Password'), { target: { value: cur } });
    fireEvent.change(fieldByLabel(f, 'New Password'), { target: { value: next } });
    fireEvent.change(fieldByLabel(f, 'Confirm New Password'), { target: { value: confirm } });
  };

  it('states the same minimum length the server enforces (8)', async () => {
    const f = await open();
    expect(screen.getByText('Minimum 8 characters')).toBeInTheDocument();
    expect(fieldByLabel(f, 'New Password')).toHaveAttribute('minlength', '8');
  });

  it('blocks mismatched confirmation without calling the API', async () => {
    const f = await open();
    fillIn(f, 'oldpass123', 'newpass1234', 'different123');
    fireEvent.submit(f);
    expect(await screen.findByText('New passwords do not match')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('blocks a too-short password without calling the API', async () => {
    const f = await open();
    fillIn(f, 'oldpass123', 'short7!', 'short7!');
    fireEvent.submit(f); // bypass the browser's own minlength check
    expect(await screen.findByText('Password must be at least 8 characters')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('changes the password, confirms and clears the fields', async () => {
    api.post.mockResolvedValue({ data: {} });
    const f = await open();
    fillIn(f, 'oldpass123', 'newpass1234', 'newpass1234');
    fireEvent.click(within(f).getByRole('button', { name: /change password/i }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/settings/change-password', { currentPassword: 'oldpass123', newPassword: 'newpass1234' }));
    expect(await screen.findByText('Password changed successfully!')).toBeInTheDocument();
    expect(fieldByLabel(f, 'Current Password')).toHaveValue('');
    expect(fieldByLabel(f, 'New Password')).toHaveValue('');
  });

  it('shows the server message for a wrong current password and keeps what was typed', async () => {
    api.post.mockImplementation(() => rejected('Current password is incorrect'));
    const f = await open();
    fillIn(f, 'wrongold', 'newpass1234', 'newpass1234');
    fireEvent.click(within(f).getByRole('button', { name: /change password/i }));
    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument();
    expect(fieldByLabel(f, 'New Password')).toHaveValue('newpass1234');
  });

  it('each field has a show/hide toggle', async () => {
    const f = await open();
    const input = fieldByLabel(f, 'Current Password');
    expect(input).toHaveAttribute('type', 'password');
    fireEvent.click(input.parentElement.querySelector('button'));
    expect(input).toHaveAttribute('type', 'text');
    fireEvent.click(input.parentElement.querySelector('button'));
    expect(input).toHaveAttribute('type', 'password');
    const confirm = fieldByLabel(f, 'Confirm New Password');
    fireEvent.click(confirm.parentElement.querySelector('button'));
    expect(confirm).toHaveAttribute('type', 'text');
  });
});

describe('Settings — counter layout tab', () => {
  it('is offered to admins only', async () => {
    mount();
    await screen.findByText('manager');
    expect(screen.getByRole('button', { name: /counter layout/i })).toBeInTheDocument();
  });

  it('is not offered to salespeople', async () => {
    currentUser = { role: 'salesperson' };
    api.get.mockImplementation(() => resolved(salesProfile));
    mount();
    await screen.findByText('ravi');
    expect(screen.queryByRole('button', { name: /counter layout/i })).not.toBeInTheDocument();
  });

  it('renders the layout editor for today\'s India date, in drag-and-drop mode', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-02T20:00:00Z')); // already 3 April in India, still 2 April in UTC
    mount();
    await screen.findByText('manager');
    fireEvent.click(screen.getByRole('button', { name: /counter layout/i }));
    expect(screen.getByTestId('inventory-form')).toBeInTheDocument();
    expect(formProps.current).toMatchObject({ date: '2026-04-03', enableDragDrop: true, readOnly: true, showLayoutSaveButton: true, hideSaveButton: true });
  });

  it('shows a confirmation when the layout is saved', async () => {
    mount();
    await screen.findByText('manager');
    fireEvent.click(screen.getByRole('button', { name: /counter layout/i }));
    formProps.current.onSaveLayout();
    expect(await screen.findByText(/Layout saved successfully/)).toBeInTheDocument();
  });
});


describe('Settings — Security (MFA) tab', () => {
  it('is shown to super admins only and renders the MFA panel', async () => {
    currentUser = { role: 'admin', username: 'boss', isSuperAdmin: true };
    api.get.mockImplementation((url) => resolved(url === '/api/mfa/status' ? { mfaEnabled: false } : adminProfile));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /Security/ }));
    expect(await screen.findByRole('button', { name: 'Enable MFA' })).toBeInTheDocument();
  });

  it('is hidden from regular admins and salespersons', async () => {
    mount();
    await screen.findByText('manager');
    expect(screen.queryByRole('button', { name: /Security/ })).not.toBeInTheDocument();
  });

  it('surfaces notifications raised by the MFA panel', async () => {
    currentUser = { role: 'admin', username: 'boss', isSuperAdmin: true };
    api.get.mockImplementation((url) => (url === '/api/mfa/status' ? rejected('x', 500) : resolved(adminProfile)));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /Security/ }));
    expect(await screen.findByText('Failed to load MFA status')).toBeInTheDocument();
  });
});
