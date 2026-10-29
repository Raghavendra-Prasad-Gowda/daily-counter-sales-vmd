const express = require('express');
const controller = require('../controllers/mfa.controller');
const { verifyToken, isSuperAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

// Self-service MFA for the calling super admin — never takes a target :id.
router.get('/status', [verifyToken, isSuperAdmin], controller.getStatus);
router.post('/setup', [verifyToken, isSuperAdmin], controller.setup);
router.post('/confirm', [verifyToken, isSuperAdmin], controller.confirm);
router.post('/disable', [verifyToken, isSuperAdmin], controller.disable);

module.exports = router;
