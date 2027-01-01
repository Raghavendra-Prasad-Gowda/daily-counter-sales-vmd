const dotenv = require('dotenv');
dotenv.config();

const logger = require('./config/logger');
// Registered before the app loads, so a crash during start-up is recorded too.
require('./config/crashLogging').logCrashes();
const app = require('./app');
const { startRuntimeStats } = require('./config/runtimeStats');
const prisma = require('./lib/prisma');
const { versionLabel } = require('./utils/version');
const { alertServer } = require('./utils/errorAlerts');
const { startDailyTotals } = require('./services/dailyTotals');

const PORT = process.env.PORT || 5001;

// Graceful shutdown — Render and Docker send SIGTERM before stopping a process.
// Without this, in-flight requests and Prisma connections are killed instantly.
process.on('SIGTERM', async () => {
    logger.info('SIGTERM received — closing database connections and exiting...');
    // Sent before closing: the host may kill the process while connections drain.
    await alertServer('stopped', 'SIGTERM');
    await prisma.$disconnect();
    await logger.flushBeforeExit();
    process.exit(0);
});

app.listen(PORT, async () => {
    startRuntimeStats();
    logger.info(`Server is running on port ${PORT} (${versionLabel()})`);
    void alertServer('started');

    // Seed super admin on startup
    try {
        const { seedSuperAdmin } = require('./scripts/seed-super-admin');
        await seedSuperAdmin();
    } catch (error) {
        logger.warn('⚠️  Warning: Failed to seed super admin:', error.message);
        logger.info('   Server will continue running, but super admin may not be available');
    }

    // Lock any past dates that were missed by the on-demand auto-lock
    // (e.g. days when no one opened the app, or after a server restart gap)
    try {
        const { lockPreviousDates } = require('./scripts/lock-previous-dates');
        await lockPreviousDates();
    } catch (error) {
        logger.warn('⚠️  Warning: Auto-lock on startup failed:', error.message);
        logger.info('   Server will continue running. Opening stock may be missing for some dates.');
    }

    // Close the previous day soon after each 1 AM India time, without waiting for someone to open it.
    // (lockPreviousDates logs its own errors.)
    const { lockPreviousDates } = require('./scripts/lock-previous-dates');
    const { lastCutoff } = require('./services/autoLockService');
    let lockedFor = lastCutoff().day;
    setInterval(() => {
        const { day } = lastCutoff();
        if (day === lockedFor) return;
        lockedFor = day;
        void lockPreviousDates({ triggeredBy: 'daily_timer' });
    }, 5 * 60 * 1000).unref();

    // Today's figures for the Grafana dashboard
    if (logger.shipsToLoki) startDailyTotals();
});
