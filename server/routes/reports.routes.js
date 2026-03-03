const express = require('express');
const router = express.Router();
const controller = require('../controllers/reports.controller');
const { verifyToken } = require('../middleware/auth.middleware');

router.get('/daily/:date', verifyToken, controller.getDailyReport);
router.get('/daily/:fromDate/:toDate', verifyToken, controller.getDateRangeReport);

module.exports = router;
