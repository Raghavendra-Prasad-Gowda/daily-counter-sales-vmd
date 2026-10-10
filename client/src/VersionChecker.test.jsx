import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const html = (hash) => `<html><script type="module" src="/assets/index-${hash}.js"></script></html>`;
const respond = (text) => ({ text: async () => text });

/** VersionChecker keeps the first-seen bundle in module state, so load a fresh copy per test. */
const load = async () => (await import('./VersionChecker')).default;

let fetchMock;
beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
    vi.unstubAllGlobals();
});

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

describe('VersionChecker', () => {
    it('stays silent on the first check and when the bundle is unchanged', async () => {
        fetchMock.mockResolvedValue(respond(html('abc123')));
        const VersionChecker = await load();
        const { container } = render(<VersionChecker />);
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0][0]).toMatch(/^\/\?t=\d+$/);
        expect(fetchMock.mock.calls[0][1]).toEqual({ cache: 'no-store' });

        await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000); });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(container).toBeEmptyDOMElement();
    });

    it('announces a new deployment when the bundle hash changes (5-minute poll)', async () => {
        fetchMock.mockResolvedValueOnce(respond(html('old1')));
        fetchMock.mockResolvedValue(respond(html('new2')));
        const VersionChecker = await load();
        render(<VersionChecker />);
        await flush();
        await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000); });
        expect(await screen.findByText('New Update Available!')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Refresh Now/ })).toBeInTheDocument();
    });

    it('re-checks when the tab becomes visible again', async () => {
        fetchMock.mockResolvedValueOnce(respond(html('old1')));
        fetchMock.mockResolvedValue(respond(html('new2')));
        const VersionChecker = await load();
        render(<VersionChecker />);
        await flush();

        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
        expect(await screen.findByText('New Update Available!')).toBeInTheDocument();
    });

    it('ignores visibility changes to hidden', async () => {
        fetchMock.mockResolvedValue(respond(html('old1')));
        const VersionChecker = await load();
        render(<VersionChecker />);
        await flush();
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does not warn when the page has no recognisable bundle (e.g. dev server)', async () => {
        fetchMock.mockResolvedValueOnce(respond(html('old1')));
        fetchMock.mockResolvedValue(respond('<html>no bundle</html>'));
        const VersionChecker = await load();
        const { container } = render(<VersionChecker />);
        await flush();
        await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000); });
        expect(container).toBeEmptyDOMElement();
    });

    it('swallows network failures and keeps polling', async () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        fetchMock.mockRejectedValueOnce(new Error('offline'));
        fetchMock.mockResolvedValue(respond(html('abc')));
        const VersionChecker = await load();
        const { container } = render(<VersionChecker />);
        await flush();
        expect(spy).toHaveBeenCalledWith('Version check failed:', expect.any(Error));
        await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000); });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(container).toBeEmptyDOMElement();
    });

    it('the Refresh button reloads the page', async () => {
        fetchMock.mockResolvedValueOnce(respond(html('old1')));
        fetchMock.mockResolvedValue(respond(html('new2')));
        const reload = vi.fn();
        const original = window.location;
        Object.defineProperty(window, 'location', { value: { reload }, writable: true, configurable: true });
        try {
            const VersionChecker = await load();
            render(<VersionChecker />);
            await flush();
            await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000); });
            await userEvent.click(await screen.findByRole('button', { name: /Refresh Now/ }));
            expect(reload).toHaveBeenCalled();
        } finally {
            Object.defineProperty(window, 'location', { value: original, writable: true, configurable: true });
        }
    });

    it('stops polling after unmount', async () => {
        fetchMock.mockResolvedValue(respond(html('abc')));
        const VersionChecker = await load();
        const { unmount } = render(<VersionChecker />);
        await flush();
        unmount();
        await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60 * 1000); });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
