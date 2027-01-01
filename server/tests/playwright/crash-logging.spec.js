const { test, expect } = require('@playwright/test');
const { EventEmitter } = require('events');
const { spawnSync } = require('child_process');
const path = require('path');
const logger = require('../../config/logger');
const { logCrashes } = require('../../config/crashLogging');
const { closeLokiTransport } = require('../../config/lokiTransport');

test.describe('crash logging', () => {
    const original = { error: logger.error, flush: logger.flushBeforeExit };
    let lines;
    let order;
    let target;

    test.beforeEach(() => {
        lines = [];
        order = [];
        logger.error = (message, meta) => lines.push({ message, meta });
        logger.flushBeforeExit = async () => { order.push('flush'); };
        target = new EventEmitter();
        target.exit = (code) => order.push(`exit ${code}`);
        logCrashes(target);
    });

    test.afterEach(() => {
        logger.error = original.error;
        logger.flushBeforeExit = original.flush;
    });

    test('logs the cause, flushes, then exits with 1', async () => {
        target.emit('uncaughtException', new Error('boom'), 'uncaughtException');
        await expect.poll(() => order).toEqual(['flush', 'exit 1']);
        expect(lines[0].message).toBe('Uncaught exception: boom. Crashing.');
        expect(lines[0].meta.stack).toContain('Error: boom');
    });

    test('names an unhandled rejection, even one that is not an Error', async () => {
        target.emit('uncaughtException', 'lost', 'unhandledRejection');
        await expect.poll(() => order).toEqual(['flush', 'exit 1']);
        expect(lines[0].message).toBe('Unhandled promise rejection: lost. Crashing.');
    });

    test('a second error while crashing is logged and exits only once', async () => {
        target.emit('uncaughtException', new Error('first'));
        target.emit('uncaughtException', new Error('second'));
        await expect.poll(() => order).toEqual(['flush', 'exit 1']);
        expect(lines).toHaveLength(2);
    });

    test('a real process still dies with code 1 on an unhandled rejection', () => {
        const script = "require('./config/crashLogging').logCrashes(); Promise.reject(new Error('real'));" +
            ' setInterval(() => {}, 1000);';
        const result = spawnSync(process.execPath, ['-e', script], {
            cwd: path.join(__dirname, '../..'),
            env: { ...process.env, LOKI_URL: '' },
            encoding: 'utf8',
            timeout: 10000
        });
        expect(result.status).toBe(1);
        expect(result.stdout).toContain('Unhandled promise rejection: real');
    });

    test('closing the Loki transport never rejects or hangs', async () => {
        let closed = false;
        await closeLokiTransport({ close: async () => { closed = true; } });
        expect(closed).toBe(true);
        await closeLokiTransport(null);
        await closeLokiTransport({ close: () => Promise.reject(new Error('down')) });
        await closeLokiTransport({ close: () => new Promise(() => {}) }, 50);
    });
});
