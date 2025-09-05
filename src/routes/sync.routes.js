// File: src/routes/sync.routes.js
const express = require('express');
const router = express.Router();
const DocumentControllers = require('../controllers/document.controller');

router.post('/sync/invoices', DocumentControllers.syncInvoices);
router.post('/sync/payments', DocumentControllers.syncPayments);
router.post('/sync/creditnotes', DocumentControllers.syncCreditNotes);
router.post('/sync/returns', DocumentControllers.syncReturns);
router.post('/sync/purchases', DocumentControllers.syncPurchases);
router.post('/sync/all', DocumentControllers.syncAll);

module.exports = router;