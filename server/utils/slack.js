'use strict';
const logger = require('../config/logger');
const prisma = require('../lib/prisma');
const { getRatesMapForDate } = require('./ratesHelper');

const WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL;
const APP_URL = process.env.APP_URL || '';

// ─── Event catalogue ──────────────────────────────────────────────────────────
const SLACK_EVENTS = {
    // Inventory operations
    SHIFT_FINALIZED:      'SHIFT_FINALIZED',
    LAST_SHIFT_FINALIZED: 'LAST_SHIFT_FINALIZED',
    DAY_LOCKED:           'DAY_LOCKED',
    DAY_UNLOCKED:         'DAY_UNLOCKED',
    AUTO_LOCKED:          'AUTO_LOCKED',
    SHIFT_UNLOCKED:       'SHIFT_UNLOCKED',
    // Inventory — saves
    OPENING_STOCK_PROPAGATED:  'OPENING_STOCK_PROPAGATED',
    // System
    SERVER_ERROR:         'SERVER_ERROR',
    SERVER_STARTED:       'SERVER_STARTED',
    SERVER_SHUTDOWN:      'SERVER_SHUTDOWN',
    DB_HEALTH_FAILED:     'DB_HEALTH_FAILED',
    // Auth
    FAILED_LOGIN:         'FAILED_LOGIN',
    ADMIN_LOGIN:          'ADMIN_LOGIN',
    ADMIN_LOGOUT:         'ADMIN_LOGOUT',
    SALESPERSON_LOGIN:    'SALESPERSON_LOGIN',
    SALESPERSON_LOGOUT:   'SALESPERSON_LOGOUT',
    // MFA — admin two-factor login (see services/mfaService.js)
    MFA_ENABLED:          'MFA_ENABLED',
    MFA_DISABLED:         'MFA_DISABLED',
    MFA_FAILED:           'MFA_FAILED',
    MFA_REQUIRED_SET:     'MFA_REQUIRED_SET',
    MFA_REQUIRED_UNSET:   'MFA_REQUIRED_UNSET',
    // User CRUD
    USER_REGISTERED:      'USER_REGISTERED',
    USER_UPDATED:         'USER_UPDATED',
    USER_DELETED:         'USER_DELETED',
    USER_PASSWORD_RESET:  'USER_PASSWORD_RESET',
    // Settings
    SETTINGS_UPDATED:     'SETTINGS_UPDATED',
    PROFILE_UPDATED:      'PROFILE_UPDATED',
    PASSWORD_CHANGED:     'PASSWORD_CHANGED',
    // Product CRUD
    PRODUCT_CREATED:      'PRODUCT_CREATED',
    PRODUCT_UPDATED:      'PRODUCT_UPDATED',
    PRODUCT_DELETED:      'PRODUCT_DELETED',
    // Category CRUD
    CATEGORY_CREATED:     'CATEGORY_CREATED',
    CATEGORY_UPDATED:     'CATEGORY_UPDATED',
    CATEGORY_DELETED:     'CATEGORY_DELETED',
    // Rate CRUD
    RATE_CREATED:         'RATE_CREATED',
    RATE_UPDATED:         'RATE_UPDATED',
    RATE_DEACTIVATED:     'RATE_DEACTIVATED',
};

// ─── Color palette (left-border accent) ──────────────────────────────────────
const COLORS = {
    GREEN:  '#2eb886',   // success, created, locked, online
    BLUE:   '#1264a3',   // rate operations, informational
    AMBER:  '#e8a838',   // unlocks, updates, warnings
    RED:    '#e01e5a',   // deletions, errors, security alerts
    YELLOW: '#f4b400',   // startup auto-lock
};

