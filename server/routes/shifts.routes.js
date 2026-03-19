const express = require('express');
const router = express.Router();
const { getShifts } = require('../controllers/shift.controller');
const { verifyToken } = require('../middleware/auth.middleware');

router.get('/', verifyToken, getShifts);

module.exports = router;
