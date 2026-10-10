import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import Users from './Users';
import { ADMIN, SUPER_ADMIN, fieldByLabel, apiError } from '../test/helpers';

const SHIFTS = [
    { id: 1, name: 'Morning', login_time: '05:00' },
    { id: 2, name: 'Midday', login_time: '12:00' },
];
const person = (id, extra = {}) => ({
    id, username: `user${id}`, mobile: `900000000${id}`, role: 'salesperson', shift_id: 1,
    shift: SHIFTS[0], is_active: true, is_super_admin: false, created_at: '2026-01-15T10:00:00Z', ...extra,
});
let users;
const modalEl = () => document.querySelector('.fixed.inset-0.z-50 form')?.parentElement;
const rowOf = (name) => screen.getByText(name).closest('tr');
const btn = (row, title) => within(row).getByTitle(title);

const mount = async () => {
    render(<Users />);
    await screen.findByText('User Management');
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    await screen.findByText(users[0].username);
};

beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    users = [
        person(2),
        person(3, { role: 'admin', shift: null, shift_id: null }),
        person(4, { is_active: false, shift: SHIFTS[1], shift_id: 2 }),
        person(5, { role: 'admin', is_super_admin: true, shift: null, shift_id: null }),
    ];
    api.get.mockImplementation(async (url) => {
        if (url === '/api/users') return { data: structuredClone(users) };
        if (url === '/api/shifts') return { data: SHIFTS };
        throw new Error(`unexpected ${url}`);
    });
    api.post.mockResolvedValue({}); api.put.mockResolvedValue({}); api.delete.mockResolvedValue({});
    useAuth.mockReturnValue({ user: ADMIN });
});

describe('Users — list', () => {
    it('shows role, shift, status and created date for each user', async () => {
        await mount();
        const sp = rowOf('user2');
        expect(within(sp).getByText('Salesperson')).toBeInTheDocument();
        expect(within(sp).getByText('Morning (05:00)')).toBeInTheDocument();
        expect(within(sp).getByText('Active')).toBeInTheDocument();
        expect(within(rowOf('user4')).getByText('Inactive')).toBeInTheDocument();
        expect(within(rowOf('user3')).getByText('Admin')).toBeInTheDocument();
        expect(within(rowOf('user3')).getByText('—')).toBeInTheDocument(); // no shift
    });

    it('marks super admins and prevents deleting them', async () => {
        await mount();
        const row = rowOf('user5');
        expect(btn(row, 'Cannot delete super admin users')).toBeDisabled();
        expect(btn(rowOf('user2'), 'Delete User')).toBeEnabled();
    });

    it('filters by username or mobile', async () => {
        await mount();
        const box = screen.getByPlaceholderText('Search by username or mobile...');
        await userEvent.type(box, 'user3');
        expect(screen.queryByText('user2')).not.toBeInTheDocument();
        await userEvent.clear(box);
        await userEvent.type(box, '9000000004');
        expect(screen.getByText('user4')).toBeInTheDocument();
        expect(screen.queryByText('user2')).not.toBeInTheDocument();
    });

    it('paginates 10 per page', async () => {
        users = Array.from({ length: 25 }, (_, i) => person(i + 2));
        await mount();
        expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 1 to 10 of 25 results/);
        await userEvent.click(screen.getByRole('button', { name: /Next/ }));
        await userEvent.click(screen.getByRole('button', { name: /Next/ }));
        expect(screen.getByText(/Showing/).textContent).toMatch(/Showing 21 to 25 of 25 results/);
        expect(screen.getByRole('button', { name: /Next/ })).toBeDisabled();
    });

    it('surfaces the server message when the list cannot be loaded', async () => {
        api.get.mockRejectedValue(apiError(500, 'Boom from server'));
        render(<Users />);
        expect(await screen.findByText('Boom from server')).toBeInTheDocument();
    });

    it('falls back to a generic message and ignores aborts', async () => {
        api.get.mockRejectedValue(new Error('x'));
        const { unmount } = render(<Users />);
        expect(await screen.findByText('Failed to fetch data')).toBeInTheDocument();
        unmount();
        api.get.mockRejectedValue(Object.assign(new Error('x'), { name: 'CanceledError' }));
        render(<Users />);
        await screen.findByText('User Management');
        expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
    });
});

