'use strict';

/** Logs this process's CPU and memory use once a minute, for the Grafana dashboard. */

const logger = require('./logger');
const { RUNTIME_MESSAGE } = require('./lokiTransport');
const { appVersion } = require('../utils/version');

const INTERVAL_MS = 60 * 1000;

/** Which release is running. `builtAtMs` is a number so a dashboard can show it as a date. */
const release = () => ({
  version: appVersion.version,
  commit: appVersion.commit,
  builtAtMs: Date.parse(appVersion.builtAt) || undefined,
});

const toMb = (bytes) => Math.round(bytes / 1024 / 1024);

/** Returns a sampler: each call reports usage since the previous one. */
function createSampler() {
  let lastCpu = process.cpuUsage();
  let lastAt = process.hrtime.bigint();

  return () => {
    const cpu = process.cpuUsage(lastCpu);
    const now = process.hrtime.bigint();
    const elapsedMicros = Number(now - lastAt) / 1000;
    lastCpu = process.cpuUsage();
    lastAt = now;

    const memory = process.memoryUsage();
    return {
      // Percent of one core.
      cpuPercent: Number((((cpu.user + cpu.system) / elapsedMicros) * 100).toFixed(2)),
      rssMb: toMb(memory.rss),
      heapUsedMb: toMb(memory.heapUsed),
    };
  };
}

function startRuntimeStats(intervalMs = INTERVAL_MS) {
  const sample = createSampler();
  // One line per start, so the dashboard can mark restarts and new releases on its graphs.
  logger.info(RUNTIME_MESSAGE, { event: 'started', ...release() });
  // unref: this timer must never keep a stopping process alive.
  return setInterval(() => logger.info(RUNTIME_MESSAGE, { ...sample(), ...release() }), intervalMs).unref();
}

module.exports = { createSampler, startRuntimeStats };
