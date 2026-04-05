const logger = require('../config/logger');
const prisma = require('../lib/prisma');
const { getRatesMapForDate } = require('./ratesHelper');
const { calculateInventoryStats } = require('./calculations');

const WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL;

const SLACK_EVENTS = {
    SHIFT_FINALIZED: 'SHIFT_FINALIZED',
    LAST_SHIFT_FINALIZED: 'LAST_SHIFT_FINALIZED',
    DAY_LOCKED: 'DAY_LOCKED',
    DAY_UNLOCKED: 'DAY_UNLOCKED',
    AUTO_LOCKED: 'AUTO_LOCKED',
    SHIFT_UNLOCKED: 'SHIFT_UNLOCKED',
    FAILED_LOGIN: 'FAILED_LOGIN',
    SERVER_ERROR: 'SERVER_ERROR',
    SERVER_STARTED: 'SERVER_STARTED',
    USER_REGISTERED: 'USER_REGISTERED',
};

// Format "YYYY-MM-DD" → "Saturday, 5 Apr 2026"
function formatDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-IN', {
        weekday: 'long', day: 'numeric', month: 'short', year: 'numeric',
        timeZone: 'Asia/Kolkata'
    });
}

// Format number as Indian Rupee (₹20,79,082)
function formatINR(amount) {
    return '\u20B9' + Math.round(amount).toLocaleString('en-IN');
}

/**
 * Computes total sales, profit, units sold and top-3 products for a day.
 * Only uses last-shift users' night_stock to avoid double-counting hand-offs.
 */
async function buildDaySummary(date) {
    const inventoryDate = new Date(date);

    const lastShift = await prisma.shift.findFirst({ where: { is_last_shift: true } });
    let lastShiftUserIds = null;
    if (lastShift) {
        const users = await prisma.user.findMany({
            where: { shift_id: lastShift.id },
            select: { id: true }
        });
        if (users.length > 0) lastShiftUserIds = new Set(users.map(u => u.id));
    }

    const rows = await prisma.dailyInventory.findMany({
        where: { date: inventoryDate, is_system_row: false, product: { is_active: true } },
        include: { product: { select: { id: true, name: true, unit: true } } }
    });

    const systemRows = await prisma.dailyInventory.findMany({
        where: { date: inventoryDate, is_system_row: true },
        select: { product_id: true, opening_stock: true }
    });
    const openingMap = {};
    systemRows.forEach(r => {
        openingMap[r.product_id] = r.opening_stock !== null ? parseFloat(r.opening_stock) : 0;
    });

    const aggregated = {};
    for (const row of rows) {
        const pid = row.product_id;
        if (!aggregated[pid]) {
            aggregated[pid] = {
                name: row.product?.name || `Product ${pid}`,
                opening_stock: openingMap[pid] ?? 0,
                stock_5am: 0,
                stock_12pm: 0,
                stock_3pm: 0,
                route_return: 0,
                night_stock: 0
            };
        }
        const agg = aggregated[pid];
        agg.stock_5am += parseFloat(row.stock_5am || 0);
        agg.stock_12pm += parseFloat(row.stock_12pm || 0);
        agg.stock_3pm += parseFloat(row.stock_3pm || 0);
        agg.route_return += parseFloat(row.route_return || 0);
        // Only use last-shift night_stock to avoid double-counting
        if (!lastShiftUserIds || lastShiftUserIds.has(row.created_by)) {
            agg.night_stock += parseFloat(row.night_stock || 0);
        }
    }

    const ratesMap = await getRatesMapForDate(date);

    let totalSales = 0;
    let totalProfit = 0;
    let totalUnits = 0;
    const productStats = [];

    for (const [pid, agg] of Object.entries(aggregated)) {
        const rate = ratesMap[pid];
        if (!rate) continue;
        const selling = parseFloat(rate.selling_price);
        const purchase = parseFloat(rate.purchase_price);
        const stats = calculateInventoryStats(agg, selling, purchase);
        totalSales += stats.totalSales;
        totalProfit += stats.totalProfit;
        totalUnits += stats.soldQty;
        if (stats.soldQty > 0) {
            productStats.push({ name: agg.name, soldQty: stats.soldQty, totalSales: stats.totalSales });
        }
    }

    productStats.sort((a, b) => b.totalSales - a.totalSales);
    return { totalSales, totalProfit, totalUnits, top3: productStats.slice(0, 3) };
}

/**
 * Enriches rawData with DB lookups needed for card building.
 * Keeps controller call-sites lean — they only pass IDs.
 */
