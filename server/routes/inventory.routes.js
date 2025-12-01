const express = require('express');
const router = express.Router();
const controller = require('../controllers/inventory.controller');
const { verifyToken } = require('../middleware/auth.middleware');

router.get('/daily/:date', verifyToken, controller.getDailyInventory);
router.get('/daily/:date/aggregate', verifyToken, controller.getAggregatedInventory);
router.post('/daily', verifyToken, controller.upsertInventory);

module.exports = router;
