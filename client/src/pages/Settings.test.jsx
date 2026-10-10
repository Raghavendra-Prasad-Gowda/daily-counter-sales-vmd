import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
const formProps = vi.hoisted(() => ({ current: null }));
vi.mock('../components/InventoryForm', () => ({
    default: (props) => { formProps.current = props; return <div data-testid="layout-editor" />; },
}));
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import Settings from './Settings';
import { ADMIN, SALESPERSON, fieldByLabel, apiError } from '../test/helpers';

const PROFILE_ADMIN = { id: 1, username: 'boss', mobile: '9999999999', role: 'admin', is_super_admin: false };
const PROFILE_SALES = { id: 2, username: 'amy', mobile: null, role: 'salesperson', is_super_admin: false };

const mount = async (profile = PROFILE_ADMIN) => {
    api.get.mockResolvedValue({ data: profile });
    render(<Settings />);
    await screen.findByText('Profile Information');
    await screen.findByText(profile.username);
};
const tab = (name) => userEvent.click(screen.getByRole('button', { name }));
const form = () => document.querySelector('form');

beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    api.put.mockResolvedValue({}); api.post.mockResolvedValue({});
    useAuth.mockReturnValue({ user: ADMIN });
});

describe('Settings — tabs', () => {
    it('admins see Profile, Password and Counter Layout tabs', async () => {
        await mount();
        expect(screen.getAllByRole('button').map((b) => b.textContent.trim()).filter((t) => ['Profile', 'Password', 'Counter Layout'].includes(t)))
            .toEqual(['Profile', 'Password', 'Counter Layout']);
    });

    it('salespeople do not get the layout tab', async () => {
        useAuth.mockReturnValue({ user: SALESPERSON });
        await mount(PROFILE_SALES);
        expect(screen.queryByRole('button', { name: 'Counter Layout' })).not.toBeInTheDocument();
    });
});

describe('Settings — profile', () => {
    it('loads and displays the profile', async () => {
        await mount();
        expect(api.get).toHaveBeenCalledWith('/api/settings/profile');
        expect(screen.getByText('9999999999')).toBeInTheDocument();
        expect(screen.getByText('Admin')).toBeInTheDocument();
        expect(screen.queryByText('Super Admin')).not.toBeInTheDocument();
    });

    it('flags super admins', async () => {
        await mount({ ...PROFILE_ADMIN, is_super_admin: true });
        expect(screen.getByText('Super Admin')).toBeInTheDocument();
    });

    it('shows "Not set" for a missing mobile number', async () => {
        useAuth.mockReturnValue({ user: SALESPERSON });
        await mount(PROFILE_SALES);
        expect(screen.getByText('Not set')).toBeInTheDocument();
        expect(screen.getByText(/Contact an admin to change your username/)).toBeInTheDocument();
    });

    it('shows an error when the profile cannot be loaded', async () => {
        api.get.mockRejectedValue(new Error('x'));
        render(<Settings />);
        expect(await screen.findByText('Failed to load profile. Please refresh.')).toBeInTheDocument();
    });

    it('admins edit and save username + mobile', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Edit Profile/ }));
        const username = fieldByLabel(form(), 'Username');
        await userEvent.clear(username);
        await userEvent.type(username, 'chief');
        const mobile = screen.getByPlaceholderText('+91 1234567890');
        await userEvent.clear(mobile);
        await userEvent.type(mobile, '8888888888');
        await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

        await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/settings/profile', { username: 'chief', mobile: '8888888888' }));
        expect(await screen.findByText('Profile updated successfully!')).toBeInTheDocument();
        // back to read-only mode with the new values
        expect(screen.getByText('chief')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Edit Profile/ })).toBeInTheDocument();
    });

    it('salespeople cannot edit their username', async () => {
        useAuth.mockReturnValue({ user: SALESPERSON });
        await mount(PROFILE_SALES);
        await userEvent.click(screen.getByRole('button', { name: /Edit Profile/ }));
        expect(within(form()).getByText('(Read-only)')).toBeInTheDocument();
        expect(form().querySelector('input[type="text"]')).toBeDisabled();
        expect(screen.getByPlaceholderText('+91 1234567890')).toBeEnabled();
    });

    it('Cancel discards edits', async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Edit Profile/ }));
        await userEvent.type(form().querySelector('input[type="text"]'), 'XYZ');
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.getByText('boss')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Edit Profile/ }));
        expect(form().querySelector('input[type="text"]')).toHaveValue('boss');
        expect(api.put).not.toHaveBeenCalled();
    });

    it('shows the server error (e.g. duplicate username) and stays in edit mode', async () => {
        api.put.mockRejectedValue(apiError(400, 'Username already exists'));
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Edit Profile/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
        expect(await screen.findByText('Username already exists')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save Changes' })).toBeInTheDocument();
    });

    it('falls back to a generic message', async () => {
        api.put.mockRejectedValue(new Error('x'));
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Edit Profile/ }));
        await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
        expect(await screen.findByText('Failed to update profile')).toBeInTheDocument();
    });
});

