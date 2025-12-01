const express = require('express');
const router = express.Router();
const controller = require('../controllers/inventory-lock.controller');
const { verifyToken, isAdmin } = require('../middleware/auth.middleware');

router.get('/:date', verifyToken, controller.getLockStatus);
router.post('/:date', verifyToken, isAdmin, controller.lockInventory);
router.delete('/:date', verifyToken, isAdmin, controller.unlockInventory);

module.exports = router;
