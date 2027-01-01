/**
 * Today's calendar day in India (YYYY-MM-DD). The server clock is UTC on Render, so between 00:00 and 05:30 IST
 * the UTC date is still yesterday: never judge "today" from it.
 */
const getIndiaDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

module.exports = { getIndiaDate };
