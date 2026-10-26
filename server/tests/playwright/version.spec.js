'use strict';

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { versionLabel, detectVersion } = require('../../utils/version');

const { test, ctx } = setupSuite({}, { env: { SLACK_WEBHOOK_URL: 'https://hooks.slack.test/T000/B000/XXXX' } });

const RealFetch = global.fetch;
let posts;
test.beforeEach(() => {
    posts = [];
    global.fetch = async (url, init) => {
        posts.push(JSON.parse(init.body));
        return { ok: true, status: 200, text: async () => 'ok' };
    };
});
test.afterEach(() => { global.fetch = RealFetch; });

test.describe('versionLabel', () => {
    test('joins tag and commit', () => {
        expect(versionLabel({ version: '1.4.0', commit: 'a3f9c21' })).toBe('v1.4.0 · a3f9c21');
    });
    test('falls back to the commit alone when untagged', () => {
        expect(versionLabel({ version: null, commit: 'a3f9c21' })).toBe('a3f9c21');
    });
    test('reports unknown when nothing could be detected', () => {
        expect(versionLabel({ version: null, commit: null })).toBe('unknown');
    });
});

test.describe('detectVersion', () => {
    test('falls back to the package.json version when there is no tag', () => {
        const prev = process.env.APP_VERSION;
        delete process.env.APP_VERSION;
        const v = detectVersion();
        if (prev !== undefined) process.env.APP_VERSION = prev;
        expect(v.version).toBeTruthy();
        expect(typeof v.builtAt).toBe('string');
    });
    test('APP_VERSION overrides the tag and strips a leading v', () => {
        const prev = process.env.APP_VERSION;
        process.env.APP_VERSION = 'v2.0.1';
        const v = detectVersion();
        if (prev === undefined) delete process.env.APP_VERSION; else process.env.APP_VERSION = prev;
        expect(v.version).toBe('2.0.1');
    });
});

test.describe('Slack card carries the build', () => {
    test('server-online card shows the build', async () => {
        await require('../../utils/slack').notifySlack('SERVER_STARTED', { env: 'production', build: 'v1.4.0 · a3f9c21' });
        expect(posts).toHaveLength(1);
        expect(JSON.stringify(posts[0])).toContain('v1.4.0 · a3f9c21');
    });
});

test.describe('GET /health', () => {
    test('reports the build identity and nothing secret', async ({ request }) => {
        ctx.mockPrisma.$queryRaw.mockResolvedValue([1]);
        const body = await (await request.get('/health')).json();
        expect(body.status).toBe('healthy');
        expect(body).toHaveProperty('version');
        expect(body).toHaveProperty('commit');
        expect(typeof body.builtAt).toBe('string');
        expect(Object.keys(body).sort()).toEqual(['builtAt', 'commit', 'status', 'uptime', 'version']);
    });
});
