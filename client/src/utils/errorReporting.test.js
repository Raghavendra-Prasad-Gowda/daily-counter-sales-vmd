import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import api from '../api/axios';
import { startErrorReporting, sendCrashReport } from './errorReporting';

vi.mock('../api/axios', () => ({ default: { post: vi.fn() } }));

let target;
let stop;
beforeEach(() => {
  api.post.mockReset().mockResolvedValue({});
  target = new EventTarget();
  stop = startErrorReporting(target);
});
afterEach(() => stop());

const emit = (type, props) => target.dispatchEvent(Object.assign(new Event(type), props));
const sent = () => api.post.mock.calls.map(([, body]) => body);

describe('startErrorReporting', () => {
  it('reports an uncaught error with page, version and device', () => {
    emit('error', { error: new Error('boom') });
    expect(api.post).toHaveBeenCalledWith('/api/errors/client', expect.objectContaining({
      message: 'Uncaught error: boom',
      stack: expect.stringContaining('boom'),
      page: window.location.pathname,
      version: expect.any(String),
      device: expect.any(String),
    }));
  });

  it('reports an unhandled rejection, also when the reason is not an Error', () => {
    emit('unhandledrejection', { reason: 'nope' });
    expect(sent()[0].message).toBe('Unhandled rejection: nope');
  });

  it('skips failed or cancelled requests and resource load errors', () => {
    emit('unhandledrejection', { reason: Object.assign(new Error('401'), { isAxiosError: true }) });
    emit('unhandledrejection', { reason: Object.assign(new Error('x'), { name: 'CanceledError' }) });
    emit('unhandledrejection', { reason: Object.assign(new Error('x'), { name: 'AbortError' }) });
    emit('error', {});
    expect(api.post).not.toHaveBeenCalled();
  });

  it('reports the same error once and at most ten per page load', () => {
    emit('error', { error: new Error('same') });
    emit('error', { error: new Error('same') });
    expect(api.post).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) emit('error', { error: new Error(`e${i}`) });
    expect(api.post).toHaveBeenCalledTimes(10);
  });

  it('stops listening when removed', () => {
    stop();
    emit('error', { error: new Error('late') });
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('sendCrashReport', () => {
  it('keeps every field within the server limits', () => {
    sendCrashReport({ message: 'm'.repeat(5000), stack: 's'.repeat(9000) });
    expect(sent()[0].message).toHaveLength(2000);
    expect(sent()[0].stack).toHaveLength(5000);
  });

  it('swallows a failed send', async () => {
    api.post.mockRejectedValue(new Error('offline'));
    expect(() => sendCrashReport({})).not.toThrow();
    expect(sent()[0].message).toBe('Unknown error');
    await Promise.resolve();
  });
});
