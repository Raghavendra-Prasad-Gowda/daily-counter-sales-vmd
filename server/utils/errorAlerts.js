'use strict';

/**
 * The Slack cards the app sends: every 4xx and 5xx response, server start and stop, frontend crashes, and the risky
 * changes listed in utils/riskAlerts.js. Needs SLACK_ERROR_ALERTS_ENABLED=true and a webhook.
 *
 * The first failure of a kind (status + method + route) is sent at once. Repeats within 5 minutes are counted and
 * sent as one follow-up card, so a retry loop cannot flood the channel or hit Slack's rate limit. 4xx cards are
 * also capped per minute, so a URL scanner cannot bury the 5xx ones.
 *
 * Request and response bodies are sent with secrets and mobile numbers masked (utils/maskBody.js). No query string
 * or IP.
 */

const { setTimeout: sleep } = require('node:timers/promises');
const logger = require('../config/logger');
const prisma = require('../lib/prisma');
const { appVersion } = require('./version');
const { escapeSlack, postToSlack } = require('./slack');
const { maskBody } = require('./maskBody');

const WINDOW_MS = 5 * 60 * 1000;
const MAX_4XX_PER_MINUTE = 20;
const MAX_CRASHES_PER_MINUTE = 10;
const APP_NAME = 'Daily Counter Sales - VMD';

const ICONS = {
    Message: '📝', User: '👤', Path: '🔗', Time: '🕒', Duration: '⏱️', Server: '🖥️', Code: '🔖', Signal: '📶',
    Account: '🔐', Changed: '✏️', Customer: '🧑', Product: '🧴', Shift: '🌅', 'Not submitted': '⏰', Entry: '🧾', 'Paid by': '💳',
    'Business date': '📅', 'Previous date': '↩️', Amount: '💰', 'Cost price': '💲', 'Selling price': '🏷️',
    Scope: '🔓', 'Entries deleted': '🗑️', Settings: '⚙️', Details: '⚠️',
    Page: '📄', 'App build': '📦', Device: '📱', 'Request body': '📤', 'Response body': '📥'
};
const titled = (label) => `${ICONS[label]} *${label}*`;
const field = (label, value) => ({ type: 'mrkdwn', text: `${titled(label)}\n${escapeSlack(value)}` });
const codeBlock = (text) => `\`\`\`${escapeSlack(text)}\`\`\``;

/** Every card opens with the app name, then its own title in bold. */
const heading = (title) => [
    { type: 'header', text: { type: 'plain_text', text: `🥛 ${APP_NAME}`, emoji: true } },
    { type: 'section', text: { type: 'mrkdwn', text: `*${escapeSlack(title)}*` } }
];

const environment = () => process.env.LOKI_ENV || process.env.NODE_ENV || 'development';

function buildAge(iso, now = Date.now()) {
    const built = Date.parse(iso);
    if (Number.isNaN(built)) return '';
    const days = Math.max(0, Math.floor((now - built) / 86_400_000));
    if (days === 0) return ' · built today';
    return ` · ${days} day${days === 1 ? '' : 's'} old`;
}

/** Which deployment sent the card: environment, release, commit and build age. */
const serverLabel = () =>
    `${environment()} · ${appVersion.version} (${appVersion.commit})${buildAge(appVersion.builtAt)}`;

function nowIST() {
    return `${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium' })} IST`;
}

