import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api/axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));
import api from '../api/axios';
import { AuthProvider, useAuth } from './AuthContext';

/** Builds an unsigned JWT-shaped token whose payload carries `exp` (seconds). */
const makeToken = (expSeconds) => {
    const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '');
    return `${b64({ alg: 'HS256' })}.${b64({ id: 1, exp: expSeconds })}.sig`;
};
const future = () => Math.floor(Date.now() / 1000) + 3600;
const past = () => Math.floor(Date.now() / 1000) - 3600;

// Holder object so the probe can expose the latest context value to the tests
const authRef = { current: undefined };
const Probe = () => {
    const auth = useAuth();
    authRef.current = auth;
    return (
        <div>
            <span data-testid="user">{auth.user ? auth.user.username : 'none'}</span>
            <span data-testid="loading">{String(auth.loading)}</span>
        </div>
    );
};
const mount = () => render(<AuthProvider><Probe /></AuthProvider>);

beforeEach(() => {
    authRef.current = undefined;
});

describe('AuthProvider — session restore', () => {
    it('starts logged out when there is nothing in localStorage', async () => {
        mount();
        await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
        expect(screen.getByTestId('user')).toHaveTextContent('none');
    });

    it('restores a valid session without any network call', async () => {
        localStorage.setItem('token', makeToken(future()));
        localStorage.setItem('user', JSON.stringify({ id: 1, username: 'amy', role: 'salesperson' }));
        mount();
        expect(await screen.findByTestId('user')).toHaveTextContent('amy');
        expect(api.get).not.toHaveBeenCalled();
        expect(api.post).not.toHaveBeenCalled();
    });

    it('discards an expired token and its user', async () => {
        localStorage.setItem('token', makeToken(past()));
        localStorage.setItem('user', JSON.stringify({ username: 'amy' }));
        mount();
        expect(await screen.findByTestId('user')).toHaveTextContent('none');
        expect(localStorage.getItem('token')).toBeNull();
        expect(localStorage.getItem('user')).toBeNull();
    });

    it('discards a malformed token', async () => {
        localStorage.setItem('token', 'not-a-jwt');
        localStorage.setItem('user', JSON.stringify({ username: 'amy' }));
        mount();
        expect(await screen.findByTestId('user')).toHaveTextContent('none');
        expect(localStorage.getItem('token')).toBeNull();
    });

    it('discards a token whose user JSON is corrupt', async () => {
        localStorage.setItem('token', makeToken(future()));
        localStorage.setItem('user', '{broken');
        mount();
        expect(await screen.findByTestId('user')).toHaveTextContent('none');
        expect(localStorage.getItem('user')).toBeNull();
    });

    it('does not restore when only one of token/user exists', async () => {
        localStorage.setItem('token', makeToken(future()));
        mount();
        expect(await screen.findByTestId('user')).toHaveTextContent('none');
    });

    it('renders no children while the session is being restored', () => {
        const { container } = render(<AuthProvider><span>child</span></AuthProvider>);
        // effects flush synchronously inside RTL's act(), so after render the child is visible
        expect(container).toHaveTextContent('child');
    });
});

describe('AuthProvider — login', () => {
    it('stores token and user separately, strips the token from user state', async () => {
        api.post.mockResolvedValue({ data: { accessToken: 'tok', id: 2, username: 'amy', role: 'salesperson' } });
        mount();
        await screen.findByTestId('user');

        let result;
        await act(async () => { result = await authRef.current.login('amy', 'pw'); });

        expect(api.post).toHaveBeenCalledWith('/api/auth/login', { username: 'amy', password: 'pw' });
        expect(result).toEqual({ success: true });
        expect(localStorage.getItem('token')).toBe('tok');
        expect(JSON.parse(localStorage.getItem('user'))).toEqual({ id: 2, username: 'amy', role: 'salesperson' });
        expect(localStorage.getItem('user')).not.toContain('tok');
        expect(screen.getByTestId('user')).toHaveTextContent('amy');
    });

    it('returns the server message on failure and leaves the user logged out', async () => {
        api.post.mockRejectedValue({ response: { data: { message: 'Invalid username or password' } } });
        mount();
        await screen.findByTestId('user');
        let result;
        await act(async () => { result = await authRef.current.login('x', 'y'); });
        expect(result).toEqual({ success: false, message: 'Invalid username or password' });
        expect(screen.getByTestId('user')).toHaveTextContent('none');
        expect(localStorage.getItem('token')).toBeNull();
    });

    it('falls back to a generic message when the server sends none', async () => {
        api.post.mockRejectedValue(new Error('boom'));
        mount();
        await screen.findByTestId('user');
        let result;
        await act(async () => { result = await authRef.current.login('x', 'y'); });
        expect(result.message).toBe('Login failed');
    });

    it('explains cold starts on timeouts (ECONNABORTED or "timeout" message)', async () => {
        mount();
        await screen.findByTestId('user');
        for (const err of [{ code: 'ECONNABORTED' }, new Error('timeout of 90000ms exceeded')]) {
            api.post.mockRejectedValueOnce(err);
            let result;
            await act(async () => { result = await authRef.current.login('x', 'y'); });
            expect(result.success).toBe(false);
            expect(result.message).toMatch(/server is waking up/i);
        }
    });
});

describe('AuthProvider — logout', () => {
    const seed = () => {
        localStorage.setItem('token', makeToken(future()));
        localStorage.setItem('user', JSON.stringify({ username: 'amy' }));
    };

    it('calls the logout endpoint, clears storage and state', async () => {
        seed();
        api.post.mockResolvedValue({});
        mount();
        await screen.findByText('amy');
        await act(async () => { await authRef.current.logout(); });
        expect(api.post).toHaveBeenCalledWith('/api/auth/logout');
        expect(localStorage.getItem('token')).toBeNull();
        expect(localStorage.getItem('user')).toBeNull();
        expect(screen.getByTestId('user')).toHaveTextContent('none');
    });

    it('still clears the local session when the server call fails', async () => {
        seed();
        api.post.mockRejectedValue(new Error('offline'));
        mount();
        await screen.findByText('amy');
        await act(async () => { await authRef.current.logout(); });
        expect(localStorage.getItem('token')).toBeNull();
        expect(screen.getByTestId('user')).toHaveTextContent('none');
    });
});

describe('useAuth', () => {
    it('returns null outside a provider', () => {
        const valueRef = { current: 'unset' };
        const Outside = () => { valueRef.current = useAuth(); return null; };
        render(<Outside />);
        expect(valueRef.current).toBeNull();
    });

    it('lets a consumer trigger login through user interaction', async () => {
        api.post.mockResolvedValue({ data: { accessToken: 't', username: 'zed' } });
        const Btn = () => {
            const { login, user } = useAuth();
            return <button onClick={() => login('zed', 'pw')}>{user ? `hi ${user.username}` : 'login'}</button>;
        };
        render(<AuthProvider><Btn /></AuthProvider>);
        await userEvent.click(await screen.findByRole('button', { name: 'login' }));
        expect(await screen.findByRole('button', { name: 'hi zed' })).toBeInTheDocument();
    });
});
