const prisma = require('../lib/prisma');
const logger = require('../config/logger');
const { autoLockDate, lastCutoff } = require('../services/autoLockService');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');

/**
 * Closes every past date that has inventory entries (see services/autoLockService.js).
 * Safe to call multiple times. Runs at server startup and once after each 1 AM India time.
 */
async function lockPreviousDates({ triggeredBy = 'server_startup' } = {}) {
    try {
        logger.info('Auto-lock: checking for unlocked past dates...');

        const inventoryDates = await prisma.dailyInventory.findMany({
            select: { date: true },
            distinct: ['date']
        });
        const cutoff = lastCutoff();
        const lockedDates = [];

        for (const entry of inventoryDates) {
            const date = new Date(entry.date).toISOString().slice(0, 10);
            if (date >= cutoff.day) continue;

            const { changed } = await autoLockDate(date, { triggeredBy });
            if (changed) {
                logger.info(`Auto-lock: locked ${date}`);
                lockedDates.push(date);
            }
        }

        logger.info(`Auto-lock done. Newly locked: ${lockedDates.length}`);

        if (lockedDates.length > 0) {
            await notifySlack(SLACK_EVENTS.AUTO_LOCKED, { dates: lockedDates, count: lockedDates.length });
        }

    } catch (error) {
        logger.error('Auto-lock error:', error);
        if (require.main === module) {
            await prisma.$disconnect();
            process.exit(1);
        }
    }
}

module.exports = { lockPreviousDates };

if (require.main === module) {
    lockPreviousDates();
}
