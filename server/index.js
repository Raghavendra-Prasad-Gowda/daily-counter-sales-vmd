const dotenv = require('dotenv');
dotenv.config();

const app = require('./app');
const logger = require('./config/logger');
const { startRuntimeStats } = require('./config/runtimeStats');
const prisma = require('./lib/prisma');
const { versionLabel } = require('./utils/version');
const { notifySlack, SLACK_EVENTS } = require('./utils/slack');
const { startDailyTotals } = require('./services/dailyTotals');

const PORT = process.env.PORT || 5001;

// Graceful shutdown — Render and Docker send SIGTERM before stopping a process.
// Without this, in-flight requests and Prisma connections are killed instantly.
process.on('SIGTERM', async () => {
    logger.info('SIGTERM received — closing database connections and exiting...');
    await notifySlack(SLACK_EVENTS.SERVER_SHUTDOWN, { env: process.env.NODE_ENV, signal: 'SIGTERM' });
    await prisma.$disconnect();
    process.exit(0);
});

app.listen(PORT, async () => {
    startRuntimeStats();
    logger.info(`Server is running on port ${PORT} (${versionLabel()})`);
    void notifySlack(SLACK_EVENTS.SERVER_STARTED, { env: process.env.NODE_ENV, build: versionLabel() });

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