describe('Users — create', () => {
    const open = async () => {
        await mount();
        await userEvent.click(screen.getByRole('button', { name: /Add User/ }));
        return modalEl();
    };

    it('registers a salesperson with an optional shift', async () => {
        const modal = await open();
        expect(within(modal).getByText('Add New User')).toBeInTheDocument();
        await userEvent.type(fieldByLabel(modal, 'Username'), 'newbie');
        await userEvent.type(fieldByLabel(modal, 'Mobile Number'), '9876543210');
        await userEvent.type(fieldByLabel(modal, 'Password'), 'longenough1');
        await userEvent.selectOptions(fieldByLabel(modal, 'Shift Assignment'), '2');
        await userEvent.click(within(modal).getByRole('button', { name: 'Create User' }));

        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/auth/register', {
            username: 'newbie', mobile: '9876543210', password: 'longenough1', role: 'salesperson', shift_id: 2,
        }));
        expect(await screen.findByText('User created successfully')).toBeInTheDocument();
    });

    it('sends shift_id null when no shift is picked', async () => {
        const modal = await open();
        await userEvent.type(fieldByLabel(modal, 'Username'), 'noshift');
        await userEvent.type(fieldByLabel(modal, 'Password'), 'longenough1');
        await userEvent.click(within(modal).getByRole('button', { name: 'Create User' }));
        await waitFor(() => expect(api.post).toHaveBeenCalled());
        expect(api.post.mock.calls[0][1].shift_id).toBeNull();
    });

    it('declares the 8 character password minimum on the field (browser-enforced; the API enforces it too)', async () => {
        const modal = await open();
        expect(fieldByLabel(modal, 'Password')).toHaveAttribute('minlength', '8');
        expect(fieldByLabel(modal, 'Password')).toBeRequired();
    });

    it('regular admins can only create salespeople and are told why', async () => {
        const modal = await open();
        const options = Array.from(fieldByLabel(modal, 'Role').options).map((o) => o.value);
        expect(options).toEqual(['salesperson']);
        expect(within(modal).getByText(/Only super admins can create admin users/)).toBeInTheDocument();
    });

    it('super admins can create admins; the shift picker disappears for admins', async () => {
        useAuth.mockReturnValue({ user: SUPER_ADMIN });
        const modal = await open();
        const role = fieldByLabel(modal, 'Role');
        expect(Array.from(role.options).map((o) => o.value)).toEqual(['salesperson', 'admin']);
        expect(within(modal).getByText(/you can create both admin and salesperson/)).toBeInTheDocument();
        await userEvent.selectOptions(role, 'admin');
        expect(within(modal).queryByText('Shift Assignment')).not.toBeInTheDocument();
    });

    it('shows the server message on failure (e.g. duplicate username)', async () => {
        api.post.mockRejectedValue(apiError(400, 'Username already exists'));
        const modal = await open();
        await userEvent.type(fieldByLabel(modal, 'Username'), 'user2');
        await userEvent.type(fieldByLabel(modal, 'Password'), 'longenough1');
        await userEvent.click(within(modal).getByRole('button', { name: 'Create User' }));
        expect(await screen.findByText('Username already exists')).toBeInTheDocument();
        expect(modalEl()).toBeDefined();
    });

    it('falls back to "Operation failed"', async () => {
        api.post.mockRejectedValue(new Error('x'));
        const modal = await open();
        await userEvent.type(fieldByLabel(modal, 'Username'), 'a');
        await userEvent.type(fieldByLabel(modal, 'Password'), 'longenough1');
        await userEvent.click(within(modal).getByRole('button', { name: 'Create User' }));
        expect(await screen.findByText('Operation failed')).toBeInTheDocument();
    });

    it('the X and Cancel buttons close the modal', async () => {
        const modal = await open();
        await userEvent.click(within(modal).getByRole('button', { name: 'Cancel' }));
        expect(modalEl()).toBeUndefined();
        await userEvent.click(screen.getByRole('button', { name: /Add User/ }));
        await userEvent.click(modalEl().querySelector('button.absolute'));
        expect(modalEl()).toBeUndefined();
    });
});

