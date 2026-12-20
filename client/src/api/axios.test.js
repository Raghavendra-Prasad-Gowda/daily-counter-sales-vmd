/**
 * axios instance tests — config contract and interceptors.
 *
 * CLAUDE.md contract: 90 s timeout (Render cold starts), shared instance,
 * Bearer token from localStorage, and a forced logout ONLY for an invalid
 * session (401, or 403 "No token provided!") — never for a plain 403 role
 * failure or a server error.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const captured = { options: null, requestOk: null, requestErr: null, responseOk: null, responseErr: null };

vi.mock('axios', () => ({
  default: {
    create: (options) => {
      captured.options = options;
      return {
        interceptors: {
          request: { use: (ok, err) => { captured.requestOk = ok; captured.requestErr = err; } },
          response: { use: (ok, err) => { captured.responseOk = ok; captured.responseErr = err; } },
        },
      };
    },
  },
}));

let originalLocation;

beforeEach(async () => {
  vi.resetModules();
  originalLocation = window.location;
  delete window.location;
  window.location = { href: '/dashboard' };
  await import('./axios');
});

afterEach(() => {
  window.location = originalLocation;
});

describe('instance configuration', () => {
  it('uses a 90 second timeout so Render cold starts do not abort requests', () => {
    expect(captured.options.timeout).toBe(90000);
  });

  it('sends JSON and credentials, and falls back to the local API URL', () => {
    expect(captured.options.headers['Content-Type']).toBe('application/json');
    expect(captured.options.withCredentials).toBe(true);
    expect(captured.options.baseURL).toBe('http://localhost:5001');
  });
});

describe('request interceptor', () => {
  it('adds the bearer token when one is stored', () => {
    localStorage.setItem('token', 'abc.def.ghi');
    const config = captured.requestOk({ headers: {} });
    expect(config.headers.Authorization).toBe('Bearer abc.def.ghi');
  });

  it('adds no Authorization header when logged out', () => {
    const config = captured.requestOk({ headers: {} });
    expect(config.headers.Authorization).toBeUndefined();
  });

  it('passes request errors through as rejections', async () => {
    const err = new Error('bad config');
    await expect(captured.requestErr(err)).rejects.toBe(err);
  });
});

describe('response interceptor', () => {
  const failWith = (status, message) => captured.responseErr({ response: { status, data: { message } } });
  const seedSession = () => { localStorage.setItem('token', 't'); localStorage.setItem('user', '{}'); };

  it('passes successful responses straight through', () => {
    const response = { data: 1 };
    expect(captured.responseOk(response)).toBe(response);
  });

  it('forces logout and redirects on 401', async () => {
    seedSession();
    await expect(failWith(401, 'Unauthorized!')).rejects.toBeTruthy();
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
    expect(window.location.href).toBe('/login');
  });

  it('does NOT redirect on a 401 from an MFA login step (wrong code / expired pending token)', async () => {
    seedSession();
    await expect(captured.responseErr({
      config: { url: '/api/auth/mfa/verify' },
      response: { status: 401, data: { message: 'Invalid authentication code' } },
    })).rejects.toBeTruthy();
    expect(localStorage.getItem('token')).toBe('t');
    expect(window.location.href).toBe('/dashboard');
  });

  it('does NOT reload the login page on a wrong password, so its message stays', async () => {
    await expect(captured.responseErr({
      config: { url: '/api/auth/login' },
      response: { status: 401, data: { message: 'Invalid username or password' } },
    })).rejects.toBeTruthy();
    expect(window.location.href).not.toBe('/login');
  });

  it('forces logout when the token is missing entirely (403 "No token provided!")', async () => {
    seedSession();
    await expect(failWith(403, 'No token provided!')).rejects.toBeTruthy();
    expect(window.location.href).toBe('/login');
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('does NOT log the user out on a role failure (403 "Require Admin Role!")', async () => {
    seedSession();
    await expect(failWith(403, 'Require Admin Role!')).rejects.toBeTruthy();
    expect(localStorage.getItem('token')).toBe('t');
    expect(window.location.href).toBe('/dashboard');
  });

  it.each([400, 404, 409, 500, 503])('does NOT log the user out on a %i', async (status) => {
    seedSession();
    await expect(failWith(status, 'boom')).rejects.toBeTruthy();
    expect(localStorage.getItem('token')).toBe('t');
    expect(window.location.href).toBe('/dashboard');
  });

  it('leaves the session alone on a network error with no response', async () => {
    seedSession();
    const err = new Error('Network Error');
    await expect(captured.responseErr(err)).rejects.toBe(err);
    expect(localStorage.getItem('token')).toBe('t');
  });

  it('always re-throws the original error so callers can show server messages', async () => {
    const err = { response: { status: 422, data: { message: 'Nope' } } };
    await expect(captured.responseErr(err)).rejects.toBe(err);
  });
});
