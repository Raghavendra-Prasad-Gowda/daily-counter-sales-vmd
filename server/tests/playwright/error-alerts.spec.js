'use strict';

/** utils/errorAlerts.js — card content, masking, escaping and flood limits. */

const { test, expect } = require('@playwright/test');
const {
  createErrorAlerter, createCrashAlerter, buildErrorCard, buildServerCard, buildCrashCard, buildRiskCard, buildAge,
  grafanaLink, detailsOf,
} = require('../../utils/errorAlerts');

const base = {
  status: 404, method: 'GET', path: '/api/customers/7/ledger', route: '/api/customers/:id/ledger',
  message: 'Customer not found', ms: 3, time: 'now', who: 'x',
};
const textOf = (card) => JSON.stringify(card);

test('card shows status, route and message, and escapes Slack markup', () => {
  const card = buildErrorCard({ ...base, message: '<!channel> boom' });
  expect(card.text).toContain('404 GET /api/customers/:id/ledger');
  expect(textOf(card)).not.toContain('<!channel>');
});

test('stack is shown for 5xx only, without library frames', () => {
  const stack = 'Error: boom\n    at run (/srv/node_modules/p.js:1:1)\n    at handler (/srv/a.js:1:1)';
  const server = textOf(buildErrorCard({ ...base, status: 500, stack }));
  expect(server).toContain('at handler');
  expect(server).not.toContain('node_modules');
  expect(textOf(buildErrorCard({ ...base, stack }))).not.toContain('at handler');
});

test('a Prisma error shows its cause, not the code excerpt', () => {
  const message = 'Invalid `tx.x.aggregate()` invocation in\n/srv/a.js:1:1\n\n  99 }),\nTransaction expired.';
  const text = textOf(buildErrorCard({ ...base, status: 500, message }));
  expect(text).toContain('Transaction expired.');
  expect(text).not.toContain('99 }),');
});

test('details leave out the query string, mask secrets and group ids and dates', () => {
  const d = detailsOf(
    {
      method: 'POST', originalUrl: '/api/inventory/lock/2026-04-03?x=1',
      body: { username: 'ravi', password: 'hunter2', mobile: '9000000001', code: '987654' },
    },
    { statusCode: 500, locals: { errorMessage: 'db gone', body: { message: 'Internal Server Error' } } },
    5,
  );
  expect(d).toMatchObject({ path: '/api/inventory/lock/2026-04-03', route: '/api/inventory/lock/:date', message: 'db gone', attempted: 'ravi' });
  for (const secret of ['hunter2', '9000000001', '987654']) expect(JSON.stringify(d)).not.toContain(secret);
});

test('long bodies never exceed a Slack section', () => {
  const card = buildErrorCard({ ...base, reqBody: '<'.repeat(2000), resBody: 'n'.repeat(2000) });
  for (const block of card.attachments[0].blocks) expect((block.text?.text ?? '').length).toBeLessThanOrEqual(4100);
  expect(textOf(card)).toContain('Request body');
  expect(textOf(card)).toContain('Response body');
});

test('a repeat of the same failure is not sent again', async () => {
  const sent = [];
  const alert = createErrorAlerter({ send: async (c) => sent.push(c) });
  await alert(base);
  await alert(base);
  await alert({ ...base, status: 403 });
  expect(sent).toHaveLength(2);
});

test('4xx cards are capped per minute, 5xx are not', async () => {
  const sent = [];
  const alert = createErrorAlerter({ send: async (c) => sent.push(c) });
  for (let i = 0; i < 30; i += 1) await alert({ ...base, route: `/a${i}` });
  expect(sent).toHaveLength(20);
  await alert({ ...base, status: 500 });
  expect(sent).toHaveLength(21);
});

test('a failing webhook does not throw', async () => {
  const alert = createErrorAlerter({ send: async () => { throw new Error('down'); } });
  await expect(alert(base)).resolves.toBeUndefined();
  const crash = createCrashAlerter({ send: async () => { throw new Error('down'); } });
  await expect(crash({ message: 'x' })).resolves.toBeUndefined();
});

test('the same crash is sent once, and crash cards are capped per minute', async () => {
  const sent = [];
  const alert = createCrashAlerter({ send: async (c) => sent.push(c) });
  await alert({ message: 'boom', page: '/' });
  await alert({ message: 'boom', page: '/' });
  expect(sent).toHaveLength(1);
  for (let i = 0; i < 20; i += 1) await alert({ message: `m${i}`, page: '/' });
  expect(sent).toHaveLength(10);
});

test('a crash card escapes the public report and names the device', () => {
  const text = textOf(buildCrashCard({ message: '<!channel>', page: '<@U1>', username: '<!here>', stack: '``` <!channel>', device: 'iPad · Safari' }));
  for (const raw of ['<!channel>', '<@U1>', '<!here>']) expect(text).not.toContain(raw);
  expect(text).toContain('iPad · Safari');
  expect(textOf(buildCrashCard({ message: 'x' }))).toContain('unknown');
});

test('server cards say started or stopping, with the signal', () => {
  expect(buildServerCard('started').text).toContain('Server started');
  const stopped = textOf(buildServerCard('stopped', 'SIGTERM'));
  expect(stopped).toContain('Server stopping');
  expect(stopped).toContain('SIGTERM');
});

test('the risk card shows who, what and old to new amounts', () => {
  const text = textOf(buildRiskCard('Customer credit amount changed', {
    user: '<!channel>', role: 'salesperson', customer: 'Hotel Sagar', entryType: 'CREDIT_GIVEN',
    businessDate: '2026-04-03', previousDate: '2026-04-03', oldAmount: 50000, newAmount: 5000,
  }));
  expect(text).toContain('₹50,000 → ₹5,000');
  expect(text).toContain('Hotel Sagar');
  expect(text).not.toContain('<!channel>');
  expect(text).not.toContain('Previous date');
  expect(text).not.toContain('undefined');
});

test('every card is headed with the app name and says which release sent it', () => {
  const { appVersion } = require('../../utils/version');
  for (const card of [buildErrorCard(base), buildServerCard('started'), buildCrashCard({ message: 'x' })]) {
    expect(card.attachments[0].blocks[0]).toMatchObject({ type: 'header', text: { text: '🥛 Daily Counter Sales - VMD' } });
    expect(textOf(card)).toContain(`${appVersion.version} (${appVersion.commit})`);
  }
});

test('the build age counts whole days', () => {
  const now = Date.parse('2026-01-10T12:00:00Z');
  expect(buildAge('2026-01-10T01:00:00Z', now)).toBe(' · built today');
  expect(buildAge('2026-01-09T12:00:00Z', now)).toBe(' · 1 day old');
  expect(buildAge('2026-01-01T12:00:00Z', now)).toBe(' · 9 days old');
  expect(buildAge(undefined, now)).toBe('');
});

test('the Grafana link covers the time around the alert, and only for a web address', () => {
  const [block] = grafanaLink('https://example.grafana.net/d/vmd?orgId=1', 1_000_000_000);
  expect(block.elements[0].text).toContain('https://example.grafana.net/d/vmd?orgId=1&from=999100000&to=1000300000&var-env=');
  expect(grafanaLink(undefined)).toEqual([]);
  expect(grafanaLink('not a url')).toEqual([]);
  expect(grafanaLink('javascript:alert(1)')).toEqual([]);
});
