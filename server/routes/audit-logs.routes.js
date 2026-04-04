const express = require('express');
const router = express.Router();
const controller = require('../controllers/audit-logs.controller');
const { verifyToken, isSuperAdmin } = require('../middleware/auth.middleware');

// All audit log routes require super-admin access — enforced at route level.
router.get('/', [verifyToken, isSuperAdmin], controller.getAuditLogs);
router.get('/filters', [verifyToken, isSuperAdmin], controller.getFilterOptions);

module.exports = router;
