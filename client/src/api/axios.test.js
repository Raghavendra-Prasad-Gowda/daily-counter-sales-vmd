import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import api from './axios';

const requestHandler = () => api.interceptors.request.handlers[0].fulfilled;
const responseRejected = () => api.interceptors.response.handlers[0].rejected;
const responseFulfilled = () => api.interceptors.response.handlers[0].fulfilled;

describe('shared axios instance', () => {
    let originalLocation;
    beforeEach(() => {
        originalLocation = window.location;
        Object.defineProperty(window, 'location', { value: { href: '/current' }, writable: true, configurable: true });
    });
    afterEach(() => {
        Object.defineProperty(window, 'location', { value: originalLocation, writable: true, configurable: true });
    });

    it('is configured for the cold-start tolerant, credentialed JSON API', () => {
        expect(api.defaults.timeout).toBe(90000);
        expect(api.defaults.withCredentials).toBe(true);
        expect(api.defaults.headers['Content-Type']).toBe('application/json');
        expect(api.defaults.baseURL).toBeTruthy();
    });

    describe('request interceptor', () => {
        it('adds the Bearer token from localStorage', () => {
            localStorage.setItem('token', 'abc.def.ghi');
            const config = requestHandler()({ headers: {} });
            expect(config.headers.Authorization).toBe('Bearer abc.def.ghi');
        });

        it('sends no Authorization header when logged out', () => {
            const config = requestHandler()({ headers: {} });
            expect(config.headers.Authorization).toBeUndefined();
        });

        it('rejects request errors untouched', async () => {
            const err = new Error('bad config');
            await expect(api.interceptors.request.handlers[0].rejected(err)).rejects.toBe(err);
        });
    });

    describe('response interceptor', () => {
        beforeEach(() => {
            localStorage.setItem('token', 't');
            localStorage.setItem('user', '{"id":1}');
        });

        it('passes successful responses through', () => {
            const res = { data: 1 };
            expect(responseFulfilled()(res)).toBe(res);
        });

        it('logs out and redirects on 401', async () => {
            const err = { response: { status: 401, data: { message: 'Unauthorized!' } } };
            await expect(responseRejected()(err)).rejects.toBe(err);
            expect(localStorage.getItem('token')).toBeNull();
            expect(localStorage.getItem('user')).toBeNull();
            expect(window.location.href).toBe('/login');
        });

        it('logs out and redirects on 403 "No token provided!"', async () => {
            const err = { response: { status: 403, data: { message: 'No token provided!' } } };
            await expect(responseRejected()(err)).rejects.toBe(err);
            expect(localStorage.getItem('token')).toBeNull();
            expect(window.location.href).toBe('/login');
        });

        it('keeps the session on a plain 403 (valid user, insufficient role)', async () => {
            const err = { response: { status: 403, data: { message: 'Require Admin Role!' } } };
            await expect(responseRejected()(err)).rejects.toBe(err);
            expect(localStorage.getItem('token')).toBe('t');
            expect(window.location.href).toBe('/current');
        });

        it('keeps the session on other errors (400/404/500)', async () => {
            for (const status of [400, 404, 500]) {
                const err = { response: { status, data: { message: 'x' } } };
                await expect(responseRejected()(err)).rejects.toBe(err);
            }
            expect(localStorage.getItem('token')).toBe('t');
        });

        it('keeps the session on network errors without a response', async () => {
            const err = new Error('Network Error');
            await expect(responseRejected()(err)).rejects.toBe(err);
            expect(localStorage.getItem('token')).toBe('t');
        });

        it('tolerates a 403 without a body', async () => {
            const err = { response: { status: 403 } };
            await expect(responseRejected()(err)).rejects.toBe(err);
            expect(localStorage.getItem('token')).toBe('t');
        });
    });
});
