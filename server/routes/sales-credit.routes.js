const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const controller = require('../controllers/sales-credit.controller');
const { verifyToken, isSalesperson } = require('../middleware/auth.middleware');
const { limitFromEnv } = require('../utils/rateLimitConfig');

// Salesperson customer credit: read customers + ledger, create entries, edit / delete their own while the date is open. No customer changes.
// Money-recording writes are also limited per user (not per IP — shop devices share one).
const entryLimiter = rateLimit({
    windowMs: 60 * 1000,
    // 20/minute in production. Staging may raise it with SALES_CREDIT_RATE_LIMIT for the automation suite.
    max: limitFromEnv('SALES_CREDIT_RATE_LIMIT', 20),
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `user-${req.user.id}`,
    validate: { keyGeneratorIpFallback: false },
    message: { message: 'Too many entries too quickly. Please wait a minute.' }
});

router.get('/customers', [verifyToken, isSalesperson], controller.getCustomers);
router.get('/daily-summary', [verifyToken, isSalesperson], controller.getDailySummary);
router.get('/report', [verifyToken, isSalesperson], controller.getReport);
router.get('/customers/:id/ledger', [verifyToken, isSalesperson], controller.getCustomerLedger);
router.post('/customers/:id/entries', [verifyToken, isSalesperson, entryLimiter], controller.createEntry);
// A whole batch counts as one request against the limit.
router.post('/entries/bulk', [verifyToken, isSalesperson, entryLimiter], controller.createBulkEntries);
router.put('/customers/:id/entries/:entryId', [verifyToken, isSalesperson, entryLimiter], controller.updateEntry);
router.delete('/customers/:id/entries/:entryId', [verifyToken, isSalesperson, entryLimiter], controller.deleteEntry);

module.exports = router;
