const express = require('express');
const router = express.Router();
const controller = require('../controllers/reports.controller');
const { verifyToken, isAdmin } = require('../middleware/auth.middleware');

router.get('/daily/:date', verifyToken, controller.getDailyReport);
router.get('/daily/:fromDate/:toDate', verifyToken, controller.getDateRangeReport);
router.get('/salespersons/:fromDate/:toDate', [verifyToken, isAdmin], controller.getSalespersonReport);

module.exports = router;
