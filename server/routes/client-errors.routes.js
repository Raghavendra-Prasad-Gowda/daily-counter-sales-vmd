'use strict';

const express = require('express');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const prisma = require('../lib/prisma');
const logger = require('../config/logger');
const asyncHandler = require('../middleware/asyncHandler');
const { alertClientCrash } = require('../utils/errorAlerts');
const { validate, schemas } = require('../utils/validate');

const router = express.Router();

// Public and unauthenticated, so it needs its own limit or anyone could fill the logs. It is a best-effort beacon:
// over the limit it still answers 200, so the reporting page never sees an error.
const clientErrorLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    statusCode: 200,
    message: { success: true }
});

/** The signed-in username when the report carries a valid session, else null. */
async function usernameOf(req) {
    const token = req.cookies?.token || req.headers.authorization?.split(' ')[1];
    if (!token) return null;
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded.mfaPending) return null;
        const user = await prisma.user.findUnique({ where: { id: decoded.id }, select: { username: true } });
        return user?.username ?? null;
    } catch {
        return null; // no valid session: report anonymously
    }
}

// POST /api/errors/client — crash reports from the web app
router.post('/client', clientErrorLimiter, asyncHandler(async (req, res) => {
    const data = validate(schemas.reportClientError, req, res);
    if (!data) return;
    const { message, stack, page, version, device } = data;
    const username = await usernameOf(req);

    logger.warn('Client error', { error: message, stack, page, clientVersion: version, device, username });
    void alertClientCrash({ message, stack, page, version, device, username });
    res.json({ success: true });
}));

module.exports = router;
