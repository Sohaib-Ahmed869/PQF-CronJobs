const cron = require("node-cron");
const BaseController = require("../controllers/base.controller");
const Invoice = require("../models/invoice.model");
const Payment = require("../models/payment.model");
const CreditNote = require("../models/creditnotes.model");
const Return = require("../models/returns.model");
const Order = require("../models/order.model");
const Purchase = require("../models/Purchase");
const AuthService = require("../services/auth.service");
const JobLog = require("../models/jobLog.model");

const scheduledSync = async () => {
  let masterJobLog = null;

  try {
    console.log("Starting scheduled sync at", new Date().toISOString());

    // Create master job log for the scheduled sync
    masterJobLog = await JobLog.createJob({
      jobType: "SCHEDULED_SYNC",
      triggeredBy: "CRON",
      endpoint: "Multiple",
      modelName: "Multiple",
    });

    await masterJobLog.addLog("INFO", "Starting scheduled sync job");

    const syncTasks = [
      { model: Invoice, endpoint: "Invoices", jobType: "INVOICE_SYNC" },
      { model: Payment, endpoint: "IncomingPayments", jobType: "PAYMENT_SYNC" },
      {
        model: CreditNote,
        endpoint: "CreditNotes",
        jobType: "CREDITNOTE_SYNC",
      },
      { model: Return, endpoint: "Returns", jobType: "RETURN_SYNC" },
      { model: Order, endpoint: "Orders", jobType: "ORDER_SYNC" },
      // { model: Purchase, endpoint: "Purchases", jobType: "PURCHASE_SYNC" },
    ];

    const results = [];
    let totalErrors = 0;
    let totalCreated = 0;
    let totalProcessed = 0;

    // Run all syncs in parallel but track them individually
    const syncPromises = syncTasks.map(async (task) => {
      try {
        await masterJobLog.addLog("INFO", `Starting sync for ${task.endpoint}`);

        const result = await BaseController.syncData(
          task.model,
          task.endpoint,
          task.jobType,
          "CRON"
        );

        await masterJobLog.addLog(
          "INFO",
          `Completed sync for ${task.endpoint}`,
          {
            stats: result.stats,
            errors: result.errors?.length || 0,
          }
        );

        return { ...result, endpoint: task.endpoint };
      } catch (error) {
        await masterJobLog.addLog(
          "ERROR",
          `Failed sync for ${task.endpoint}: ${error.message}`
        );
        return {
          endpoint: task.endpoint,
          error: error.message,
          failed: true,
        };
      }
    });

    const syncResults = await Promise.allSettled(syncPromises);

    // Process results
    syncResults.forEach((result, index) => {
      const task = syncTasks[index];

      if (result.status === "fulfilled") {
        const syncResult = result.value;
        results.push(syncResult);

        if (!syncResult.failed && syncResult.stats) {
          totalCreated += syncResult.stats.created || 0;
          totalProcessed += syncResult.stats.totalProcessed || 0;
          totalErrors += syncResult.stats.errors || 0;
        }
      } else {
        results.push({
          endpoint: task.endpoint,
          error: result.reason.message,
          failed: true,
        });
        totalErrors++;
      }
    });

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
      `Completed scheduled sync with stats: ${JSON.stringify(masterStats)}`
    );

    console.log("Completed scheduled sync at", new Date().toISOString());
    console.log("Sync Results:", masterStats);
  } catch (error) {
    console.error("Error in scheduled sync:", error);

    if (masterJobLog) {
      await masterJobLog.fail(`Scheduled sync failed: ${error.message}`);
    }
  }
};

// Schedule job to run at 11 PM daily
const initScheduledJobs = () => {
  cron.schedule("0 23 * * *", scheduledSync);
  console.log("Scheduled sync job initialized for 11:00 PM daily");
};

module.exports = { initScheduledJobs };
