const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const controller = require('../controllers/users.controller');
const mfaController = require('../controllers/mfa.controller');
const { verifyToken, isAdmin, isSuperAdmin } = require('../middleware/auth.middleware');

const resetPasswordLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 20,
    message: 'Too many password reset attempts, please try again after an hour'
});

router.get('/', [verifyToken, isAdmin], controller.getAllUsers);
router.put('/:id', [verifyToken, isAdmin], controller.updateUser);
router.post('/:id/reset-password', [resetPasswordLimiter, verifyToken, isAdmin], controller.resetPassword);
router.put('/:id/mfa-required', [verifyToken, isSuperAdmin], mfaController.setRequired);
router.delete('/:id', [verifyToken, isAdmin], controller.deleteUser);

module.exports = router;
