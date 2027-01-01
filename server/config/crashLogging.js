'use strict';

/**
 * Records why the process is about to die, so the cause reaches Grafana. Node sends an unhandled promise
 * rejection here too (origin 'unhandledRejection'), so both still end the process and the host restarts it.
 */

const logger = require('./logger');

function logCrashes(target = process) {
    let crashing = false;
    target.on('uncaughtException', async (reason, origin) => {
        const err = reason instanceof Error ? reason : new Error(String(reason));
        const kind = origin === 'unhandledRejection' ? 'Unhandled promise rejection' : 'Uncaught exception';
        logger.error(`${kind}: ${err.message}. Crashing.`, { stack: err.stack });
        // A second error during the flush is logged, but must not cut the flush short.
        if (crashing) return;
        crashing = true;
        await logger.flushBeforeExit();
        target.exit(1);
    });
}

module.exports = { logCrashes };
