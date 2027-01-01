const prisma = require('../lib/prisma');

/**
 * Returns a map of { [product_id]: rate } containing the most recent rate
 * effective on or before the given date string (YYYY-MM-DD).
 *
 * Rates are first ordered by the DB query, then re-sorted in memory after
 * normalizing effective_date to midnight. This handles the edge case where
 * multiple rates exist for the same product on the same calendar day but
 * with different timestamps.
 *
 * `include` is passed to Prisma for callers that also need the related product.
 */
const getRatesMapForDate = async (date, { include } = {}) => {
    const targetDate = new Date(date);
    targetDate.setHours(23, 59, 59, 999);

    const allRates = await prisma.rateSheet.findMany({
        where: { effective_date: { lte: targetDate } },
        orderBy: [
            { effective_date: 'desc' },
            { is_current: 'desc' },
            { id: 'desc' }
        ],
        ...(include && { include })
    });

    // Normalize to calendar day before deduplicating so time-of-day noise is removed
    allRates.sort((a, b) => {
        const dateA = new Date(a.effective_date);
        dateA.setHours(0, 0, 0, 0);
        const dateB = new Date(b.effective_date);
        dateB.setHours(0, 0, 0, 0);

        if (dateA.getTime() !== dateB.getTime()) return dateB.getTime() - dateA.getTime();
        if (a.is_current !== b.is_current) return b.is_current ? 1 : -1;
        return b.id - a.id;
    });

    const ratesMap = {};
    allRates.forEach(rate => {
        if (!ratesMap[rate.product_id]) ratesMap[rate.product_id] = rate;
    });

    return ratesMap;
};

module.exports = { getRatesMapForDate };