describe('Settings — change password', () => {
    const fill = async (current = 'oldpass123', next = 'newpass123', confirm = next) => {
        await tab('Password');
        const f = form();
        await userEvent.type(fieldByLabel(f, 'Current Password').querySelector('input') ?? fieldByLabel(f, 'Current Password'), current);
        await userEvent.type(fieldByLabel(f, 'New Password').querySelector('input') ?? fieldByLabel(f, 'New Password'), next);
        await userEvent.type(fieldByLabel(f, 'Confirm New Password').querySelector('input') ?? fieldByLabel(f, 'Confirm New Password'), confirm);
    };
    const submit = () => userEvent.click(screen.getByRole('button', { name: 'Change Password' }));

    it('posts current and new passwords, then clears the form', async () => {
        await mount();
        await fill();
        await submit();
        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/settings/change-password', { currentPassword: 'oldpass123', newPassword: 'newpass123' }));
        expect(await screen.findByText('Password changed successfully!')).toBeInTheDocument();
        form().querySelectorAll('input').forEach((i) => expect(i).toHaveValue(''));
    });

    it('never sends the confirmation field', async () => {
        await mount();
        await fill();
        await submit();
        await waitFor(() => expect(api.post).toHaveBeenCalled());
        expect(Object.keys(api.post.mock.calls[0][1])).toEqual(['currentPassword', 'newPassword']);
    });

    it('rejects mismatched confirmation without calling the API', async () => {
        await mount();
        await fill('oldpass123', 'newpass123', 'different123');
        await submit();
        expect(await screen.findByText('New passwords do not match')).toBeInTheDocument();
        expect(api.post).not.toHaveBeenCalled();
    });

    it('rejects passwords shorter than the 8-character server minimum', async () => {
        await mount();
        await fill('oldpass123', 'abcdefg', 'abcdefg');
        // jsdom does not enforce minlength, so this exercises the JS guard
        await submit();
        expect(await screen.findByText('Password must be at least 8 characters')).toBeInTheDocument();
        expect(api.post).not.toHaveBeenCalled();
    });

    // Known gap (see audit): the field says "Minimum 6 characters" and uses minLength=6, but the app and the API
    // both require 8. A 6–7 character password passes the browser check and is then rejected by the JS guard.
    it.fails('the hint and the minlength attribute match the real minimum (8)', async () => {
        await mount();
        await tab('Password');
        expect(screen.getByText('Minimum 8 characters')).toBeInTheDocument();
    });

    it('shows the server error (wrong current password)', async () => {
        api.post.mockRejectedValue(apiError(400, 'Current password is incorrect'));
        await mount();
        await fill();
        await submit();
        expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument();
    });

    it('falls back to a generic error', async () => {
        api.post.mockRejectedValue(new Error('x'));
        await mount();
        await fill();
        await submit();
        expect(await screen.findByText('Failed to change password')).toBeInTheDocument();
    });

    it('each field has a show/hide toggle', async () => {
        await mount();
        await tab('Password');
        const inputs = Array.from(form().querySelectorAll('input'));
        expect(inputs.map((i) => i.type)).toEqual(['password', 'password', 'password']);
        const toggles = within(form()).getAllByRole('button').filter((b) => b.type === 'button');
        await userEvent.click(toggles[0]);
        expect(inputs[0].type).toBe('text');
        expect(inputs[1].type).toBe('password');
        await userEvent.click(toggles[0]);
        expect(inputs[0].type).toBe('password');
    });

    it('auto-dismisses the notification after 3 seconds', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
            await mount();
            await fill('oldpass123', 'newpass123', 'nope12345');
            await submit();
            expect(await screen.findByText('New passwords do not match')).toBeInTheDocument();
            await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
            expect(screen.queryByText('New passwords do not match')).not.toBeInTheDocument();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('Settings — counter layout (admin)', () => {
    it('renders the drag-and-drop editor in layout-edit mode', async () => {
        await mount();
        await tab('Counter Layout');
        expect(screen.getByTestId('layout-editor')).toBeInTheDocument();
        expect(formProps.current).toMatchObject({
            enableDragDrop: true, showLayoutSaveButton: true, hideSaveButton: true, readOnly: true, isAggregated: false,
        });
        expect(formProps.current.lockStatus).toEqual({ is_locked: false });
        expect(formProps.current.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('announces a successful layout save', async () => {
        await mount();
        await tab('Counter Layout');
        act(() => formProps.current.onSaveLayout());
        expect(await screen.findByText(/Layout saved successfully/)).toBeInTheDocument();
    });
});
