const express = require('express');
const router = express.Router();
const controller = require('../controllers/inventory.controller');
const { verifyToken, isAdmin } = require('../middleware/auth.middleware');

router.get('/daily/:date', verifyToken, controller.getDailyInventory);
router.get('/daily/:date/aggregate', [verifyToken, isAdmin], controller.getAggregatedInventory);
router.get('/daily/:date/shifts-summary', [verifyToken, isAdmin], controller.getShiftsSummary);
router.get('/range/aggregate', [verifyToken, isAdmin], controller.getRangeAggregatedInventory);
router.post('/daily', verifyToken, controller.upsertInventory);

module.exports = router;
