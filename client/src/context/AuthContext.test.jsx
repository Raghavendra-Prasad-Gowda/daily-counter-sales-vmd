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

describe('MFA', () => {
  const ready = async () => { mount(); await waitFor(() => expect(auth).not.toBeNull()); };

  it('login() reports a paused login without creating a session', async () => {
    api.post.mockResolvedValueOnce({ data: { mfaVerifyRequired: true, mfaToken: 'pending' } });
    await ready();
    let result;
    await act(async () => { result = await auth.login('boss', 'pw'); });
    expect(result).toEqual({ success: false, mfaVerifyRequired: true, mfaToken: 'pending' });
    expect(localStorage.getItem('token')).toBeNull();

    api.post.mockResolvedValueOnce({ data: { mfaSetupRequired: true, mfaToken: 'pending2' } });
    await act(async () => { result = await auth.login('boss', 'pw'); });
    expect(result).toEqual({ success: false, mfaSetupRequired: true, mfaToken: 'pending2' });
  });

  it('verifyMfa() posts the code and starts the session', async () => {
    api.post.mockResolvedValue({ data: { accessToken: 'jwt-9', id: 3, username: 'boss', role: 'admin' } });
    await ready();
    let result;
    await act(async () => { result = await auth.verifyMfa('pending', '123456'); });
    expect(api.post).toHaveBeenCalledWith('/api/auth/mfa/verify', { mfaToken: 'pending', code: '123456' });
    expect(result).toEqual({ success: true });
    expect(localStorage.getItem('token')).toBe('jwt-9');
    expect(screen.getByTestId('user')).toHaveTextContent('boss');
  });

  it('verifyMfa() surfaces the server message on a wrong code', async () => {
    api.post.mockRejectedValue({ response: { data: { message: 'Invalid authentication code' } } });
    await ready();
    let result;
    await act(async () => { result = await auth.verifyMfa('pending', '000000'); });
    expect(result).toEqual({ success: false, message: 'Invalid authentication code' });
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('setupRequiredMfa() returns the QR, or a failure message', async () => {
    api.post.mockResolvedValueOnce({ data: { qrCodeDataUrl: 'data:x', otpauth: 'otpauth://x' } });
    await ready();
    let result;
    await act(async () => { result = await auth.setupRequiredMfa('pending'); });
    expect(api.post).toHaveBeenCalledWith('/api/auth/mfa/setup-required', { mfaToken: 'pending' });
    expect(result).toEqual({ success: true, qrCodeDataUrl: 'data:x', otpauth: 'otpauth://x' });

    api.post.mockRejectedValueOnce({});
    await act(async () => { result = await auth.setupRequiredMfa('pending'); });
    expect(result.success).toBe(false);
    expect(result.message).toMatch(/log in again/i);
  });

  it('confirmRequiredMfa() holds the session back until finishSetup(), and never stores backup codes', async () => {
    const data = { accessToken: 'jwt-7', id: 3, username: 'boss', role: 'admin', backupCodes: ['AAAAA-11111'] };
    api.post.mockResolvedValueOnce({ data });
    await ready();
    let result;
    await act(async () => { result = await auth.confirmRequiredMfa('pending', '123456'); });
    expect(result.success).toBe(true);
    expect(result.backupCodes).toEqual(['AAAAA-11111']);
    expect(localStorage.getItem('token')).toBeNull();

    act(() => auth.finishSetup(result.session));
    expect(localStorage.getItem('token')).toBe('jwt-7');
    expect(JSON.parse(localStorage.getItem('user'))).toEqual({ id: 3, username: 'boss', role: 'admin' });

    api.post.mockRejectedValueOnce({ response: { data: { message: 'Invalid code. Please try again.' } } });
    await act(async () => { result = await auth.confirmRequiredMfa('pending', '000000'); });
    expect(result).toEqual({ success: false, message: 'Invalid code. Please try again.' });
  });
});

describe('logout', () => {
  const startLoggedIn = async () => {
    localStorage.setItem('token', fakeJwt(3600));
    localStorage.setItem('user', JSON.stringify(savedUser));
    mount();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('manager'));
  };

  it('clears the local session, then asks the server to clear the cookie with the old token', async () => {
    api.post.mockResolvedValue({});
    await startLoggedIn();
    const token = localStorage.getItem('token');
    await act(async () => { await auth.logout(); });
    expect(api.post).toHaveBeenCalledWith('/api/auth/logout', null, { headers: { Authorization: `Bearer ${token}` } });
    expect(localStorage.getItem('token')).toBeNull();
    expect(screen.getByTestId('user')).toHaveTextContent('anonymous');
  });

  it('the session is gone before the server answers, so a reload straight after logout stays signed out', async () => {
    let answer;
    api.post.mockImplementation(() => new Promise((r) => { answer = r; }));
    await startLoggedIn();
    let pending;
    act(() => { pending = auth.logout(); });
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('anonymous'));
    await act(async () => { answer({}); await pending; });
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
