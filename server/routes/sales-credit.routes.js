const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const controller = require('../controllers/sales-credit.controller');
const { verifyToken, isSalesperson } = require('../middleware/auth.middleware');

// Salesperson customer credit: read customers + ledger, create entries. No edit, no delete, no customer changes.
// Money-recording writes are also limited per user (not per IP — shop devices share one).
const entryLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `user-${req.user.id}`,
    validate: { keyGeneratorIpFallback: false },
    message: { message: 'Too many entries too quickly. Please wait a minute.' }
});

router.get('/customers', [verifyToken, isSalesperson], controller.getCustomers);
router.get('/daily-summary', [verifyToken, isSalesperson], controller.getDailySummary);
router.get('/customers/:id/ledger', [verifyToken, isSalesperson], controller.getCustomerLedger);
router.post('/customers/:id/entries', [verifyToken, isSalesperson, entryLimiter], controller.createEntry);

module.exports = router;
