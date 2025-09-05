const BaseController = require("./base.controller");
const Invoice = require("../models/invoice.model");
const Payment = require("../models/payment.model");
const CreditNote = require("../models/creditnotes.model");
const Return = require("../models/returns.model");
const Purchase = require("../models/Purchase");

const getUserInfo = (req) => {
  return {
    ip: req.ip || req.connection.remoteAddress,
    userAgent: req.get("User-Agent"),
  };
};

class DocumentControllers {
  static async syncInvoices(req, res) {
    try {
      const userInfo = getUserInfo(req);
      const result = await BaseController.syncData(
        Invoice,
        "Invoices",
        "INVOICE_SYNC",
        "MANUAL",
        userInfo
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  static async syncPayments(req, res) {
    try {
      const userInfo = getUserInfo(req);
      const result = await BaseController.syncData(
        Payment,
        "IncomingPayments",
        "PAYMENT_SYNC",
        "MANUAL",
        userInfo
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  static async syncCreditNotes(req, res) {
    try {
      const userInfo = getUserInfo(req);
      const result = await BaseController.syncData(
        CreditNote,
        "CreditNotes",
        "CREDITNOTE_SYNC",
        "MANUAL",
        userInfo
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  static async syncReturns(req, res) {
    try {
      const userInfo = getUserInfo(req);
      const result = await BaseController.syncData(
        Return,
        "Returns",
        "RETURN_SYNC",
        "MANUAL",
        userInfo
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  static async syncPurchases(req, res) {
    try {
      const userInfo = getUserInfo(req);
      const result = await BaseController.syncData(
        Purchase,
        "Purchases",
        "PURCHASE_SYNC",
        "MANUAL",
        userInfo
      );
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }

  static async syncAll(req, res) {
    try {
      const userInfo = getUserInfo(req);

      // Create a master job log for the manual sync all
      const JobLog = require("../models/jobLog.model");
      const masterJobLog = await JobLog.createJob({
        jobType: "MANUAL_SYNC",
        triggeredBy: "MANUAL",
        endpoint: "All",
        modelName: "All",
        userInfo,
      });

      await masterJobLog.addLog(
        "INFO",
        "Starting manual sync for all document types"
      );

      const syncTasks = [
        { model: Invoice, endpoint: "Invoices", jobType: "INVOICE_SYNC" },
        {
          model: Payment,
          endpoint: "IncomingPayments",
          jobType: "PAYMENT_SYNC",
        },
        {
          model: CreditNote,
          endpoint: "CreditNotes",
          jobType: "CREDITNOTE_SYNC",
        },
        { model: Return, endpoint: "Returns", jobType: "RETURN_SYNC" },
        // { model: Purchase, endpoint: "Purchases", jobType: "PURCHASE_SYNC" },
      ];

      const results = [];
      let totalErrors = 0;
      let totalCreated = 0;
      let totalProcessed = 0;

      // Run syncs sequentially to avoid parallel save conflicts
      for (const task of syncTasks) {
        try {
          await masterJobLog.addLog(
            "INFO",
            `Starting sync for ${task.endpoint}`
          );

          const result = await BaseController.syncData(
            task.model,
            task.endpoint,
            task.jobType,
            "MANUAL",
            userInfo,
            masterJobLog.jobId
          );

          await masterJobLog.addLog(
            "INFO",
            `Completed sync for ${task.endpoint}`,
            {
              stats: result.stats,
              errors: result.errors?.length || 0,
            }
          );

          results.push({ ...result, endpoint: task.endpoint });

          if (result.stats) {
            totalCreated += result.stats.created || 0;
            totalProcessed += result.stats.totalProcessed || 0;
            totalErrors += result.stats.errors || 0;
          }
        } catch (error) {
          await masterJobLog.addLog(
            "ERROR",
            `Failed sync for ${task.endpoint}: ${error.message}`
          );
          results.push({
            endpoint: task.endpoint,
            error: error.message,
            failed: true,
          });
          totalErrors++;
        }
      }

      const masterStats = {
        totalSyncTasks: syncTasks.length,
        totalProcessed,
        totalCreated,
        totalErrors,
        completedTasks: results.filter((r) => !r.failed).length,
        failedTasks: results.filter((r) => r.failed).length,
      };

      await masterJobLog.complete(masterStats);
      await masterJobLog.addLog(
        "INFO",
        `Completed manual sync all with stats: ${JSON.stringify(masterStats)}`
      );

      res.json({
        jobId: masterJobLog.jobId,
        message: "Manual sync completed for all document types",
        stats: masterStats,
        results: results,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
}

module.exports = DocumentControllers;
