const express = require('express');
const rateLimit = require('express-rate-limit');
const controller = require('../controllers/client-errors.controller');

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

router.post('/client', clientErrorLimiter, controller.reportClientError);

module.exports = router;
