'use strict';

/**
 * Today's (India) figures for the Grafana dashboard, read from the database with the same rules as the app's own
 * report and credit screens. The dashboard shows the latest logged value and never adds changes up itself, so an edit,
 * a delete or a lost log line cannot leave a wrong total behind.
 */

const prisma = require('../lib/prisma');
const logger = require('../config/logger');
const { DAILY_TOTALS_MESSAGE } = require('../config/lokiTransport');

const INTERVAL_MS = 10 * 60 * 1000;
const AFTER_CHANGE_MS = 2000;

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const money = (value) => Math.round(Number(value || 0) * 100) / 100;

/** One row for the day, then one per shift, category and person. */
async function computeDailyTotals(date = today()) {
    // Required here: both import utils/auditLog, which imports this file.
    const { loadDailySummary, loadDailySummaryBySalesperson } = require('./dailySummaryService');
    const { fetchReportData } = require('../controllers/reports.controller');
    const day = new Date(date);
    const [report, credit, byPerson, shifts, shiftLocks, dayLock, entered] = await Promise.all([
        fetchReportData({ fromDate: date, toDate: date, userRole: 'admin' }),
        loadDailySummary({ date }),
        loadDailySummaryBySalesperson({ date }),
        prisma.shift.findMany({ orderBy: { display_order: 'asc' } }),
        prisma.shiftLock.findMany({ where: { date: day } }),
        prisma.inventoryLock.findUnique({ where: { date: day } }),
        prisma.dailyInventory.findMany({ where: { date: day, is_system_row: false }, select: { created_by: true } })
    ]);

    const lockOf = new Map(shiftLocks.map((lock) => [lock.shift_id, lock]));
    const submitted = shifts.filter((shift) => lockOf.get(shift.id)?.is_locked).length;
    const lastShift = shifts.find((shift) => shift.is_last_shift);
    // Until the last shift counts the night stock, everything received would read as sold.
    const salesFinal = Boolean(lastShift && lockOf.get(lastShift.id)?.is_locked);

    const categories = new Map();
    for (const item of report.items) {
        const row = categories.get(item.category) ?? { salesValue: 0, profit: 0 };
        row.salesValue += salesFinal ? item.total_sales : 0;
        row.profit += salesFinal ? item.total_profit : 0;
        categories.set(item.category, row);
    }

    const enteredBy = new Set(entered.map((row) => row.created_by));
    const rows = [
        {
            kind: 'day',
            salesValue: money(salesFinal ? report.totalAmount : 0),
            profit: money(salesFinal ? report.totalProfit : 0),
            salesFinal: salesFinal ? 1 : 0,
            creditGiven: money(credit.totals.credit_given),
            recovered: money(credit.totals.recovered),
            outstanding: money(credit.total_outstanding),
            advance: money(credit.total_advance),
            submitted,
            notSubmitted: shifts.length - submitted,
            dayLocked: dayLock?.is_locked ? 1 : 0
        },
        ...shifts.map((shift) => ({
            kind: 'shift',
            shift: shift.name,
            submitted: lockOf.get(shift.id)?.is_locked ? 1 : 0,
            creditLocked: lockOf.get(shift.id)?.credit_locked ? 1 : 0
        })),
        ...[...categories].map(([category, row]) => ({
            kind: 'category',
            category,
            salesValue: money(row.salesValue),
            profit: money(row.profit)
        })),
        ...byPerson.columns.map((column) => ({
            kind: 'person',
            person: column.name,
            creditGiven: money(column.credit_given),
            recovered: money(column.recovered),
            ...(column.user_id && { stockEntered: enteredBy.has(column.user_id) ? 1 : 0 })
        }))
    ];
    return rows.map((row) => ({ date, ...row }));
}

let started = false;
let pending = null;
let lastRun = Promise.resolve();
let lastLogged = new Set();

/** Logs every row, or with `onlyChanged` just those that differ from the last run. Never throws. */
async function logDailyTotals({ onlyChanged = false } = {}) {
    try {
        const rows = await computeDailyTotals();
        const previous = lastLogged;
        lastLogged = new Set(rows.map((row) => JSON.stringify(row)));
        for (const row of rows) {
            if (!onlyChanged || !previous.has(JSON.stringify(row))) logger.info(DAILY_TOTALS_MESSAGE, row);
        }
    } catch (err) {
        logger.warn(`Daily totals failed: ${err.message}`);
    }
}

// One run at a time, so an older reading can never be logged after a newer one.
function queueRun(options) {
    lastRun = lastRun.then(() => logDailyTotals(options));
    return lastRun;
}

/** Logs the totals now and then regularly, which also starts a new day and replaces any line that was lost. */
function startDailyTotals(intervalMs = INTERVAL_MS) {
    started = true;
    void queueRun();
    const timer = setInterval(() => void queueRun(), intervalMs).unref(); // unref: must not keep a stopping process alive
    return () => {
        started = false;
        clearInterval(timer);
        clearTimeout(pending);
        pending = null;
    };
}

/** Call after a saved change: refreshes the totals shortly after, once for a burst of changes. */
function refreshDailyTotals(delayMs = AFTER_CHANGE_MS) {
    if (!started || pending) return;
    pending = setTimeout(() => {
        pending = null;
        void queueRun({ onlyChanged: true });
    }, delayMs).unref();
}

module.exports = { computeDailyTotals, logDailyTotals, startDailyTotals, refreshDailyTotals };