describe('Users — edit', () => {
    const open = async (name) => {
        await mount();
        await userEvent.click(btn(rowOf(name), 'Edit User'));
        return modalEl();
    };

    it('pre-fills the form and hides the password field', async () => {
        const modal = await open('user4');
        expect(within(modal).getByText('Edit User')).toBeInTheDocument();
        expect(fieldByLabel(modal, 'Username')).toHaveValue('user4');
        expect(fieldByLabel(modal, 'Shift Assignment')).toHaveValue('2');
        expect(within(modal).queryByText('Password')).not.toBeInTheDocument();
        expect(within(modal).getByLabelText('Active Account')).not.toBeChecked();
    });

    it('PUTs the changed fields to the user id and refreshes the list', async () => {
        const modal = await open('user2');
        await userEvent.clear(fieldByLabel(modal, 'Mobile Number'));
        await userEvent.type(fieldByLabel(modal, 'Mobile Number'), '111');
        await userEvent.selectOptions(fieldByLabel(modal, 'Shift Assignment'), '');
        await userEvent.click(within(modal).getByLabelText('Active Account'));
        const before = api.get.mock.calls.length;
        await userEvent.click(within(modal).getByRole('button', { name: 'Update User' }));

        await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/users/2', {
            username: 'user2', mobile: '111', role: 'salesperson', shift_id: null, is_active: false,
        }));
        expect(await screen.findByText('User updated successfully')).toBeInTheDocument();
        expect(api.get.mock.calls.length).toBeGreaterThan(before);
    });

    it('shows the server error', async () => {
        api.put.mockRejectedValue(apiError(403, 'You do not have permission to edit this user'));
        const modal = await open('user2');
        await userEvent.click(within(modal).getByRole('button', { name: 'Update User' }));
        expect(await screen.findByText('You do not have permission to edit this user')).toBeInTheDocument();
    });
});

describe('Users — reset password', () => {
    const open = async (name = 'user2') => {
        await mount();
        await userEvent.click(btn(rowOf(name), 'Reset Password'));
        return modalEl();
    };

    it('posts the new password for that user', async () => {
        const modal = await open('user4');
        const input = within(modal).getByPlaceholderText('Enter new password');
        expect(input).toHaveAttribute('minlength', '8');
        await userEvent.type(input, 'brandnew123');
        await userEvent.click(within(modal).getByRole('button', { name: 'Reset Password' }));
        await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/users/4/reset-password', { password: 'brandnew123' }));
        expect(await screen.findByText('Password reset successfully')).toBeInTheDocument();
        expect(modalEl()).toBeUndefined();
    });

    it('requires a password of at least 8 characters and shows server errors', async () => {
        const modal = await open();
        const input = within(modal).getByPlaceholderText('Enter new password');
        expect(input).toBeRequired();
        expect(input).toHaveAttribute('minlength', '8');

        api.post.mockRejectedValue(apiError(404, 'User not found'));
        await userEvent.type(input, 'longenough99');
        await userEvent.click(within(modal).getByRole('button', { name: 'Reset Password' }));
        expect(await screen.findByText('User not found')).toBeInTheDocument();
    });

    it('does not keep the password around after cancelling', async () => {
        const modal = await open();
        await userEvent.type(within(modal).getByPlaceholderText('Enter new password'), 'secret-secret');
        await userEvent.click(within(modal).getByRole('button', { name: 'Cancel' }));
        await userEvent.click(btn(rowOf('user2'), 'Reset Password'));
        expect(within(modalEl()).getByPlaceholderText('Enter new password')).toHaveValue('');
    });
});

describe('Users — delete', () => {
    const open = async (name = 'user2') => {
        await mount();
        await userEvent.click(btn(rowOf(name), 'Delete User'));
    };

    it('confirms by name, then deletes and refreshes', async () => {
        await open();
        expect(screen.getByText(/delete user "user2"/)).toBeInTheDocument();
        expect(api.delete).not.toHaveBeenCalled();
        await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
        await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/users/2'));
        expect(await screen.findByText('User deleted successfully')).toBeInTheDocument();
    });

    it('shows the server explanation when the user has records', async () => {
        api.delete.mockRejectedValue(apiError(400, "Cannot delete user 'user2' because they have associated records. Please deactivate the account instead."));
        await open();
        await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
        expect(await screen.findByText(/Please deactivate the account instead/)).toBeInTheDocument();
    });

    it('falls back to a generic message; cancel deletes nothing', async () => {
        await open();
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(api.delete).not.toHaveBeenCalled();

        api.delete.mockRejectedValue(new Error('x'));
        await userEvent.click(btn(rowOf('user2'), 'Delete User'));
        await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
        expect(await screen.findByText('Failed to delete user')).toBeInTheDocument();
    });
});
