const prisma = require('../lib/prisma');
const { getIndiaDate } = require('./indiaDate');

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

/** True for a rate that takes effect after today in India. */
const isScheduled = (effectiveDate) => new Date(effectiveDate).toISOString().slice(0, 10) > getIndiaDate();

/** Midnight UTC after today in India: rate days before it are in force, the rest are scheduled. */
const startOfTomorrow = () => new Date(new Date(getIndiaDate()).getTime() + 24 * 60 * 60 * 1000);

/**
 * The rate sheet from the `is_current` rows: for each product the row in force today (the latest effective
 * one), plus any scheduled for a later date. A scheduled row does not replace today's price until its day.
 */
const toRateSheet = (rows) => {
    const inForce = new Map();
    const newer = (a, b) => (new Date(a.effective_date) - new Date(b.effective_date) || a.id - b.id) > 0;
    rows.filter((r) => !isScheduled(r.effective_date)).forEach((r) => {
        const held = inForce.get(r.product_id);
        if (!held || newer(r, held)) inForce.set(r.product_id, r);
    });
    return rows
        .filter((r) => isScheduled(r.effective_date) || inForce.get(r.product_id) === r)
        .map((r) => ({ ...r, is_scheduled: isScheduled(r.effective_date) }));
};

module.exports = { getRatesMapForDate, isScheduled, startOfTomorrow, toRateSheet };