/** A link to the dashboard around the time of the alert; nothing when the address is unset or not a web URL. */
function grafanaLink(base = process.env.GRAFANA_DASHBOARD_URL, at = Date.now()) {
    if (!base || !/^https?:\/\//.test(base) || !URL.canParse(base)) return [];
    const url = new URL(base);
    url.searchParams.set('from', String(at - 15 * 60 * 1000));
    url.searchParams.set('to', String(at + 5 * 60 * 1000));
    url.searchParams.set('var-env', environment());
    return [{ type: 'context', elements: [{ type: 'mrkdwn', text: `<${url.href}|📊 Open in Grafana>` }] }];
}

function detailsOf(req, res, ms) {
    const path = req.originalUrl.split('?')[0];
    const body = res.locals.body;
    return {
        status: res.statusCode,
        method: req.method,
        path,
        route: path.replace(/\/\d{4}-\d{2}-\d{2}(?=\/|$)/g, '/:date').replace(/\/\d+(?=\/|$)/g, '/:id'),
        message: res.locals.errorMessage ?? body?.message ?? res.statusMessage,
        code: body?.code,
        stack: res.locals.errorStack,
        // `code` is the MFA code in a request, but the error code in a response.
        reqBody: maskBody(req.body, ['code']),
        resBody: maskBody(body),
        user: req.user,
        // A refused sign-in has no session, so the attempted username is the only clue.
        attempted: req.user ? undefined : req.body?.username,
        ms,
        time: nowIST()
    };
}

async function whoIs({ user, attempted }) {
    if (!user) return attempted ? `Not signed in (tried "${String(attempted).slice(0, 50)}")` : 'Not signed in';
    const fallback = `${user.role} #${user.id}`;
    try {
        const row = await prisma.user.findUnique({ where: { id: user.id }, select: { username: true } });
        return row?.username ? `${row.username} (${user.role})` : fallback;
    } catch {
        return fallback; // the database may be the thing that failed
    }
}

/** Prisma puts a code excerpt first and the cause on the last line, so keep the cause. */
function causeOf(message) {
    const text = String(message ?? 'No message').trim();
    return /^Invalid `.+` invocation/.test(text) ? text.slice(text.lastIndexOf('\n') + 1) : text;
}

/** Where it failed: the app's own frames, without library and Node internals. */
function appFrames(stack) {
    const frames = stack.split('\n').filter((line) => /^\s+at /.test(line));
    const own = frames.filter((line) => !/node_modules|node:/.test(line));
    return (own.length ? own : frames).slice(0, 8).join('\n').slice(0, 1500);
}

function buildErrorCard(d) {
    const server = d.status >= 500;
    const title = `${server ? '🔴' : '🟠'} ${d.status} ${d.method} ${d.route}`.slice(0, 150);
    const fields = [
        field('Message', causeOf(d.message).slice(0, 500)),
        field('User', d.who),
        field('Path', d.path.slice(0, 200)),
        field('Time', d.time),
        field('Duration', `${d.ms} ms`),
        field('Server', serverLabel())
    ];
    if (d.code) fields.push(field('Code', d.code));
    const blocks = [...heading(title), { type: 'section', fields }];
    for (const [label, text] of [['Request body', d.reqBody], ['Response body', d.resBody]]) {
        // A section holds at most 3000 characters, and escaping can lengthen the text.
        if (text) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `${titled(label)}\n${codeBlock(text.slice(0, 1000))}` } });
    }
    if (server && d.stack) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: codeBlock(appFrames(d.stack)) } });
    if (d.note) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: d.note }] });
    blocks.push(...grafanaLink());
    return { text: title, attachments: [{ color: server ? '#e01e5a' : '#ecb22e', blocks }] };
}

function createErrorAlerter({ send }) {
    const open = new Map(); // key → { repeats, last }
    let minuteStart = 0;
    let sent4xx = 0;
    let dropped4xx = 0;

    async function deliver(details, note) {
        try {
            await send(buildErrorCard({ ...details, who: await whoIs(details), note }));
        } catch (err) {
            logger.warn(`Slack error alert: ${err.message}`);
        }
    }

    return function alert(details) {
        const key = `${details.status} ${details.method} ${details.route}`;
        const seen = open.get(key);
        if (seen) {
            seen.repeats += 1;
            seen.last = details;
            return undefined;
        }

        let note;
        if (details.status < 500) {
            if (Date.now() - minuteStart >= 60_000) {
                minuteStart = Date.now();
                sent4xx = 0;
            }
            if (sent4xx >= MAX_4XX_PER_MINUTE) {
                dropped4xx += 1;
                return undefined;
            }
            sent4xx += 1;
            if (dropped4xx) note = `${dropped4xx} other 4xx response(s) were not sent (limit ${MAX_4XX_PER_MINUTE} a minute). See Grafana.`;
            dropped4xx = 0;
        }

        const entry = { repeats: 0 };
        open.set(key, entry);
        setTimeout(() => {
            open.delete(key);
            if (entry.repeats) void deliver(entry.last, `Happened ${entry.repeats} more time(s) in the last 5 minutes. Latest shown.`);
        }, WINDOW_MS).unref();
        return deliver(details, note);
    };
}

/** `state` is 'started' or 'stopped'. */
function buildServerCard(state, signal) {
    const started = state === 'started';
    const title = started ? '🟢 Server started' : '⚫ Server stopping';
    const fields = [field('Server', serverLabel()), field('Time', nowIST())];
    if (signal) fields.push(field('Signal', signal));
    return {
        text: title,
        attachments: [{
            color: started ? '#2eb67d' : '#868686',
            blocks: [...heading(title), { type: 'section', fields }, ...grafanaLink()]
        }]
    };
}

/** The crash report comes from a public endpoint, so every value in it is escaped. */
function buildCrashCard({ message, stack, page, version, device, username }) {
    const blocks = [
        ...heading('💥 Frontend crash'),
        {
            type: 'section',
            fields: [
                field('Message', String(message).slice(0, 500)),
                field('User', username || 'Not signed in'),
                field('Page', String(page || 'unknown').slice(0, 200)),
                field('Time', nowIST()),
                field('App build', version || 'unknown'),
                field('Server', serverLabel()),
                field('Device', String(device || 'unknown').slice(0, 60))
            ]
        }
    ];
    if (stack) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: codeBlock(String(stack).slice(0, 1000)) } });
    blocks.push(...grafanaLink());
    return { text: '💥 Frontend crash', attachments: [{ color: '#e01e5a', blocks }] };
}

