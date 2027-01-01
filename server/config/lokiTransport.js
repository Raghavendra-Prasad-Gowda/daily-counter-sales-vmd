'use strict';

/**
 * Optional Grafana Loki transport. Ships request lines (which include masked request and response bodies),
 * runtime stats, audit lines, daily totals, warnings and errors only, not other `info` logs.
 */

const { format } = require('winston');
const LokiTransport = require('winston-loki');

const REQUEST_MESSAGE = 'request';
const RUNTIME_MESSAGE = 'runtime';
const AUDIT_MESSAGE = 'audit';
const DAILY_TOTALS_MESSAGE = 'dailyTotals';
// Symbol, so the label never shows up inside a log line.
const ROUTE_LABEL = Symbol('lokiRouteLabel');
const SHIPPED_MESSAGES = new Set([REQUEST_MESSAGE, RUNTIME_MESSAGE, AUDIT_MESSAGE, DAILY_TOTALS_MESSAGE]);

const onlyShippable = format((info) =>
  info.level === 'error' || info.level === 'warn' || SHIPPED_MESSAGES.has(info.message) ? info : false
);

// Runs after json(): winston-loki sends `info.labels` as stream labels.
const withRouteLabel = format((info) => {
  if (info[ROUTE_LABEL]) info.labels = { route: info[ROUTE_LABEL] };
  return info;
});

/** Returns the transport, or null when Loki is not (fully or validly) configured. */
function buildLokiTransport({ LOKI_URL, LOKI_USER, LOKI_TOKEN, LOKI_ENV, NODE_ENV } = process.env) {
  if (!LOKI_URL || !LOKI_USER || !LOKI_TOKEN) return null;
  // The transport appends the push path itself; accept the URL with or without it.
  const host = LOKI_URL.trim().replace(/\/+$/, '').replace(/\/loki\/api\/v1\/push$/, '');
  if (!/^https?:\/\//.test(host) || !URL.canParse(host)) {
    process.stderr.write('[loki] LOKI_URL is not a valid http(s) URL; log shipping is off.\n');
    return null;
  }

  return new LokiTransport({
    host,
    basicAuth: `${LOKI_USER}:${LOKI_TOKEN}`,
    labels: { app: 'daily-counter-sales-vmd-server', env: LOKI_ENV || NODE_ENV },
    format: format.combine(onlyShippable(), format.json(), withRouteLabel()),
    json: true,
    // Drop a failed batch so an outage cannot grow memory without limit.
    clearOnError: true,
    // index.js owns shutdown; the library's exit hook would compete with it.
    gracefulShutdown: false,
    // Not the logger: that would feed the failure back into this transport.
    onConnectionError: (err) => process.stderr.write(`[loki] ${err.message || 'push failed'}\n`),
  });
}

/**
 * Sends the lines still waiting, then closes the transport. Lines go out in batches, so without this the line that
 * explains a crash would be lost with the process. Never rejects, and never waits longer than `timeoutMs`.
 */
async function closeLokiTransport(transport, timeoutMs = 3000) {
    if (!transport) return;
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); });
    await Promise.race([Promise.resolve(transport.close()).catch(() => {}), timeout]);
    clearTimeout(timer);
}

module.exports = { closeLokiTransport, buildLokiTransport, REQUEST_MESSAGE, RUNTIME_MESSAGE, AUDIT_MESSAGE, DAILY_TOTALS_MESSAGE, ROUTE_LABEL };
