const express = require('express');
const router = express.Router();
const controller = require('../controllers/settings.controller');
const { verifyToken, isAdmin } = require('../middleware/auth.middleware');

// Profile routes (all authenticated users)
router.get('/profile', verifyToken, controller.getProfile);
router.put('/profile', verifyToken, controller.updateProfile);
router.post('/change-password', verifyToken, controller.changePassword);

// App settings routes (admin only)
router.get('/app', verifyToken, controller.getAppSettings);
router.put('/app', verifyToken, isAdmin, controller.updateAppSettings);

module.exports = router;
