// jobs/scheduledSync.job.js
const cron = require("node-cron");
const BaseController = require("../controllers/base.controller");
const AuthService = require("../services/auth.service");
const EmailService = require("../services/email.service");
const JobLog = require("../models/jobLog.model");

// Import all models
const Invoice = require("../models/invoice.model");
const SalesOrder = require("../models/order.model");
const Payment = require("../models/payment.model");
const CreditNote = require("../models/creditnotes.model");
const Return = require("../models/returns.model");
const Purchase = require("../models/Purchase");

class ScheduledSyncJob {
  constructor() {
    this.isRunning = false;
    this.retryAttempts = 3;
    this.retryDelay = 5000; // 5 seconds
  }

  async executeWithRetry(operation, maxRetries = this.retryAttempts) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        console.error(`Attempt ${attempt} failed:`, error.message);

        if (attempt === maxRetries) {
          throw error;
        }

        // Wait before retry
        await new Promise((resolve) =>
          setTimeout(resolve, this.retryDelay * attempt)
        );
      }
    }
  }

  async runScheduledSync() {
    if (this.isRunning) {
      console.log("Sync job already running, skipping...");
      return;
    }

    this.isRunning = true;
    let masterJobLog = null;

    try {
      console.log("🚀 Starting scheduled sync job...");

      // Create master job log
      masterJobLog = await JobLog.createJob({
        jobType: "SCHEDULED_SYNC",
        triggeredBy: "CRON",
        endpoint: "All",
        modelName: "All",
        userInfo: { system: "cron-scheduler" },
      });

      await masterJobLog.addLog("INFO", "Starting scheduled sync job");

      // Step 1: Ensure valid authentication
      await masterJobLog.addLog("INFO", "Authenticating with SAP B1...");
      await this.executeWithRetry(async () => {
        const session = await AuthService.getValidSession();
        if (!session) {
          throw new Error("Failed to authenticate with SAP B1");
        }
      });
      await masterJobLog.addLog("INFO", "Authentication successful");

      // Define sync tasks in order
      const syncTasks = [
        {
          model: Invoice,
          endpoint: "Invoices",
          jobType: "INVOICE_SYNC",
          name: "Invoices",
        },
        {
          model: SalesOrder,
          endpoint: "Orders",
          jobType: "ORDER_SYNC",
          name: "Sales Orders",
        },
        {
          model: Payment,
          endpoint: "IncomingPayments",
          jobType: "PAYMENT_SYNC",
          name: "Payments",
        },
        {
          model: CreditNote,
          endpoint: "CreditNotes",
          jobType: "CREDITNOTE_SYNC",
          name: "Credit Notes",
        },
        {
          model: Return,
          endpoint: "Returns",
          jobType: "RETURN_SYNC",
          name: "Returns",
        },
        {
          model: Purchase,
          endpoint: "PurchaseOrders",
          jobType: "PURCHASE_SYNC",
          name: "Purchase Orders",
        },
      ];

      const results = [];
      let totalErrors = 0;
      let totalCreated = 0;
      let totalProcessed = 0;

      // Execute sync tasks sequentially
      for (const task of syncTasks) {
        try {
          await masterJobLog.addLog("INFO", `Starting sync for ${task.name}`);
          console.log(`📊 Syncing ${task.name}...`);

          const result = await this.executeWithRetry(async () => {
            return await BaseController.syncData(
              task.model,
              task.endpoint,
              task.jobType,
              "CRON",
              { system: "cron-scheduler" },
              masterJobLog.jobId
            );
          });

          await masterJobLog.addLog(
            "INFO",
            `✅ Completed sync for ${task.name}`,
            {
              stats: result.stats,
              errors: result.errors?.length || 0,
            }
          );

          results.push({
            ...result,
            endpoint: task.endpoint,
            name: task.name,
            success: true,
          });

          if (result.stats) {
            totalCreated += result.stats.created || 0;
            totalProcessed += result.stats.totalProcessed || 0;
            totalErrors += result.stats.errors || 0;
          }

          console.log(
            `✅ ${task.name} completed: ${
              result.stats?.created || 0
            } created, ${result.stats?.skipped || 0} skipped`
          );
        } catch (error) {
          const errorMsg = `❌ Failed sync for ${task.name}: ${error.message}`;
          await masterJobLog.addLog("ERROR", errorMsg);
          console.error(errorMsg);

          results.push({
            endpoint: task.endpoint,
            name: task.name,
            error: error.message,
            success: false,
          });
          totalErrors++;
        }
      }

      // Prepare final statistics
      const masterStats = {
        totalSyncTasks: syncTasks.length,
        totalProcessed,
        totalCreated,
        totalErrors,
        completedTasks: results.filter((r) => r.success).length,
        failedTasks: results.filter((r) => !r.success).length,
        duration: Date.now() - masterJobLog.startTime,
      };

      await masterJobLog.complete(masterStats);
      await masterJobLog.addLog(
        "INFO",
        `✅ Completed scheduled sync with stats: ${JSON.stringify(masterStats)}`
      );

      console.log("🎉 Scheduled sync completed successfully");

      // Send email report
      await this.sendEmailReport(masterJobLog, results, masterStats);

      return {
        success: true,
        jobId: masterJobLog.jobId,
        stats: masterStats,
        results,
      };
    } catch (error) {
      const errorMsg = `💥 Critical error in scheduled sync: ${error.message}`;
      console.error(errorMsg, error);

      if (masterJobLog) {
        await masterJobLog.fail(errorMsg);
      }

      // Send error email
      await this.sendErrorEmail(error, masterJobLog);

      throw error;
    } finally {
      this.isRunning = false;
    }
  }

  async sendEmailReport(jobLog, results, stats) {
    try {
      const emailData = {
        jobId: jobLog.jobId,
        startTime: jobLog.startTime,
        endTime: jobLog.endTime,
        duration: stats.duration,
        status: jobLog.status,
        stats,
        results,
        period: results[0]?.stats?.period || "N/A",
      };

      await EmailService.sendSyncReport(emailData);
      console.log("📧 Email report sent successfully");
    } catch (emailError) {
      console.error("📧 Failed to send email report:", emailError.message);
    }
  }

  async sendErrorEmail(error, jobLog) {
    try {
      await EmailService.sendErrorReport({
        error: error.message,
        stack: error.stack,
        jobId: jobLog?.jobId,
        timestamp: new Date(),
      });
      console.log("📧 Error email sent successfully");
    } catch (emailError) {
      console.error("📧 Failed to send error email:", emailError.message);
    }
  }

  // Initialize cron job
  init() {
    // Run every day at 4:00 AM
    cron.schedule(
      "0 4 * * *",
      () => {
        console.log("⏰ Cron job triggered at 4:00 AM");
        this.runScheduledSync().catch((error) => {
          console.error("💥 Unhandled error in scheduled sync:", error);
        });
      },
      {
        scheduled: true,
        timezone: "UTC",
      }
    );

    console.log(
      "⏰ Scheduled sync job initialized - will run daily at 4:00 AM UTC"
    );
  }

  // Manual trigger for testing
  async manualTrigger() {
    console.log("🔧 Manual sync trigger initiated");
    return await this.runScheduledSync();
  }
}

module.exports = new ScheduledSyncJob();
