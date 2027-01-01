/**
 * VersionChecker — detects a new deployment by comparing the hashed bundle
 * name in index.html. The baseline is module-level state, so every test
 * re-imports a fresh copy of the module.
 */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const html = (hash) => `<html><script type="module" src="/assets/index-${hash}.js"></script></html>`;
let current;

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

async function mount() {
  vi.resetModules();
  const { default: VersionChecker } = await import('./VersionChecker');
  const utils = render(<VersionChecker />);
  await flush();
  return utils;
}

beforeEach(() => {
  vi.useFakeTimers();
  current = html('aaa111');
  vi.stubGlobal('fetch', vi.fn(async () => ({ text: async () => current })));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('VersionChecker', () => {
  it('shows nothing on first load (records the baseline)', async () => {
    const { container } = await mount();
    expect(container).toBeEmptyDOMElement();
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/^\/\?t=\d+/), { cache: 'no-store' });
  });

  it('stays quiet while the bundle hash is unchanged', async () => {
    const { container } = await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000); });
    expect(container).toBeEmptyDOMElement();
  });

  it('prompts to refresh when a new bundle is deployed (5-minute poll)', async () => {
    await mount();
    current = html('bbb222');
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000); });
    expect(screen.getByText('New Update Available!')).toBeInTheDocument();
  });

  it('reads bundle hashes containing "-" and "_"', async () => {
    current = html('a1-B_2');
    await mount();
    current = html('c3_D-4');
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000); });
    expect(screen.getByText('New Update Available!')).toBeInTheDocument();
  });

  it('also re-checks when the tab becomes visible again', async () => {
    await mount();
    current = html('ccc333');
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getByText('New Update Available!')).toBeInTheDocument();
  });

  it('does not check while the tab is hidden', async () => {
    await mount();
    const calls = fetch.mock.calls.length;
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fetch.mock.calls.length).toBe(calls);
  });

  it('Refresh Now reloads the page', async () => {
    const reload = vi.fn();
    const original = window.location;
    delete window.location;
    window.location = { reload };
    await mount();
    current = html('ddd444');
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000); });
    fireEvent.click(screen.getByRole('button', { name: /refresh now/i }));
    expect(reload).toHaveBeenCalled();
    window.location = original;
  });

  it('ignores a response with no recognisable bundle (e.g. an error page)', async () => {
    const { container } = await mount();
    current = '<html>502 Bad Gateway</html>';
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60 * 1000); });
    expect(container).toBeEmptyDOMElement();
  });

  it('survives a failed fetch without crashing or prompting', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetch.mockRejectedValue(new Error('offline'));
    const { container } = await mount();
    expect(container).toBeEmptyDOMElement();
    expect(spy).toHaveBeenCalledWith('Version check failed:', expect.any(Error));
    spy.mockRestore();
  });

  it('stops polling on unmount', async () => {
    const { unmount } = await mount();
    const calls = fetch.mock.calls.length;
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(15 * 60 * 1000); });
    expect(fetch.mock.calls.length).toBe(calls);
  });
});