async function enrichData(event, rawData) {
    const data = { ...rawData };

    // Resolve username for events that carry a userId
    if (data.userId) {
        const u = await prisma.user.findUnique({
            where: { id: data.userId },
            select: { username: true }
        });
        data.username = u?.username || `User #${data.userId}`;
    }

    // Resolve registeredBy username for USER_REGISTERED
    if (data.registeredById) {
        const u = await prisma.user.findUnique({
            where: { id: data.registeredById },
            select: { username: true }
        });
        data.registeredBy = u?.username || `User #${data.registeredById}`;
    }

    // Resolve shift name for SHIFT_UNLOCKED / USER_REGISTERED
    if (data.shiftId) {
        const s = await prisma.shift.findUnique({
            where: { id: data.shiftId },
            select: { name: true }
        });
        data.shiftName = s?.name || `Shift #${data.shiftId}`;
    }

    // Compute daily summary for last-shift finalization
    if (event === SLACK_EVENTS.LAST_SHIFT_FINALIZED) {
        data.summary = await buildDaySummary(data.date);
    }

    return data;
}

function buildCard(event, data) {
    switch (event) {
        case SLACK_EVENTS.SHIFT_FINALIZED:
            return {
                text: `Shift Finalized \u2014 ${data.shiftName}`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*\u2705 Shift Finalized \u2014 ${data.shiftName}*` } },
                    {
                        type: 'section',
                        fields: [
                            { type: 'mrkdwn', text: `*\uD83D\uDCC5 Date*\n${formatDate(data.date)}` },
                            { type: 'mrkdwn', text: `*\uD83D\uDC64 By*\n${data.username}` },
                            { type: 'mrkdwn', text: `*\uD83D\uDCE6 Products*\n${data.productsCount}` }
                        ]
                    }
                ]
            };

        case SLACK_EVENTS.LAST_SHIFT_FINALIZED: {
            const s = data.summary || {};
            const top3Lines = (s.top3 || [])
                .map(p => `\u2022 ${p.name} \u2014 ${Math.round(p.soldQty)} units \u2014 ${formatINR(p.totalSales)}`)
                .join('\n');
            return {
                text: `Day Complete \u2014 ${formatDate(data.date)}`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*\uD83C\uDFC1 Day Complete \u2014 ${formatDate(data.date)}*` } },
                    {
                        type: 'section',
                        fields: [
                            { type: 'mrkdwn', text: `*\uD83D\uDCB0 Total Sales*\n${formatINR(s.totalSales || 0)}` },
                            { type: 'mrkdwn', text: `*\uD83D\uDCC8 Total Profit*\n${formatINR(s.totalProfit || 0)}` },
                            { type: 'mrkdwn', text: `*\uD83D\uDCE6 Units Sold*\n${Math.round(s.totalUnits || 0).toLocaleString('en-IN')}` }
                        ]
                    },
                    ...(top3Lines ? [{ type: 'section', text: { type: 'mrkdwn', text: `*\uD83C\uDFC6 Top Products*\n${top3Lines}` } }] : []),
                    { type: 'context', elements: [{ type: 'mrkdwn', text: `${data.shiftName} finalized by ${data.username}` }] }
                ]
            };
        }

        case SLACK_EVENTS.DAY_LOCKED: {
            const nextDate = new Date(data.date + 'T00:00:00');
            nextDate.setDate(nextDate.getDate() + 1);
            const nextDateStr = nextDate.toISOString().split('T')[0];
            return {
                text: `Day Locked \u2014 ${formatDate(data.date)}`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*\uD83D\uDD12 Day Locked \u2014 ${formatDate(data.date)}*` } },
                    {
                        type: 'section',
                        fields: [
                            { type: 'mrkdwn', text: `*\uD83D\uDC64 Locked by*\n${data.username}` },
                            { type: 'mrkdwn', text: `*\u2705 Opening stock propagated to*\n${formatDate(nextDateStr)}` }
                        ]
                    }
                ]
            };
        }

        case SLACK_EVENTS.DAY_UNLOCKED:
            return {
                text: `Day Unlocked \u2014 ${formatDate(data.date)}`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*\uD83D\uDD13 Day Unlocked \u2014 ${formatDate(data.date)}*` } },
                    {
                        type: 'section',
                        fields: [
                            { type: 'mrkdwn', text: `*\uD83D\uDC64 Unlocked by*\n${data.username}` },
                            { type: 'mrkdwn', text: `*\u26A0\uFE0F Status*\nInventory data can now be re-edited` }
                        ]
                    }
                ]
            };

        case SLACK_EVENTS.AUTO_LOCKED: {
            const datesList = (data.dates || []).map(d => `\u2022 ${formatDate(d)}`).join('\n');
            return {
                text: `Auto-Lock on Server Startup \u2014 ${data.count} date(s)`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*\u23F0 Auto-Lock on Server Startup*` } },
                    { type: 'section', text: { type: 'mrkdwn', text: `*\uD83D\uDDD3\uFE0F ${data.count} date(s) auto-locked*\n${datesList}` } },
                    { type: 'context', elements: [{ type: 'mrkdwn', text: '\uD83E\uDD16 Triggered by server restart' }] }
                ]
            };
        }

        case SLACK_EVENTS.SHIFT_UNLOCKED:
            return {
                text: `Shift Unlocked \u2014 ${data.shiftName}`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*\uD83D\uDD13 Shift Unlocked \u2014 ${data.shiftName}*` } },
                    {
                        type: 'section',
                        fields: [
                            { type: 'mrkdwn', text: `*\uD83D\uDCC5 Date*\n${formatDate(data.date)}` },
                            { type: 'mrkdwn', text: `*\uD83D\uDC64 Unlocked by*\n${data.username}` }
                        ]
                    },
                    { type: 'context', elements: [{ type: 'mrkdwn', text: '\u26A0\uFE0F Salesperson can re-enter data' }] }
                ]
            };

        case SLACK_EVENTS.FAILED_LOGIN:
            return {
                text: `Failed Login Attempt`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*\u26A0\uFE0F Failed Login Attempt*` } },
                    {
                        type: 'section',
                        fields: [
                            { type: 'mrkdwn', text: `*\uD83D\uDC64 Username*\n"${data.attemptedUsername}"` },
                            { type: 'mrkdwn', text: `*\uD83C\uDF10 IP*\n${data.ip || 'unknown'}` },
                            { type: 'mrkdwn', text: `*\u274C Reason*\n${data.reason || 'Unknown'}` }
                        ]
                    }
                ]
            };

        case SLACK_EVENTS.SERVER_ERROR:
            return {
                text: `Server Error \u2014 500`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*\uD83D\uDD34 Server Error \u2014 500*` } },
                    {
                        type: 'section',
                        fields: [
                            { type: 'mrkdwn', text: `*\uD83D\uDCCD Request*\n${data.method} ${data.path}` },
                            { type: 'mrkdwn', text: `*\u274C Error*\n${data.message}` },
                            ...(data.userId ? [{ type: 'mrkdwn', text: `*\uD83D\uDC64 User ID*\n${data.userId}` }] : [])
                        ]
                    }
                ]
            };

        case SLACK_EVENTS.SERVER_STARTED:
            return {
                text: `Server Online`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*\uD83D\uDFE2 Server Online*` } },
                    {
                        type: 'section',
                        fields: [
                            { type: 'mrkdwn', text: `*\uD83D\uDD27 Environment*\n${data.env || 'unknown'}` },
                            { type: 'mrkdwn', text: `*\uD83D\uDCE1 App*\nDaily Counter Sales VMD is running` }
                        ]
                    }
                ]
            };

        case SLACK_EVENTS.USER_REGISTERED:
            return {
                text: `New User Registered`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*\uD83D\uDC64 New User Registered*` } },
                    {
                        type: 'section',
                        fields: [
                            { type: 'mrkdwn', text: `*\uD83C\uDFF7\uFE0F Username*\n${data.username}` },
                            { type: 'mrkdwn', text: `*\uD83D\uDCCB Role*\n${data.role}` },
                            ...(data.shiftName ? [{ type: 'mrkdwn', text: `*\uD83D\uDD50 Shift*\n${data.shiftName}` }] : []),
                            { type: 'mrkdwn', text: `*\uD83D\uDC51 Added by*\n${data.registeredBy}` }
                        ]
                    }
                ]
            };

        default:
            return { text: `[Slack] Unknown event: ${event}` };
    }
}

async function post(payload) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
        const response = await fetch(WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: controller.signal
        });
        if (!response.ok) {
            throw new Error(`Slack responded ${response.status}: ${await response.text()}`);
        }
    } finally {
        clearTimeout(timeout);
    }
}

/**
 * Fire-and-forget Slack notification. Never throws — all errors are logged as warnings.
 * Call with `void notifySlack(...)` to make the fire-and-forget intent explicit.
 */
const notifySlack = async (event, rawData = {}) => {
    if (!WEBHOOK_URL) return;
    try {
        const data = await enrichData(event, rawData);
        const payload = buildCard(event, data);
        await post(payload);
    } catch (err) {
        logger.warn(`Slack [${event}]: ${err.message}`);
    }
};

module.exports = { notifySlack, SLACK_EVENTS };