const rupees = (n) => (n === undefined || n === null ? undefined : `₹${Number(n).toLocaleString('en-IN')}`);

/** `before → after`, one value when only one side exists, undefined when neither does. */
const change = (before, after) => [before, after].filter((v) => v !== undefined).join(' → ') || undefined;

/** A change someone should check: `title` comes from riskOf(), `d` holds the audit line's fields. */
function buildRiskCard(title, d) {
    const values = [
        ['User', d.user ? `${d.user} (${d.role ?? 'unknown'})` : undefined],
        ['Account', d.account ? `${d.account}${d.accountRole ? ` (${d.accountRole})` : ''}` : undefined],
        ['Changed', d.changed],
        ['Customer', d.customer],
        ['Product', d.product],
        ['Shift', d.shift],
        ['Not submitted', d.unsubmitted],
        ['Entry', d.entryType],
        ['Paid by', d.paymentMode],
        ['Business date', d.businessDate],
        ['Previous date', d.previousDate === d.businessDate ? undefined : d.previousDate],
        ['Amount', change(rupees(d.oldAmount), rupees(d.newAmount))],
        ['Cost price', change(rupees(d.oldCostPrice), rupees(d.newCostPrice))],
        ['Selling price', change(rupees(d.oldSellingPrice), rupees(d.newSellingPrice))],
        ['Scope', d.scope],
        ['Entries deleted', d.entriesDeleted],
        ['Settings', d.settings],
        ['Time', nowIST()],
        ['Server', serverLabel()]
    ].filter(([, value]) => value !== undefined && value !== null);
    const blocks = [...heading(`🚨 ${title}`), { type: 'section', fields: values.map(([label, value]) => field(label, value)) }];
    if (d.lines?.length) {
        const text = escapeSlack(d.lines.join('\n').slice(0, 1000));
        blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `${titled('Details')}\n${text}` } });
    }
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: 'Check that this is genuine.' }] });
    blocks.push(...grafanaLink());
    return { text: `🚨 ${title}`, attachments: [{ color: '#e8710a', blocks }] };
}

/** The same crash on the same page is sent once per 5 minutes, and at most 10 crash cards go out a minute. */
function createCrashAlerter({ send }) {
    const recent = new Set();
    let minuteStart = 0;
    let sent = 0;

    return async function alertCrash(report) {
        const key = `${report.page} ${report.message}`;
        if (recent.has(key)) return;
        if (Date.now() - minuteStart >= 60_000) {
            minuteStart = Date.now();
            sent = 0;
        }
        if (sent >= MAX_CRASHES_PER_MINUTE) return;
        sent += 1;
        recent.add(key);
        setTimeout(() => recent.delete(key), WINDOW_MS).unref();
        try {
            await send(buildCrashCard(report));
        } catch (err) {
            logger.warn(`Slack crash alert: ${err.message}`);
        }
    };
}

const webhook = process.env.SLACK_ALERT_WEBHOOK_URL || process.env.SLACK_WEBHOOK_URL;
const enabled = Boolean(process.env.SLACK_ERROR_ALERTS_ENABLED === 'true' && webhook);
const alert = createErrorAlerter({ send: (card) => postToSlack(card, webhook) });
const crashAlert = createCrashAlerter({ send: (card) => postToSlack(card, webhook) });

async function alertClientCrash(report) {
    if (enabled) await crashAlert(report);
}

// One at a time, a second apart: a burst of edits sends a card each, and Slack limits the rate.
let riskQueue = Promise.resolve();

/** Never rejects. */
function alertRisk(title, details) {
    if (!enabled) return riskQueue;
    const card = buildRiskCard(title, details);
    riskQueue = riskQueue
        .then(() => postToSlack(card, webhook))
        .catch((err) => logger.warn(`Slack risk alert: ${err.message}`))
        .then(() => sleep(1000, undefined, { ref: false }));
    return riskQueue;
}

/** Never rejects. Await it on shutdown, or the process exits before the card is sent. */
async function alertServer(state, signal) {
    if (!enabled) return;
    try {
        await postToSlack(buildServerCard(state, signal), webhook);
    } catch (err) {
        logger.warn(`Slack server alert: ${err.message}`);
    }
}

/** Mounted before CORS and the rate limiters, so their refusals are alerted too. */
function errorAlertMiddleware(req, res, next) {
    if (enabled) {
        const started = Date.now();
        res.on('finish', () => {
            if (res.statusCode >= 400) void alert(detailsOf(req, res, Date.now() - started));
        });
    }
    next();
}

module.exports = {
    errorAlertMiddleware, alertServer, alertClientCrash, alertRisk, alertsEnabled: enabled,
    createErrorAlerter, createCrashAlerter, buildAge, grafanaLink, buildErrorCard, buildServerCard, buildCrashCard,
    buildRiskCard, detailsOf
};
