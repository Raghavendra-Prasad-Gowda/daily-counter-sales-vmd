import api from '../api/axios';
import { reportVersion } from './appVersion';
import { describeDevice } from './device';

// Errors thrown outside React rendering (clicks, timers, promises) never reach the ErrorBoundary.
// Report them to the server, which logs them and posts a Slack card.

const MAX_REPORTS_PER_LOAD = 10;

/** Sends one crash report. Never throws: reporting must not cause another error. */
export function sendCrashReport({ message, stack }) {
  api.post('/api/errors/client', {
    message: String(message || 'Unknown error').slice(0, 2000),
    stack: String(stack || '').slice(0, 5000),
    page: String(window.location.pathname || '').slice(0, 300),
    version: reportVersion().slice(0, 100),
    device: describeDevice().slice(0, 60),
  }).catch(() => {});
}

// A failed API call is already alerted by the server, and a cancelled one is not a fault
const isExpected = (error) =>
  Boolean(error?.isAxiosError) || error?.name === 'CanceledError' || error?.name === 'AbortError';

/** Returns a function that removes the listeners. */
export function startErrorReporting(target = window) {
  const sent = new Set();
  const report = (kind, error) => {
    if (isExpected(error)) return;
    const message = `${kind}: ${error?.message || String(error)}`;
    const key = `${window.location.pathname}|${message}`;
    if (sent.has(key) || sent.size >= MAX_REPORTS_PER_LOAD) return;
    sent.add(key);
    sendCrashReport({ message, stack: error?.stack });
  };
  // A script or image that fails to load has no `error` object and is skipped
  const onError = (event) => { if (event.error) report('Uncaught error', event.error); };
  const onRejection = (event) => report('Unhandled rejection', event.reason);
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
