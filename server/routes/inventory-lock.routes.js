const express = require('express');
const router = express.Router();
const controller = require('../controllers/inventory-lock.controller');
const shiftLockController = require('../controllers/shift-lock.controller');
const { verifyToken, isAdmin } = require('../middleware/auth.middleware');

// Shift-level lock routes (must be declared BEFORE /:date to avoid route shadowing)
router.get('/shift-lock/:date', verifyToken, shiftLockController.getShiftLockStatus);
router.post('/shift-lock/:date/:shiftId', verifyToken, isAdmin, shiftLockController.lockShift);
router.delete('/shift-lock/:date/:shiftId', verifyToken, isAdmin, shiftLockController.unlockShift);

// Day-level lock (existing)
router.get('/:date', verifyToken, controller.getLockStatus);
router.post('/:date', verifyToken, isAdmin, controller.lockInventory);
router.delete('/:date', verifyToken, isAdmin, controller.unlockInventory);

module.exports = router;
