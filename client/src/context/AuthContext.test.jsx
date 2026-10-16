/**
 * AuthContext tests — session restore, login, logout.
 */
import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeJwt } from '../test/helpers';

const api = { post: vi.fn() };
vi.mock('../api/axios', () => ({ default: api }));

const { AuthProvider, useAuth } = await import('./AuthContext');

let auth;
const Probe = () => {
  auth = useAuth();
  return <div data-testid="user">{auth.user ? auth.user.username : 'anonymous'}</div>;
};
const mount = () => render(<AuthProvider><Probe /></AuthProvider>);

const savedUser = { id: 3, username: 'manager', role: 'admin', isSuperAdmin: false };

beforeEach(() => {
  vi.clearAllMocks();
  auth = null;
});

describe('session restore', () => {
  it('restores a saved user whose token has not expired', async () => {
    localStorage.setItem('token', fakeJwt(3600));
    localStorage.setItem('user', JSON.stringify(savedUser));
    mount();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('manager'));
  });

  it('discards an expired token instead of restoring the session', async () => {
    localStorage.setItem('token', fakeJwt(-60));
    localStorage.setItem('user', JSON.stringify(savedUser));
    mount();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('anonymous'));
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
  });

  it('discards a malformed token', async () => {
    localStorage.setItem('token', 'not-a-jwt');
    localStorage.setItem('user', JSON.stringify(savedUser));
    mount();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('anonymous'));
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('starts logged out when nothing is stored (or only half the session is)', async () => {
    localStorage.setItem('token', fakeJwt(3600));
    mount();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('anonymous'));
  });
});

describe('login', () => {
  it('stores the token and user (without the token inside the user) and returns success', async () => {
    api.post.mockResolvedValue({ data: { accessToken: 'jwt-123', id: 3, username: 'manager', role: 'admin' } });
    mount();
    await waitFor(() => expect(auth).not.toBeNull());

    let result;
    await act(async () => { result = await auth.login('manager', 'pw'); });

    expect(api.post).toHaveBeenCalledWith('/api/auth/login', { username: 'manager', password: 'pw' });
    expect(result).toEqual({ success: true });
    expect(localStorage.getItem('token')).toBe('jwt-123');
    expect(JSON.parse(localStorage.getItem('user'))).toEqual({ id: 3, username: 'manager', role: 'admin' });
    expect(screen.getByTestId('user')).toHaveTextContent('manager');
  });

  it('returns the server message on failure and stores nothing', async () => {
    api.post.mockRejectedValue({ response: { data: { message: 'Invalid username or password' } } });
    mount();
    await waitFor(() => expect(auth).not.toBeNull());

    let result;
    await act(async () => { result = await auth.login('x', 'y'); });
    expect(result).toEqual({ success: false, message: 'Invalid username or password' });
    expect(localStorage.getItem('token')).toBeNull();
    expect(screen.getByTestId('user')).toHaveTextContent('anonymous');
  });

  it('tells the user the server is waking up on a timeout', async () => {
    api.post.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 90000ms exceeded' });
    mount();
    await waitFor(() => expect(auth).not.toBeNull());
    let result;
    await act(async () => { result = await auth.login('x', 'y'); });
    expect(result.message).toMatch(/waking up/i);
  });

  it('also detects a timeout from the message text alone', async () => {
    api.post.mockRejectedValue(new Error('request timeout'));
    mount();
    await waitFor(() => expect(auth).not.toBeNull());
    let result;
    await act(async () => { result = await auth.login('x', 'y'); });
    expect(result.message).toMatch(/waking up/i);
  });

  it('falls back to a generic message when the error has no detail', async () => {
    api.post.mockRejectedValue({});
    mount();
    await waitFor(() => expect(auth).not.toBeNull());
    let result;
    await act(async () => { result = await auth.login('x', 'y'); });
    expect(result).toEqual({ success: false, message: 'Login failed' });
  });
});

describe('logout', () => {
  const startLoggedIn = async () => {
    localStorage.setItem('token', fakeJwt(3600));
    localStorage.setItem('user', JSON.stringify(savedUser));
    mount();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('manager'));
  };

  it('asks the server to clear the cookie, then clears the local session', async () => {
    api.post.mockResolvedValue({});
    await startLoggedIn();
    await act(async () => { await auth.logout(); });
    expect(api.post).toHaveBeenCalledWith('/api/auth/logout');
    expect(localStorage.getItem('token')).toBeNull();
    expect(screen.getByTestId('user')).toHaveTextContent('anonymous');
  });

  it('still clears the local session when the server call fails', async () => {
    api.post.mockRejectedValue(new Error('offline'));
    await startLoggedIn();
    await act(async () => { await auth.logout(); });
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
    expect(screen.getByTestId('user')).toHaveTextContent('anonymous');
  });
});

describe('useAuth outside a provider', () => {
  it('returns null (callers must be wrapped)', () => {
    const Bare = () => <div data-testid="v">{String(useAuth())}</div>;
    render(<Bare />);
    expect(screen.getByTestId('v')).toHaveTextContent('null');
  });
});