const EVENT_COLOR = {
    [SLACK_EVENTS.SHIFT_FINALIZED]:      COLORS.GREEN,
    [SLACK_EVENTS.LAST_SHIFT_FINALIZED]: COLORS.GREEN,
    [SLACK_EVENTS.DAY_LOCKED]:           COLORS.GREEN,
    [SLACK_EVENTS.DAY_UNLOCKED]:         COLORS.AMBER,
    [SLACK_EVENTS.AUTO_LOCKED]:          COLORS.YELLOW,
    [SLACK_EVENTS.SHIFT_UNLOCKED]:       COLORS.AMBER,
    [SLACK_EVENTS.OPENING_STOCK_PROPAGATED]:  COLORS.GREEN,
    [SLACK_EVENTS.FAILED_LOGIN]:              COLORS.RED,
    [SLACK_EVENTS.ADMIN_LOGIN]:               COLORS.GREEN,
    [SLACK_EVENTS.ADMIN_LOGOUT]:              COLORS.BLUE,
    [SLACK_EVENTS.SALESPERSON_LOGIN]:         COLORS.BLUE,
    [SLACK_EVENTS.SALESPERSON_LOGOUT]:        COLORS.BLUE,
    [SLACK_EVENTS.MFA_ENABLED]:               COLORS.GREEN,
    [SLACK_EVENTS.MFA_DISABLED]:              COLORS.RED,
    [SLACK_EVENTS.MFA_FAILED]:                COLORS.RED,
    [SLACK_EVENTS.MFA_REQUIRED_SET]:          COLORS.AMBER,
    [SLACK_EVENTS.MFA_REQUIRED_UNSET]:        COLORS.BLUE,
    [SLACK_EVENTS.SERVER_ERROR]:              COLORS.RED,
    [SLACK_EVENTS.SERVER_STARTED]:            COLORS.GREEN,
    [SLACK_EVENTS.SERVER_SHUTDOWN]:           COLORS.AMBER,
    [SLACK_EVENTS.DB_HEALTH_FAILED]:          COLORS.RED,
    [SLACK_EVENTS.SETTINGS_UPDATED]:          COLORS.AMBER,
    [SLACK_EVENTS.PROFILE_UPDATED]:           COLORS.BLUE,
    [SLACK_EVENTS.PASSWORD_CHANGED]:          COLORS.AMBER,
    [SLACK_EVENTS.USER_REGISTERED]:      COLORS.GREEN,
    [SLACK_EVENTS.USER_UPDATED]:         COLORS.AMBER,
    [SLACK_EVENTS.USER_DELETED]:         COLORS.RED,
    [SLACK_EVENTS.USER_PASSWORD_RESET]:  COLORS.AMBER,
    [SLACK_EVENTS.PRODUCT_CREATED]:      COLORS.GREEN,
    [SLACK_EVENTS.PRODUCT_UPDATED]:      COLORS.AMBER,
    [SLACK_EVENTS.PRODUCT_DELETED]:      COLORS.RED,
    [SLACK_EVENTS.CATEGORY_CREATED]:     COLORS.GREEN,
    [SLACK_EVENTS.CATEGORY_UPDATED]:     COLORS.AMBER,
    [SLACK_EVENTS.CATEGORY_DELETED]:     COLORS.RED,
    [SLACK_EVENTS.RATE_CREATED]:         COLORS.BLUE,
    [SLACK_EVENTS.RATE_UPDATED]:         COLORS.AMBER,
    [SLACK_EVENTS.RATE_DEACTIVATED]:     COLORS.RED,
};

// ─── Formatting helpers ───────────────────────────────────────────────────────

/** "YYYY-MM-DD" → "Monday, 6 Apr 2026" */
function formatDate(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'long', day: 'numeric', month: 'short', year: 'numeric'
    });
}

/** Number → "₹2,47,181.50" (2 decimal places, Indian locale — for sale/profit totals) */
function formatINR(amount) {
    return '\u20B9' + parseFloat(amount).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

/** Number or string → "₹25.00" / "₹1,234.50" (preserves decimals — for unit prices) */
function formatPrice(amount) {
    return '\u20B9' + parseFloat(amount).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

/** Current time as "6 Apr 2026, 09:53 AM" (IST) */
function istNow() {
    return new Date().toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: true
    });
}

// ─── Block-kit primitives ─────────────────────────────────────────────────────

function headerBlock(text) {
    return { type: 'header', text: { type: 'plain_text', text, emoji: true } };
}

function dividerBlock() {
    return { type: 'divider' };
}

/**
 * Renders up to 10 [label, value] pairs as a two-column fields section.
 * Skips pairs where value is null / undefined.
 */
function fieldsBlock(pairs) {
    const populated = pairs.filter(([, v]) => v != null);
    return {
        type: 'section',
        fields: populated.map(([label, value]) => ({
            type: 'mrkdwn',
            text: `*${label}*\n${value}`
        }))
    };
}

function textBlock(md) {
    return { type: 'section', text: { type: 'mrkdwn', text: md } };
}

function footerBlock() {
    const ts = istNow();
    const appLink = APP_URL ? `<${APP_URL}|Open App>  \u2022  ` : '';
    return {
        type: 'context',
        elements: [{
            type: 'mrkdwn',
            text: `\uD83C\uDFEA *Daily Counter Sales VMD*  \u2022  ${appLink}${ts} IST`
        }]
    };
}

/**
 * Wraps blocks in a Slack attachment with a colored left border.
 * The footer (divider + app URL + timestamp) is appended automatically.
 */
function card(event, blocks, fallbackText) {
    return {
        text: fallbackText,
        attachments: [{
            color: EVENT_COLOR[event] || COLORS.BLUE,
            blocks: [...blocks, dividerBlock(), footerBlock()]
        }]
    };
}

// ─── Shift helpers (mirrors inventory.controller.js) ─────────────────────────

function shiftStockField(displayOrder) {
    if (displayOrder === 1) return 'stock_5am';
    if (displayOrder === 2) return 'stock_12pm';
    return 'stock_3pm';
}

function shiftHasRouteReturn(shift) {
    return shift ? (shift.display_order > 1 && !shift.is_last_shift) : false;
}

// ─── Day summary (LAST_SHIFT_FINALIZED) ──────────────────────────────────────

/**
 * Recomputes per-shift sales fresh from DB, the same way getAggregatedInventory
 * does, so numbers exactly match the Daily Sales Summary page in the app.
 *
 * Key insight: item.remaining is stored at save time and can be stale if the
 * opening stock changed after a salesperson saved (e.g. previous day's stock
 * was updated). Recomputing live avoids that discrepancy.
 */
