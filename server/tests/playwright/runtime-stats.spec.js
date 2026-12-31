const { test, expect } = require('@playwright/test');
const logger = require('../../config/logger');
const { createSampler, startRuntimeStats } = require('../../config/runtimeStats');

test.describe('runtime stats', () => {
  test('samples CPU and memory', () => {
    const sample = createSampler()();
    expect(sample.cpuPercent).toBeGreaterThanOrEqual(0);
    expect(sample.rssMb).toBeGreaterThan(0);
    expect(sample.heapUsedMb).toBeGreaterThan(0);
  });

  test('logs the release at start, then a runtime line on each interval', async () => {
    const original = logger.info;
    const lines = [];
    logger.info = (message, meta) => lines.push({ message, meta });
    const timer = startRuntimeStats(5);
    try {
      await expect.poll(() => lines.length).toBeGreaterThan(1);
    } finally {
      clearInterval(timer);
      logger.info = original;
    }
    expect(lines[0].message).toBe('runtime');
    expect(lines[0].meta).toMatchObject({ event: 'started' });
    expect(Object.keys(lines[0].meta)).toEqual(['event', 'version', 'commit', 'builtAtMs']);
    expect(Object.keys(lines[1].meta)).toEqual(['cpuPercent', 'rssMb', 'heapUsedMb', 'version', 'commit', 'builtAtMs']);
  });
});
