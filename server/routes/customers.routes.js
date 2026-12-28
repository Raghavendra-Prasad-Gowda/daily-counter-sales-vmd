const express = require('express');
const router = express.Router();
const controller = require('../controllers/customers.controller');
const { verifyToken, isAdmin, isSuperAdmin } = require('../middleware/auth.middleware');

// Customer credit ledger is admin-only — enforced at route level.
router.get('/', [verifyToken, isAdmin], controller.getCustomers);
router.get('/daily-summary', [verifyToken, isAdmin], controller.getDailySummary);
router.get('/daily-summary/by-salesperson', [verifyToken, isAdmin], controller.getDailySummaryBySalesperson);
router.get('/report', [verifyToken, isAdmin], controller.getCustomerReport);
router.post('/', [verifyToken, isAdmin], controller.createCustomer);
router.patch('/reorder', [verifyToken, isAdmin], controller.reorderCustomers);
// Irreversible: wipes ledger history.
router.post('/reset', [verifyToken, isSuperAdmin], controller.resetCredit);
router.post('/entries/bulk', [verifyToken, isAdmin], controller.createBulkLedgerEntries);
router.put('/:id', [verifyToken, isAdmin], controller.updateCustomer);
router.delete('/:id', [verifyToken, isAdmin], controller.deleteCustomer);
router.patch('/:id/restore', [verifyToken, isAdmin], controller.restoreCustomer);
router.get('/:id/statement', [verifyToken, isAdmin], controller.getCustomerStatement);
router.get('/:id/ledger', [verifyToken, isAdmin], controller.getCustomerLedger);
router.post('/:id/entries', [verifyToken, isAdmin], controller.createLedgerEntry);
router.put('/:id/entries/:entryId', [verifyToken, isAdmin], controller.updateLedgerEntry);
router.delete('/:id/entries/:entryId', [verifyToken, isAdmin], controller.deleteLedgerEntry);

module.exports = router;