async function buildDaySummary(date) {
    const inventoryDate = new Date(date);

    const shifts   = await prisma.shift.findMany({ orderBy: { display_order: 'asc' } });
    const products = await prisma.product.findMany({ where: { is_active: true }, select: { id: true } });
    const ratesMap = await getRatesMapForDate(date);

    // Day opening stock from system row (previous day's propagated night stock)
    const openingRows = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: inventoryDate, is_system_row: true },
        _max: { opening_stock: true }
    });
    let prevNightByProduct = {};
    openingRows.forEach(r => {
        if (r._max.opening_stock !== null) prevNightByProduct[r.product_id] = parseFloat(r._max.opening_stock);
    });

    // Users per shift
    const allUsers = await prisma.user.findMany({
        where: { shift_id: { in: shifts.map(s => s.id) } },
        select: { id: true, username: true, shift_id: true }
    });
    const usersByShiftId = {};
    allUsers.forEach(u => {
        if (!usersByShiftId[u.shift_id]) usersByShiftId[u.shift_id] = [];
        usersByShiftId[u.shift_id].push(u);
    });

    const byUser = [];
    let grandTotalSales = 0, grandTotalProfit = 0;

    for (const shift of shifts) {
        const users = usersByShiftId[shift.id] || [];
        if (users.length === 0) continue;

        const userIds    = users.map(u => u.id);
        const stockField = shiftStockField(shift.display_order);
        const hasRR      = shiftHasRouteReturn(shift);
        const isMidday   = shift.display_order === 2;

        const rows = await prisma.dailyInventory.findMany({
            where: { date: inventoryDate, created_by: { in: userIds }, is_system_row: false }
        });

        // Aggregate per product for this shift
        const byProduct = {};
        rows.forEach(row => {
            const pid = row.product_id;
            if (!byProduct[pid]) byProduct[pid] = { intake: 0, intake_3pm: 0, route_return: 0, night_stock: 0 };
            byProduct[pid].intake       += parseFloat(row[stockField])    || 0;
            byProduct[pid].intake_3pm   += isMidday ? (parseFloat(row.stock_3pm)     || 0) : 0;
            byProduct[pid].route_return += hasRR    ? (parseFloat(row.route_return)  || 0) : 0;
            byProduct[pid].night_stock  += parseFloat(row.night_stock) || 0;
        });

        // Compute shift sales using fresh opening stock — same formula as getAggregatedInventory
        let shiftSales = 0, shiftProfit = 0;
        const nextNight = {};

        for (const p of products) {
            const rate = ratesMap[p.id];
            if (!rate) continue;
            const rawAgg = byProduct[p.id];
            const agg    = rawAgg || { intake: 0, intake_3pm: 0, route_return: 0, night_stock: 0 };
            const opening     = prevNightByProduct[p.id] ?? 0;
            const totalIntake = agg.intake + agg.intake_3pm;
            const sold        = opening + totalIntake + agg.route_return - agg.night_stock;

            // Only record night stock for propagation when there are actual DB rows.
            // Without this guard, products with no rows would set next-shift opening to 0
            // instead of carrying the current opening forward (matches getAggregatedInventory).
            if (rawAgg) nextNight[p.id] = agg.night_stock;

            const sp = parseFloat(rate.selling_price);
            const pp = parseFloat(rate.purchase_price);
            shiftSales  += sold * sp;
            shiftProfit += sold * (sp - pp);
        }

        grandTotalSales  += shiftSales;
        grandTotalProfit += shiftProfit;

        // Per-user breakdown using saved `remaining` field (matches Reports → Salesperson tab)
        const userSalesMap = {};
        users.forEach(u => { userSalesMap[u.id] = { name: u.username, totalSales: 0, totalProfit: 0 }; });
        rows.forEach(row => {
            const entry = userSalesMap[row.created_by];
            const rate  = ratesMap[row.product_id];
            if (!entry || !rate) return;
            const sold = parseFloat(row.remaining) || 0;
            const sp   = parseFloat(rate.selling_price);
            const pp   = parseFloat(rate.purchase_price);
            entry.totalSales  += sold * sp;
            entry.totalProfit += sold * (sp - pp);
        });
        Object.values(userSalesMap).forEach(u => byUser.push(u));

        // Propagate only for products that had actual rows in this shift;
        // products without rows carry their previous opening unchanged.
        products.forEach(p => { if (p.id in nextNight) prevNightByProduct[p.id] = nextNight[p.id]; });
    }

    byUser.sort((a, b) => b.totalSales - a.totalSales);
    return { totalSales: grandTotalSales, totalProfit: grandTotalProfit, byUser };
}

// ─── Data enrichment ──────────────────────────────────────────────────────────

/**
 * Resolves IDs to human-readable names before building the card.
 * Accepts both legacy `userId` and new `actorId` — both resolve to `actorName`.
 */
