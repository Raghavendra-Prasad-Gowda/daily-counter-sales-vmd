const express = require('express');
const router = express.Router();
const controller = require('../controllers/rates.controller');
const { verifyToken, isAdmin } = require('../middleware/auth.middleware');

router.get('/', verifyToken, controller.getRates);
router.post('/', [verifyToken, isAdmin], controller.createRate);
router.put('/:id', [verifyToken, isAdmin], controller.updateRate);
router.delete('/:id', [verifyToken, isAdmin], controller.deactivateRate);

module.exports = router;
