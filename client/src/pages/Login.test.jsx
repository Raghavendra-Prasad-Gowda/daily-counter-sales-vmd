/**
 * Login page tests — submit, error handling, cold-start hint.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Login from './Login';

const mockLogin = vi.fn();
const mockNavigate = vi.fn();

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ login: mockLogin }) }));
vi.mock('react-router-dom', async (orig) => ({ ...(await orig()), useNavigate: () => mockNavigate }));

const fill = (username, password) => {
  fireEvent.change(screen.getByPlaceholderText('Enter your username'), { target: { value: username } });
  fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: password } });
};
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe('Login — rendering', () => {
  it('shows the brand, both fields and the sign-in button', () => {
    render(<Login />);
    expect(screen.getByText('Vikas Milk Dairy')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter your username')).toBeRequired();
    expect(screen.getByPlaceholderText('Enter your password')).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument();
  });

  it('shows the app version', () => {
    render(<Login />);
    expect(screen.getByTestId('app-version')).toBeInTheDocument();
  });
});

describe('Login — success', () => {
  it('submits the credentials and navigates home', async () => {
    mockLogin.mockResolvedValue({ success: true });
    render(<Login />);
    fill('manager', 'secret123');
    submit();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/'));
    expect(mockLogin).toHaveBeenCalledWith('manager', 'secret123');
  });

  it('shows "Signing in…" while the request is pending', async () => {
    let finish;
    mockLogin.mockReturnValue(new Promise((r) => { finish = r; }));
    render(<Login />);
    fill('manager', 'secret123');
    submit();
    expect(await screen.findByText('Signing in…')).toBeInTheDocument();
    await act(async () => { finish({ success: true }); });
  });
});

describe('Login — failure', () => {
  it('shows the server message, clears the password, keeps the username and refocuses the password', async () => {
    mockLogin.mockResolvedValue({ success: false, message: 'Invalid username or password' });
    render(<Login />);
    fill('manager', 'wrong');
    submit();

    expect(await screen.findByText('Invalid username or password')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter your password')).toHaveValue('');
    expect(screen.getByPlaceholderText('Enter your username')).toHaveValue('manager');
    expect(mockNavigate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByPlaceholderText('Enter your password')).toHaveFocus());
  });

  it('falls back to a generic message when none is provided', async () => {
    mockLogin.mockResolvedValue({ success: false });
    render(<Login />);
    fill('a', 'b');
    submit();
    expect(await screen.findByText(/incorrect credentials/i)).toBeInTheDocument();
  });

  it('clears the error as soon as the user edits either field', async () => {
    mockLogin.mockResolvedValue({ success: false, message: 'Nope' });
    render(<Login />);
    fill('a', 'b');
    submit();
    await screen.findByText('Nope');
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: 'c' } });
    expect(screen.queryByText('Nope')).not.toBeInTheDocument();

    submit();
    await screen.findByText('Nope');
    fireEvent.change(screen.getByPlaceholderText('Enter your username'), { target: { value: 'z' } });
    expect(screen.queryByText('Nope')).not.toBeInTheDocument();
  });

  it('applies the shake animation after a failure and removes it again', async () => {
    mockLogin.mockResolvedValue({ success: false, message: 'Nope' });
    const { container } = render(<Login />);
    fill('a', 'b');
    submit();
    await screen.findByText('Nope');
    expect(container.querySelector('form').style.animation).toMatch(/shake/);
    await waitFor(() => expect(container.querySelector('form').style.animation).toBe(''), { timeout: 2000 });
  });
});

describe('Login — cold start hint', () => {
  it('tells the user the server is waking up after 8 seconds of waiting', async () => {
    vi.useFakeTimers();
    let finish;
    mockLogin.mockReturnValue(new Promise((r) => { finish = r; }));
    render(<Login />);
    fill('a', 'b');
    submit();

    await act(async () => { await vi.advanceTimersByTimeAsync(7999); });
    expect(screen.getByText('Signing in…')).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.getByText('Server is waking up…')).toBeInTheDocument();

    await act(async () => { finish({ success: true }); });
  });

  it('does not leave a pending timer behind when unmounted mid-request', async () => {
    vi.useFakeTimers();
    mockLogin.mockReturnValue(new Promise(() => {}));
    const { unmount } = render(<Login />);
    fill('a', 'b');
    submit();
    unmount();
    expect(() => vi.advanceTimersByTime(10000)).not.toThrow();
  });
});