async function enrichData(event, rawData) {
    const data = { ...rawData };

    // Actor: person performing the action
    const actorLookupId = data.actorId ?? data.userId;
    if (actorLookupId != null) {
        const u = await prisma.user.findUnique({ where: { id: actorLookupId }, select: { username: true } });
        data.actorName = u?.username ?? `User #${actorLookupId}`;
        // Legacy fallback used by old buildCard cases
        if (!data.actorId) data.username = data.actorName;
    }

    // Admin who registered a new user
    if (data.registeredById != null) {
        const u = await prisma.user.findUnique({ where: { id: data.registeredById }, select: { username: true } });
        data.registeredBy = u?.username ?? `User #${data.registeredById}`;
    }

    // Shift name (for SHIFT_UNLOCKED)
    if (data.shiftId != null && !data.shiftName) {
        const s = await prisma.shift.findUnique({ where: { id: data.shiftId }, select: { name: true } });
        data.shiftName = s?.name ?? `Shift #${data.shiftId}`;
    }

    // Target user (for USER_PASSWORD_RESET where only ID is available)
    if (data.targetId != null && !data.targetUsername) {
        const u = await prisma.user.findUnique({ where: { id: data.targetId }, select: { username: true } });
        data.targetUsername = u?.username ?? `User #${data.targetId}`;
    }

    // Product name (for RATE_UPDATED / RATE_DEACTIVATED)
    if (data.productId != null && !data.productName) {
        const p = await prisma.product.findUnique({ where: { id: data.productId }, select: { name: true } });
        data.productName = p?.name ?? `Product #${data.productId}`;
    }

    // Old/new shift names for USER_UPDATED
    if (data.oldShiftId != null && !data.oldShiftName) {
        const s = await prisma.shift.findUnique({ where: { id: data.oldShiftId }, select: { name: true } });
        data.oldShiftName = s?.name ?? `Shift #${data.oldShiftId}`;
    }
    if (data.newShiftId != null && !data.newShiftName) {
        const s = await prisma.shift.findUnique({ where: { id: data.newShiftId }, select: { name: true } });
        data.newShiftName = s?.name ?? `Shift #${data.newShiftId}`;
    }

    // Shift name for salesperson logout (resolved from userId)
    if (event === SLACK_EVENTS.SALESPERSON_LOGOUT && data.userId != null && !data.shiftName) {
        const u = await prisma.user.findUnique({
            where: { id: data.userId },
            include: { shift: { select: { name: true } } }
        });
        data.shiftName = u?.shift?.name ?? null;
    }

    // Shift sales total + opening stock value for individual shift finalization
    if (event === SLACK_EVENTS.SHIFT_FINALIZED && data.userId != null && data.date) {
        const inventoryDate = new Date(data.date);
        const shiftRatesMap = await getRatesMapForDate(data.date);

        // Shift sales from saved row.remaining
        const shiftRows = await prisma.dailyInventory.findMany({
            where: { date: inventoryDate, created_by: data.userId, is_system_row: false },
            select: { product_id: true, remaining: true }
        });
        data.shiftSales = shiftRows.reduce((sum, row) => {
            const rate = shiftRatesMap[row.product_id];
            if (!rate) return sum;
            return sum + (parseFloat(row.remaining) || 0) * parseFloat(rate.selling_price);
        }, 0);

        // Opening stock value at the start of this shift
        const userWithShift = await prisma.user.findUnique({
            where: { id: data.userId },
            include: { shift: { select: { id: true, display_order: true } } }
        });
        const uShift = userWithShift?.shift;
        const openingMap = {};
        if (uShift?.display_order === 1) {
            // Morning: opening comes from system row (previous day propagation)
            const sysRows = await prisma.dailyInventory.groupBy({
                by: ['product_id'],
                where: { date: inventoryDate, is_system_row: true },
                _max: { opening_stock: true }
            });
            sysRows.forEach(r => {
                if (r._max.opening_stock !== null) openingMap[r.product_id] = parseFloat(r._max.opening_stock);
            });
        } else if (uShift) {
            // Later shifts: opening = previous shift's summed night_stock
            const prevShift = await prisma.shift.findFirst({ where: { display_order: uShift.display_order - 1 } });
            if (prevShift) {
                const prevUsers = await prisma.user.findMany({ where: { shift_id: prevShift.id }, select: { id: true } });
                if (prevUsers.length > 0) {
                    const nightRows = await prisma.dailyInventory.groupBy({
                        by: ['product_id'],
                        where: { date: inventoryDate, created_by: { in: prevUsers.map(u => u.id) }, is_system_row: false },
                        _sum: { night_stock: true }
                    });
                    nightRows.forEach(r => {
                        openingMap[r.product_id] = r._sum.night_stock ? parseFloat(r._sum.night_stock) : 0;
                    });
                }
            }
        }
        data.openingValue = Object.entries(openingMap).reduce((sum, [pid, qty]) => {
            const rate = shiftRatesMap[parseInt(pid)];
            if (!rate) return sum;
            return sum + qty * parseFloat(rate.selling_price);
        }, 0);
    }

    // Day summary for last-shift finalization
    if (event === SLACK_EVENTS.LAST_SHIFT_FINALIZED) {
        data.summary = await buildDaySummary(data.date);
    }

    return data;
}

// ─── Card builders ────────────────────────────────────────────────────────────

