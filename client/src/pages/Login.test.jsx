import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
import { useAuth } from '../context/AuthContext';
import Login from './Login';
import { renderAt } from '../test/helpers';

const login = vi.fn();
const mount = () => renderAt(<Login />, { route: '/login', path: '/login' });
const fill = async (u = 'amy', p = 'secret') => {
    await userEvent.type(screen.getByPlaceholderText('Enter your username'), u);
    await userEvent.type(screen.getByPlaceholderText('Enter your password'), p);
};

beforeEach(() => {
    login.mockReset();
    useAuth.mockReturnValue({ login });
});

describe('Login page', () => {
    it('renders the brand, both fields and the submit button', () => {
        mount();
        expect(screen.getByText('Vikas Milk Dairy')).toBeInTheDocument();
        expect(screen.getByPlaceholderText('Enter your username')).toBeRequired();
        expect(screen.getByPlaceholderText('Enter your password')).toHaveAttribute('type', 'password');
        expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument();
    });

    it('submits credentials and navigates home on success', async () => {
        login.mockResolvedValue({ success: true });
        mount();
        await fill('amy', 'pw123');
        await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
        expect(login).toHaveBeenCalledWith('amy', 'pw123');
        await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/));
    });

    it('can be submitted with Enter', async () => {
        login.mockResolvedValue({ success: true });
        mount();
        await fill('amy', 'pw');
        await userEvent.type(screen.getByPlaceholderText('Enter your password'), '{Enter}');
        expect(login).toHaveBeenCalledTimes(1);
    });

    it('shows the server message on failure, clears the password and refocuses it', async () => {
        login.mockResolvedValue({ success: false, message: 'Invalid username or password' });
        mount();
        await fill('amy', 'wrong');
        await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

        expect(await screen.findByText('Invalid username or password')).toBeInTheDocument();
        expect(screen.getByPlaceholderText('Enter your username')).toHaveValue('amy');
        expect(screen.getByPlaceholderText('Enter your password')).toHaveValue('');
        expect(screen.getByTestId('location')).toHaveTextContent('/login');
        await waitFor(() => expect(screen.getByPlaceholderText('Enter your password')).toHaveFocus());
    });

    it('uses a default message when the failure has none', async () => {
        login.mockResolvedValue({ success: false });
        mount();
        await fill();
        await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
        expect(await screen.findByText(/incorrect credentials/i)).toBeInTheDocument();
    });

    it('clears the error as soon as the user edits a field', async () => {
        login.mockResolvedValue({ success: false, message: 'Nope' });
        mount();
        await fill();
        await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
        await screen.findByText('Nope');
        await userEvent.type(screen.getByPlaceholderText('Enter your password'), 'x');
        expect(screen.queryByText('Nope')).not.toBeInTheDocument();
    });

    it('shows a signing-in loader while waiting, then a cold-start hint after 8s', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        let resolve;
        login.mockReturnValue(new Promise((r) => { resolve = r; }));
        mount();
        await fill();
        await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

        expect(screen.getByText('Signing in…')).toBeInTheDocument();
        await act(async () => { await vi.advanceTimersByTimeAsync(7900); });
        expect(screen.queryByText('Server is waking up…')).not.toBeInTheDocument();
        await act(async () => { await vi.advanceTimersByTimeAsync(200); });
        expect(screen.getByText('Server is waking up…')).toBeInTheDocument();

        await act(async () => { resolve({ success: true }); });
        await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/));
    });

    it('does not crash if unmounted while a login is pending', async () => {
        let resolve;
        login.mockReturnValue(new Promise((r) => { resolve = r; }));
        const { unmount } = mount();
        await fill();
        await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
        unmount();
        await act(async () => { resolve({ success: false, message: 'x' }); });
    });
});
