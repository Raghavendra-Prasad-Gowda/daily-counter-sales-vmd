/**
 * Settings page tests — profile view/edit, role restrictions, password change, layout tab.
 * InventoryForm is stubbed (it has its own suite).
 */
import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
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

beforeEach(() => {
  vi.clearAllMocks();
  currentUser = { role: 'admin', username: 'manager' };
  api.get.mockImplementation(() => resolved(adminProfile));
});
afterEach(() => vi.useRealTimers());

const mount = () => render(<Settings />);

describe('Settings — profile view', () => {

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
});

describe('Settings — edit profile', () => {
  const edit = async () => {
    mount();
    await screen.findByText('manager');
    fireEvent.click(screen.getByRole('button', { name: /edit profile/i }));
    return screen.getByRole('button', { name: /save changes/i }).closest('form');
  };

  it('shows the server message when the update fails', async () => {
    api.put.mockImplementation(() => rejected('Username already exists'));
    const f = await edit();
    fireEvent.click(within(f).getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText('Username already exists')).toBeInTheDocument();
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

  it('states the same minimum length the server enforces (8)', async () => {
    const f = await open();
    expect(screen.getByText('Minimum 8 characters')).toBeInTheDocument();
    expect(fieldByLabel(f, 'New Password')).toHaveAttribute('minlength', '8');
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