function buildCard(event, data) {
    const actor = data.actorName ?? data.username ?? 'System';

    switch (event) {

        // ── Inventory ──────────────────────────────────────────────────────
        case SLACK_EVENTS.OPENING_STOCK_PROPAGATED: {
            const nextDateStr = (() => {
                const d = new Date(data.date + 'T00:00:00');
                d.setDate(d.getDate() + 1);
                return d.toISOString().split('T')[0];
            })();
            return card(event, [
                headerBlock(`\uD83D\uDD04 Opening Stock Propagated`),
                fieldsBlock([
                    ['\uD83D\uDCC5 From',           formatDate(data.date)],
                    ['\u27A1\uFE0F To',              formatDate(nextDateStr)],
                    ['\uD83D\uDCE6 Products',        String(data.productCount)]
                ])
            ], `Opening Stock Propagated for ${nextDateStr}`);
        }

        case SLACK_EVENTS.SHIFT_FINALIZED:
            return card(event, [
                headerBlock(`\u2705 Shift Finalized \u2014 ${data.shiftName}`),
                fieldsBlock([
                    ['\uD83D\uDCC5 Date',               formatDate(data.date)],
                    ['\uD83D\uDC64 Salesperson',        actor],
                    ['\uD83D\uDCCA Opening Value',      data.openingValue != null ? formatINR(data.openingValue) : '\u2014'],
                    ['\uD83D\uDCB0 Shift Sales',        data.shiftSales != null ? formatINR(data.shiftSales) : '\u2014'],
                    ['\uD83D\uDCE6 Products Submitted', String(data.productsCount)]
                ])
            ], `Shift Finalized \u2014 ${data.shiftName} by ${actor} \u2014 ${data.shiftSales != null ? formatINR(data.shiftSales) : ''}`);

        case SLACK_EVENTS.LAST_SHIFT_FINALIZED: {
            const s = data.summary || {};
            const byUserLines = (s.byUser || [])
                .map(u => `\u2022 *${u.name}* \u2014 ${formatINR(u.totalSales)} sales \u2014 ${formatINR(u.totalProfit)} profit`)
                .join('\n');
            const blocks = [
                headerBlock(`\uD83C\uDFC1 Day Complete \u2014 ${formatDate(data.date)}`),
                fieldsBlock([
                    ['\uD83D\uDCB0 Total Sales',  formatINR(s.totalSales  || 0)],
                    ['\uD83D\uDCC8 Total Profit', formatINR(s.totalProfit || 0)]
                ]),
                ...(byUserLines ? [dividerBlock(), textBlock(`*\uD83D\uDC65 Salesperson Breakdown*\n${byUserLines}`)] : []),
                { type: 'context', elements: [{ type: 'mrkdwn', text: `${data.shiftName} finalized by ${actor}` }] }
            ];
            return card(event, blocks, `Day Complete \u2014 ${formatDate(data.date)}`);
        }

        case SLACK_EVENTS.DAY_LOCKED: {
            const next = new Date(data.date + 'T00:00:00');
            next.setDate(next.getDate() + 1);
            return card(event, [
                headerBlock(`\uD83D\uDD12 Day Locked \u2014 ${formatDate(data.date)}`),
                fieldsBlock([
                    ['\uD83D\uDC64 Locked by',                    actor],
                    ['\u2705 Opening stock propagated to',         formatDate(next.toISOString().split('T')[0])]
                ])
            ], `Day Locked \u2014 ${formatDate(data.date)} by ${actor}`);
        }

        case SLACK_EVENTS.DAY_UNLOCKED:
            return card(event, [
                headerBlock(`\uD83D\uDD13 Day Unlocked \u2014 ${formatDate(data.date)}`),
                fieldsBlock([
                    ['\uD83D\uDC64 Unlocked by', actor],
                    ['\u26A0\uFE0F Status',       'Inventory data is now open for re-editing']
                ])
            ], `Day Unlocked \u2014 ${formatDate(data.date)} by ${actor}`);

        case SLACK_EVENTS.AUTO_LOCKED: {
            const list = (data.dates || []).map(d => `\u2022 ${formatDate(d)}`).join('\n');
            return card(event, [
                headerBlock(`\u23F0 Auto-Lock on Server Startup`),
                fieldsBlock([['\uD83D\uDDD3\uFE0F Dates Locked', String(data.count)]]),
                textBlock(list),
                { type: 'context', elements: [{ type: 'mrkdwn', text: '\uD83E\uDD16 Triggered automatically by server restart' }] }
            ], `Auto-Lock \u2014 ${data.count} date(s) locked on startup`);
        }

        case SLACK_EVENTS.SHIFT_UNLOCKED:
            return card(event, [
                headerBlock(`\uD83D\uDD13 Shift Unlocked \u2014 ${data.shiftName}`),
                fieldsBlock([
                    ['\uD83D\uDCC5 Date',        formatDate(data.date)],
                    ['\uD83D\uDC64 Unlocked by', actor],
                    ['\u26A0\uFE0F Effect',       data.scope === 'credit' ? 'Salesperson can record customer credit for this shift'
                        : data.scope === 'stock' ? 'Salesperson can re-enter stock for this shift'
                        : 'Salesperson can re-enter data for this shift']
                ])
            ], `Shift Unlocked \u2014 ${data.shiftName} on ${data.date}`);

        // ── Auth ───────────────────────────────────────────────────────────
        case SLACK_EVENTS.SALESPERSON_LOGIN:
            return card(event, [
                headerBlock(`\uD83D\uDC64 Salesperson Login`),
                fieldsBlock([
                    ['\uD83D\uDC64 Username',   data.username],
                    ['\uD83D\uDD50 Shift',      data.shiftName || '\u2014'],
                    ['\uD83C\uDF10 IP Address', data.ip || 'unknown']
                ])
            ], `Salesperson Login \u2014 ${data.username}`);

        case SLACK_EVENTS.SALESPERSON_LOGOUT:
            return card(event, [
                headerBlock(`\uD83D\uDEAA Salesperson Logout`),
                fieldsBlock([
                    ['\uD83D\uDC64 Username',   actor],
                    ['\uD83D\uDD50 Shift',      data.shiftName || '\u2014'],
                    ['\uD83C\uDF10 IP Address', data.ip || 'unknown']
                ])
            ], `Salesperson Logout \u2014 ${actor}`);

        case SLACK_EVENTS.ADMIN_LOGIN: {
            const badge = data.isSuperAdmin ? '\uD83D\uDC51 Super Admin' : '\uD83D\uDEE1\uFE0F Admin';
            return card(event, [
                headerBlock(`\uD83D\uDD13 Admin Login`),
                fieldsBlock([
                    ['\uD83D\uDC64 Username',   data.username],
                    ['\uD83D\uDD11 Role',        badge],
                    ['\uD83C\uDF10 IP Address',  data.ip || 'unknown']
                ])
            ], `Admin Login \u2014 ${data.username} (${badge})`);
        }

        case SLACK_EVENTS.ADMIN_LOGOUT: {
            const badge = data.isSuperAdmin ? '\uD83D\uDC51 Super Admin' : '\uD83D\uDEE1\uFE0F Admin';
            return card(event, [
                headerBlock(`\uD83D\uDEAA Admin Logout`),
                fieldsBlock([
                    ['\uD83D\uDC64 Username',   actor],
                    ['\uD83D\uDD11 Role',        badge],
                    ['\uD83C\uDF10 IP Address',  data.ip || 'unknown']
                ])
            ], `Admin Logout \u2014 ${actor}`);
        }

        case SLACK_EVENTS.FAILED_LOGIN:
            return card(event, [
                headerBlock(`\u26A0\uFE0F Failed Login Attempt`),
                fieldsBlock([
                    ['\uD83D\uDC64 Username Tried', `\`${data.attemptedUsername}\``],
                    ['\uD83C\uDF10 IP Address',     data.ip || 'unknown'],
                    ['\u274C Reason',               data.reason || 'Unknown']
                ])
            ], `Failed Login \u2014 "${data.attemptedUsername}" from ${data.ip}`);

        // ── System ─────────────────────────────────────────────────────────
        case SLACK_EVENTS.SERVER_STARTED:
            return card(event, [
                headerBlock('\uD83D\uDFE2 Server Online'),
                fieldsBlock([
                    ['\uD83D\uDD27 Environment', data.env || 'unknown'],
                    ['\uD83D\uDCE1 App',         'Daily Counter Sales VMD is running'],
                    ['\uD83C\uDFF7\uFE0F Build',  data.build || 'unknown']
                ])
            ], `Server Online \u2014 ${data.env}`);

        case SLACK_EVENTS.SERVER_SHUTDOWN:
            return card(event, [
                headerBlock('\uD83D\uDFE1 Server Shutting Down'),
                fieldsBlock([
                    ['\uD83D\uDD27 Environment', data.env || 'unknown'],
                    ['\uD83D\uDED1 Signal',       data.signal || 'SIGTERM']
                ])
            ], `Server Shutdown \u2014 ${data.env}`);

        case SLACK_EVENTS.DB_HEALTH_FAILED:
            return card(event, [
                headerBlock('\uD83D\uDD34 Database Unreachable'),
                fieldsBlock([
                    ['\u274C Error',    data.message || 'Health check query failed'],
                    ['\uD83D\uDCCD Endpoint', 'GET /health']
                ])
            ], `DB Health Check Failed: ${data.message}`);

        case SLACK_EVENTS.SERVER_ERROR:
            return card(event, [
                headerBlock('\uD83D\uDD34 Server Error \u2014 500'),
                fieldsBlock([
                    ['\uD83D\uDCCD Request', `\`${data.method} ${data.path}\``],
                    ['\u274C Message',       data.message],
                    ...(data.userId != null ? [['\uD83D\uDC64 User ID', String(data.userId)]] : [])
                ])
            ], `Server Error: ${data.method} ${data.path} \u2014 ${data.message}`);

        // ── Users ──────────────────────────────────────────────────────────
        case SLACK_EVENTS.USER_REGISTERED:
            return card(event, [
                headerBlock('\uD83D\uDC64 New User Registered'),
                fieldsBlock([
                    ['\uD83C\uDFF7\uFE0F Username', data.username],
                    ['\uD83D\uDCCB Role',           data.role],
                    ['\uD83D\uDD50 Shift',          data.shiftName || null],
                    ['\uD83D\uDC51 Added by',       data.registeredBy || '\u2014']
                ])
            ], `New User Registered \u2014 ${data.username}`);

        case SLACK_EVENTS.MFA_ENABLED:
            return card(event, [
                headerBlock('\uD83D\uDEE1\uFE0F MFA Enabled'),
                fieldsBlock([
                    ['\uD83D\uDC64 Username', data.username],
                    ['\uD83D\uDCCB Enabled via', data.requiredBy || 'Self-service']
                ])
            ], `MFA Enabled \u2014 ${data.username}`);

        case SLACK_EVENTS.MFA_DISABLED:
            return card(event, [
                headerBlock('\u26A0\uFE0F MFA Disabled'),
                fieldsBlock([['\uD83D\uDC64 Username', data.username]])
            ], `MFA Disabled \u2014 ${data.username}`);

        case SLACK_EVENTS.MFA_FAILED:
            return card(event, [
                headerBlock('\uD83D\uDEAB Wrong MFA Code'),
                fieldsBlock([
                    ['\uD83D\uDC64 Username',   data.username],
                    ['\uD83C\uDF10 IP Address', data.ip || 'unknown']
                ])
            ], `Wrong MFA Code \u2014 ${data.username}`);

        case SLACK_EVENTS.MFA_REQUIRED_SET:
            return card(event, [
                headerBlock('\uD83D\uDD10 MFA Required'),
                fieldsBlock([
                    ['\uD83D\uDC64 User',        data.username],
                    ['\uD83D\uDC51 Required by', actor]
                ]),
                textBlock('They will be asked to set up MFA the next time they log in.')
            ], `MFA Required \u2014 ${data.username}`);

        case SLACK_EVENTS.MFA_REQUIRED_UNSET:
            return card(event, [
                headerBlock('\uD83D\uDD13 MFA No Longer Required'),
                fieldsBlock([
                    ['\uD83D\uDC64 User',      data.username],
                    ['\uD83D\uDC51 Lifted by', actor]
                ])
            ], `MFA No Longer Required \u2014 ${data.username}`);

        case SLACK_EVENTS.USER_UPDATED: {
            const changes = [];
            if (data.oldRole !== data.newRole)
                changes.push(`Role: *${data.oldRole}* \u2192 *${data.newRole}*`);
            if (data.oldUsername !== data.newUsername)
                changes.push(`Username: *${data.oldUsername}* \u2192 *${data.newUsername}*`);
            if (data.oldIsActive !== data.newIsActive)
                changes.push(`Status: *${data.oldIsActive ? 'Active' : 'Inactive'}* \u2192 *${data.newIsActive ? 'Active \u2705' : 'Deactivated \u274C'}*`);
            if (data.oldShiftName !== data.newShiftName)
                changes.push(`Shift: *${data.oldShiftName || '\u2014'}* \u2192 *${data.newShiftName || '\u2014'}*`);
            return card(event, [
                headerBlock('\u270F\uFE0F User Updated'),
                fieldsBlock([
                    ['\uD83D\uDC64 User',       data.targetUsername],
                    ['\u270F\uFE0F Updated by', actor],
                    ['\uD83D\uDCCB Role',       data.newRole || '\u2014'],
                    ['\uD83D\uDD18 Status',     data.newIsActive === false ? 'Deactivated \u274C' : 'Active \u2705']
                ]),
                ...(changes.length ? [textBlock(`*\uD83D\uDD04 Changes*\n${changes.map(c => `\u2022 ${c}`).join('\n')}`)] : [])
            ], `User Updated \u2014 ${data.targetUsername} by ${actor}`);
        }

        case SLACK_EVENTS.USER_DELETED:
            return card(event, [
                headerBlock('\uD83D\uDDD1\uFE0F User Deleted'),
                fieldsBlock([
                    ['\uD83D\uDC64 Username',    data.targetUsername],
                    ['\uD83D\uDDD1\uFE0F Deleted by', actor]
                ])
            ], `User Deleted \u2014 ${data.targetUsername} by ${actor}`);

        case SLACK_EVENTS.USER_PASSWORD_RESET:
            return card(event, [
                headerBlock('\uD83D\uDD11 Password Reset'),
                fieldsBlock([
                    ['\uD83D\uDC64 User',       data.targetUsername],
                    ['\uD83D\uDD11 Reset by',   actor]
                ])
            ], `Password Reset \u2014 ${data.targetUsername} by ${actor}`);

        // ── Settings ───────────────────────────────────────────────────────
        case SLACK_EVENTS.SETTINGS_UPDATED:
            return card(event, [
                headerBlock('\u2699\uFE0F App Settings Updated'),
                fieldsBlock([
                    ['\uD83D\uDD11 Keys Changed', (data.keysUpdated || []).join(', ') || '\u2014'],
                    ['\uD83D\uDC64 Updated by',   actor]
                ])
            ], `App Settings Updated by ${actor}`);

        case SLACK_EVENTS.PROFILE_UPDATED:
            return card(event, [
                headerBlock('\uD83D\uDC64 Profile Updated'),
                fieldsBlock([
                    ['\uD83D\uDC64 User',      actor],
                    ['\uD83C\uDFF7\uFE0F Username', data.username || '\u2014'],
                    ['\uD83D\uDCF1 Mobile',    data.mobile   || '\u2014']
                ])
            ], `Profile Updated \u2014 ${actor}`);

        case SLACK_EVENTS.PASSWORD_CHANGED:
            return card(event, [
                headerBlock('\uD83D\uDD11 Password Changed'),
                fieldsBlock([
                    ['\uD83D\uDC64 User', actor]
                ])
            ], `Password Changed \u2014 ${actor}`);

        // ── Products ───────────────────────────────────────────────────────
        case SLACK_EVENTS.PRODUCT_CREATED:
            return card(event, [
                headerBlock('\uD83D\uDCE6 Product Added'),
                fieldsBlock([
                    ['\uD83D\uDCE6 Name',       data.name],
                    ['\uD83D\uDCD0 Unit',       data.unit || '\u2014'],
                    ['\uD83C\uDFF7\uFE0F Category', data.category || 'Uncategorized'],
                    ['\uD83D\uDCCB Type',       data.type || '\u2014'],
                    ['\uD83D\uDC64 Added by',   actor]
                ])
            ], `Product Added \u2014 ${data.name} by ${actor}`);

        case SLACK_EVENTS.PRODUCT_UPDATED:
            return card(event, [
                headerBlock('\u270F\uFE0F Product Updated'),
                fieldsBlock([
                    ['\uD83D\uDCE6 Product',      data.name],
                    ['\u270F\uFE0F Updated by',   actor],
                    ['\uD83D\uDD18 Status',       data.isActive === false ? 'Deactivated \u274C' : 'Active \u2705']
                ])
            ], `Product Updated \u2014 ${data.name} by ${actor}`);

        case SLACK_EVENTS.PRODUCT_DELETED:
            return card(event, [
                headerBlock('\uD83D\uDDD1\uFE0F Product Archived'),
                fieldsBlock([
                    ['\uD83D\uDCE6 Product',        data.name],
                    ['\uD83D\uDDD1\uFE0F Archived by', actor]
                ])
            ], `Product Archived \u2014 ${data.name} by ${actor}`);

        // ── Categories ─────────────────────────────────────────────────────
        case SLACK_EVENTS.CATEGORY_CREATED:
            return card(event, [
                headerBlock('\uD83D\uDDC2\uFE0F Category Added'),
                fieldsBlock([
                    ['\uD83D\uDDC2\uFE0F Name',     data.name],
                    ['\uD83D\uDCDD Description',     data.description || '\u2014'],
                    ['\uD83D\uDC64 Added by',        actor]
                ])
            ], `Category Added \u2014 ${data.name} by ${actor}`);

        case SLACK_EVENTS.CATEGORY_UPDATED:
            return card(event, [
                headerBlock('\u270F\uFE0F Category Updated'),
                fieldsBlock([
                    ['\uD83D\uDDC2\uFE0F Category',  data.name],
                    ['\u270F\uFE0F Updated by',      actor],
                    ['\uD83D\uDD18 Status',          data.isActive === false ? 'Deactivated \u274C' : 'Active \u2705']
                ])
            ], `Category Updated \u2014 ${data.name} by ${actor}`);

        case SLACK_EVENTS.CATEGORY_DELETED:
            return card(event, [
                headerBlock('\uD83D\uDDD1\uFE0F Category Archived'),
                fieldsBlock([
                    ['\uD83D\uDDC2\uFE0F Category',       data.name],
                    ['\uD83D\uDDD1\uFE0F Archived by',    actor]
                ])
            ], `Category Archived \u2014 ${data.name} by ${actor}`);

        // ── Rates ──────────────────────────────────────────────────────────
        case SLACK_EVENTS.RATE_CREATED:
            return card(event, [
                headerBlock('\uD83D\uDCB2 Rate Set'),
                fieldsBlock([
                    ['\uD83D\uDCE6 Product',         data.productName],
                    ['\uD83D\uDCB0 Selling Price',   formatPrice(data.sellingPrice)],
                    ['\uD83D\uDCB5 Purchase Price',  formatPrice(data.purchasePrice)],
                    ['\uD83D\uDCC5 Effective From',  data.effectiveDate ? formatDate(data.effectiveDate) : '\u2014'],
                    ['\uD83D\uDC64 Set by',          actor]
                ])
            ], `Rate Set \u2014 ${data.productName} @ \u20B9${data.sellingPrice}`);

        case SLACK_EVENTS.RATE_UPDATED:
            return card(event, [
                headerBlock('\u270F\uFE0F Rate Updated'),
                fieldsBlock([
                    ['\uD83D\uDCE6 Product',         data.productName],
                    ['\uD83D\uDCB0 New Selling Price', formatPrice(data.sellingPrice)],
                    ['\uD83D\uDCB5 New Purchase Price', formatPrice(data.purchasePrice)],
                    ['\uD83D\uDCC5 Effective From',  data.effectiveDate ? formatDate(String(data.effectiveDate).split('T')[0]) : '\u2014'],
                    ['\uD83D\uDC64 Updated by',      actor]
                ])
            ], `Rate Updated \u2014 ${data.productName} @ \u20B9${data.sellingPrice}`);

        case SLACK_EVENTS.RATE_DEACTIVATED:
            return card(event, [
                headerBlock('\u274C Rate Removed from Sheet'),
                fieldsBlock([
                    ['\uD83D\uDCE6 Product',     data.productName],
                    ['\u274C Removed by',        actor]
                ])
            ], `Rate Deactivated \u2014 ${data.productName} by ${actor}`);

        default:
            return { text: `[Daily Counter Sales VMD] Event: ${event}` };
    }
}

// ─── HTTP POST ────────────────────────────────────────────────────────────────

async function postToSlack(payload) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
        const res = await fetch(WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: ctrl.signal
        });
        if (!res.ok) throw new Error(`Slack responded ${res.status}: ${await res.text()}`);
    } finally {
        clearTimeout(t);
    }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Fire-and-forget Slack notification. Never throws.
 * Call with `void notifySlack(...)` to make fire-and-forget intent explicit.
 *
 * Off by default. Configure via env:
 *   SLACK_CARDS_ENABLED — must be exactly "true" to send anything
 *   SLACK_WEBHOOK_URL — Incoming Webhook URL (required; unset = silent no-op)
 *   APP_URL           — Frontend URL appended to every card footer (optional)
 */
const notifySlack = async (event, rawData = {}) => {
    if (process.env.SLACK_CARDS_ENABLED !== 'true' || !WEBHOOK_URL) return;
    try {
        const data = await enrichData(event, rawData);
        const payload = buildCard(event, data);
        await postToSlack(payload);
    } catch (err) {
        logger.warn(`Slack [${event}]: ${err.message}`);
    }
};

module.exports = { notifySlack, SLACK_EVENTS };
