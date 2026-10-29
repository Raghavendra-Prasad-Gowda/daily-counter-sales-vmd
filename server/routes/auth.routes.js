const express = require('express');
const rateLimit = require('express-rate-limit');
const controller = require('../controllers/auth.controller');
const { verifyToken, isAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

// Guards code-guessing independently of the login limiter in app.js (which
// only covers POST /login). Each MFA endpoint gets its OWN limiter instance so
// a burst against one doesn't eat another's budget. verify/confirm accept a
// guessable code and share the stricter budget; setup-required only returns a
// QR code, so it gets a lighter limit against secret-regeneration spam.
const codeGuessLimiterOpts = {
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many MFA attempts. Please log in again.' }
};
const mfaVerifyLimiter = rateLimit(codeGuessLimiterOpts);
const mfaConfirmRequiredLimiter = rateLimit(codeGuessLimiterOpts);
const mfaSetupRequiredLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many requests. Please log in again.' }
});

router.post('/register', [verifyToken, isAdmin], controller.register);
router.post('/login', controller.login);
router.post('/mfa/verify', mfaVerifyLimiter, controller.mfaLogin);
router.post('/mfa/setup-required', mfaSetupRequiredLimiter, controller.mfaSetupRequired);
router.post('/mfa/confirm-required', mfaConfirmRequiredLimiter, controller.mfaConfirmRequired);
router.post('/logout', verifyToken, controller.logout);

module.exports = router;
