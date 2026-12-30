'use strict';

/**
 * config/requestLog.js and config/lokiTransport.js — the access log line and the optional Loki shipping.
 * Neither is observable through the API.
 */

const { test, expect } = require('@playwright/test');
const express = require('express');
const logger = require('../../config/logger');
const requestLog = require('../../config/requestLog');
const { maskBody, MASK, MAX_LENGTH } = require('../../utils/maskBody');
const { buildLokiTransport } = require('../../config/lokiTransport');

const CONFIG = { LOKI_URL: 'http://127.0.0.1:1', LOKI_USER: '1', LOKI_TOKEN: 't', NODE_ENV: 'test' };

test.describe('request log', () => {
  test('logs method, grouped route and status, without query string, and skips health pings', async () => {
    const lines = [];
    const original = logger.info;
    logger.info = (message, meta) => lines.push({ message, meta });
    const app = express();
    app.use(requestLog);
    app.use((req, res) => res.status(201).end());
    const server = app.listen(0);
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      await fetch(`${base}/health`);
      await fetch(`${base}/`);
      await fetch(`${base}/api/dispatches/45/lock?token=secret`, { method: 'PATCH' });
      await expect.poll(() => lines.length).toBe(1);
    } finally {
      logger.info = original;
      server.close();
    }
    expect(lines[0].message).toBe('request');
    expect(lines[0].meta).toMatchObject({
      method: 'PATCH',
      path: '/api/dispatches/45/lock',
      route: '/api/dispatches/:id/lock',
      status: 201,
    });
    expect(JSON.stringify(lines[0])).not.toContain('secret');
  });
});

test.describe('request log user fields', () => {
  const logged = async (setUp) => {
    const lines = [];
    const original = logger.info;
    logger.info = (message, meta) => lines.push(meta);
    const app = express();
    app.use(requestLog);
    app.use((req, res) => {
      setUp(req, res);
      res.end();
    });
    const server = app.listen(0);
    try {
      await fetch(`http://127.0.0.1:${server.address().port}/api/brands`);
      await expect.poll(() => lines.length).toBe(1);
    } finally {
      logger.info = original;
      server.close();
    }
    return lines[0];
  };

  test('adds no user fields for an anonymous request', async () => {
    const line = await logged(() => {});
    expect(line).not.toHaveProperty('role');
    expect(line).not.toHaveProperty('userId');
    expect(line).not.toHaveProperty('signIn');
  });

  test('adds role and id of the signed-in user', async () => {
    const line = await logged((req) => { req.user = { id: 7, role: 'admin' }; });
    expect(line).toMatchObject({ role: 'admin', userId: 7 });
    expect(line).not.toHaveProperty('signIn');
  });

  test('marks the request that issued a session', async () => {
    const line = await logged((req, res) => { res.locals.signedIn = { id: 3, role: 'salesperson' }; });
    expect(line).toMatchObject({ role: 'salesperson', userId: 3, signIn: true });
  });
});

test.describe('request log bodies', () => {
  test('masks secrets, including nested ones, and keeps the rest', () => {
    const text = maskBody(
      { username: 'a', password: 'p', data: [{ newPin: '1', accessToken: 't', mobile: '9', mfa_backup_codes: ['h'], amount: 5 }] },
      ['code']
    );
    expect(JSON.parse(text)).toEqual({
      username: 'a', password: MASK, data: [{ newPin: MASK, accessToken: MASK, mobile: MASK, mfa_backup_codes: MASK, amount: 5 }],
    });
    expect(maskBody({ code: '123456' }, ['code'])).toBe('{"code":"***"}');
    expect(maskBody({ code: 'DUPLICATE' })).toBe('{"code":"DUPLICATE"}');
  });

  test('omits empty bodies and cuts long ones', () => {
    expect(maskBody(undefined)).toBeUndefined();
    expect(maskBody({})).toBeUndefined();
    expect(maskBody({ note: 'x'.repeat(MAX_LENGTH * 2) })).toHaveLength(MAX_LENGTH + '…[cut]'.length);
  });

  test('logs both bodies of a request', async () => {
    const lines = [];
    const original = logger.info;
    logger.info = (message, meta) => lines.push(meta);
    const app = express();
    app.use(requestLog);
    app.use(express.json());
    app.post('/api/auth/login', (req, res) => res.json({ data: { accessToken: 'secret-token' } }));
    const server = app.listen(0);
    try {
      await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'a', password: 'secret-password' }),
      });
      await expect.poll(() => lines.length).toBe(1);
    } finally {
      logger.info = original;
      server.close();
    }
    expect(lines[0].reqBody).toBe('{"username":"a","password":"***"}');
    expect(lines[0].resBody).toBe('{"data":{"accessToken":"***"}}');
  });
});

test.describe('Loki transport', () => {
  test('is off unless URL, user and token are all set', () => {
    for (const key of ['LOKI_URL', 'LOKI_USER', 'LOKI_TOKEN']) {
      expect(buildLokiTransport({ ...CONFIG, [key]: '' })).toBeNull();
    }
  });

  test('collapses dates in the grouped route', async () => {
    const lines = [];
    const original = logger.info;
    logger.info = (message, meta) => lines.push(meta);
    const app = express();
    app.use(requestLog);
    app.use((req, res) => res.end());
    const server = app.listen(0);
    try {
      await fetch(`http://127.0.0.1:${server.address().port}/api/inventory/lock/shift-lock/2026-03-01/2`);
      await expect.poll(() => lines.length).toBe(1);
    } finally {
      logger.info = original;
      server.close();
    }
    expect(lines[0].route).toBe('/api/inventory/lock/shift-lock/:date/:id');
  });

  test('is off, without throwing, for a malformed URL', () => {
    expect(buildLokiTransport({ ...CONFIG, LOKI_URL: 'logs.example.com' })).toBeNull();
  });

  test('labels the app and environment, and accepts a full push URL', async () => {
    const transport = buildLokiTransport({
      ...CONFIG, LOKI_URL: 'http://127.0.0.1:1/loki/api/v1/push', LOKI_ENV: 'production',
    });
    expect(transport.labels).toEqual({ app: 'daily-counter-sales-vmd-server', env: 'production' });
    expect(transport.batcher.url.pathname).toBe('/loki/api/v1/push');
    await transport.close();
  });

  test('ships request lines, warnings and errors, not other info logs', async () => {
    const transport = buildLokiTransport(CONFIG);
    const passes = (level, message) => Boolean(transport.format.transform({ level, message }, {}));
    expect(passes('info', 'request')).toBe(true);
    expect(passes('warn', 'anything')).toBe(true);
    expect(passes('error', 'anything')).toBe(true);
    expect(passes('info', 'Auto-lock done')).toBe(false);
    await transport.close();
  });
});
