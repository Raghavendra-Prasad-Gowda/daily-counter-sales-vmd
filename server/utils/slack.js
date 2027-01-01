'use strict';

/** Slack incoming-webhook helpers for the alerts (utils/errorAlerts.js). */

/** Stops untrusted text from pinging the channel, adding links or breaking out of a code block. */
function escapeSlack(v) {
    if (v === undefined || v === null) return '';
    return String(v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/```/g, "'''");
}

async function postToSlack(payload, url) {
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw new Error(`Slack responded ${res.status}: ${await res.text()}`);
}

module.exports = { escapeSlack, postToSlack };
