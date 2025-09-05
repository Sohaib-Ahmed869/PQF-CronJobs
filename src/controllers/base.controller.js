const AuthService = require("../services/auth.service");
const JobLog = require("../models/jobLog.model");
const config = require("../config/config");

class BaseController {
  static async syncData(
    Model,
    endpoint,
    jobType = "MANUAL_SYNC",
    triggeredBy = "API",
    userInfo = {},
    masterJobId = null
  ) {
    let jobLog = null;

    try {
      // Create job log entry
      jobLog = await JobLog.createJob({
        jobType,
        triggeredBy,
        endpoint,
        modelName: Model.modelName,
        userInfo,
      });

      await jobLog.addLog("INFO", `Starting sync for ${endpoint}`);

      // Validate Model parameter
      if (!Model || !Model.create || !Model.findOne) {
        const errorMsg = `Invalid Model parameter for ${endpoint}`;
        await jobLog.fail(errorMsg);
        throw new Error(errorMsg);
      }

      let created = 0,
        skipped = 0,
        errors = [];
      let totalProcessed = 0;

      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 2); // Get 3 days of data to be safe
      yesterday.setHours(0, 0, 0, 0);

      const today = new Date();
      today.setHours(23, 59, 59, 999);

      const startDate = yesterday.toISOString().split("T")[0];
      const endDate = today.toISOString().split("T")[0];

      await jobLog.addLog(
        "INFO",
        `Syncing data for period: ${startDate} to ${endDate}`
      );

      let nextLink = `${config.baseUrl}/${endpoint}?$filter=DocDate ge '${startDate}' and DocDate le '${endDate}'&$orderby=DocDate`;
      let batchCount = 0;

      while (nextLink && batchCount < 50) {
        // Safety limit
        try {
          await jobLog.addLog("DEBUG", `Fetching data from: ${nextLink}`);
          console.log(`Fetching data from: ${nextLink}`);

          // Use the new authenticated request method
          const response = await AuthService.makeAuthenticatedRequest(nextLink);
          const currentBatch = response.data.value || [];

          await jobLog.addLog(
            "INFO",
            `Processing batch of ${currentBatch.length} documents`
          );
          console.log(`Processing batch of ${currentBatch.length} documents`);

          // Process documents in smaller chunks to avoid timeout
          const chunkSize = 5;
          for (let i = 0; i < currentBatch.length; i += chunkSize) {
            const chunk = currentBatch.slice(i, i + chunkSize);

            for (const doc of chunk) {
              try {
                if (!doc.DocEntry) {
                  const errorMsg = `Document missing DocEntry: ${JSON.stringify(
                    doc
                  ).substring(0, 100)}...`;
                  await jobLog.addLog("ERROR", errorMsg);
                  console.error(errorMsg);

                  errors.push({
                    DocEntry: "unknown",
                    error: "Missing DocEntry",
                    type: "VALIDATION_ERROR",
                    timestamp: new Date(),
                  });
                  continue;
                }

                const existingDoc = await Model.findOne({
                  DocEntry: doc.DocEntry,
                });

                if (!existingDoc) {
                  await jobLog.addLog(
                    "DEBUG",
                    `Attempting to create document ${doc.DocEntry}`
                  );
                  console.log(`Attempting to create document ${doc.DocEntry}`);

                  const docWithTracking = {
                    ...doc,
                    dateStored: new Date(),
                    verified: false,
                  };

                  try {
                    const savedDoc = await Model.create(docWithTracking);
                    await jobLog.addLog(
                      "INFO",
                      `Successfully created document ${doc.DocEntry}`
                    );
                    console.log(
                      `Successfully created document ${doc.DocEntry}`
                    );

                    if (!savedDoc) {
                      throw new Error("Document creation returned null");
                    }
                    created++;
                  } catch (createError) {
                    const errorDetails = {
                      DocEntry: doc.DocEntry.toString(),
                      error: createError.message,
                      type: "CREATE_ERROR",
                      timestamp: new Date(),
                    };

                    await jobLog.addLog(
                      "ERROR",
                      `MongoDB Create Error for document ${doc.DocEntry}: ${createError.message}`,
                      {
                        error: createError.message,
                        docEntry: doc.DocEntry,
                      }
                    );

                    console.error("MongoDB Create Error:", {
                      error: createError.message,
                      docEntry: doc.DocEntry,
                    });

                    errors.push(errorDetails);
                  }
                } else {
                  skipped++;
                }
                totalProcessed++;

                if (totalProcessed % 100 === 0) {
                  const progressMsg = `Progress: Processed ${totalProcessed} documents. Created: ${created}, Skipped: ${skipped}, Errors: ${errors.length}`;
                  await jobLog.addLog("INFO", progressMsg);
                  console.log(progressMsg);
                }
              } catch (docError) {
                const errorDetails = {
                  DocEntry: doc.DocEntry ? doc.DocEntry.toString() : "unknown",
                  error: docError.message,
                  type: "PROCESS_ERROR",
                  timestamp: new Date(),
                };

                await jobLog.addLog(
                  "ERROR",
                  `Error processing document ${doc.DocEntry}: ${docError.message}`,
                  {
                    error: docError.message,
                    docEntry: doc.DocEntry,
                  }
                );

                errors.push(errorDetails);
                console.error(
                  `Error processing document ${doc.DocEntry}:`,
                  docError.message
                );
              }
            }

            // Small delay between chunks
            await new Promise((resolve) => setTimeout(resolve, 100));
          }

          // Handle next link properly
          nextLink = response.data["odata.nextLink"] || null;
          if (nextLink && !nextLink.startsWith("http")) {
            if (nextLink.startsWith(endpoint)) {
              nextLink = `${config.baseUrl}/${nextLink}`;
            } else {
              nextLink = `${config.baseUrl}${
                nextLink.startsWith("/") ? nextLink.slice(1) : nextLink
              }`;
            }
          }

          batchCount++;

          // Longer delay between batches to prevent overwhelming SAP B1
          await new Promise((resolve) => setTimeout(resolve, 2000));
        } catch (batchError) {
          const errorDetails = {
            DocEntry: "batch_error",
            error: batchError.message,
            type: "BATCH_ERROR",
            timestamp: new Date(),
          };

          await jobLog.addLog(
            "ERROR",
            `Batch processing error: ${batchError.message}`,
            {
              error: batchError.message,
              url: nextLink,
              code: batchError.code,
              status: batchError.response?.status,
            }
          );

          console.error("Batch processing error:", {
            error: batchError.message,
            status: batchError.response?.status,
            url: nextLink,
          });

          errors.push(errorDetails);

          // For persistent errors, break the loop
          if (
            batchError.response?.status === 500 ||
            batchError.message.includes("ECONNRESET") ||
            batchError.message.includes("socket hang up")
          ) {
            console.log("Persistent error detected, breaking sync loop");
            break;
          }

          // Wait longer before retrying
          await new Promise((resolve) => setTimeout(resolve, 5000));
        }
      }

      const stats = {
        period: `${startDate} to ${endDate}`,
        totalProcessed,
        created,
        skipped,
        errors: errors.length,
      };

      // Complete the job with proper error format
      await this.completeJobLog(jobLog, stats, errors);

      await jobLog.addLog(
        "INFO",
        `Sync completed successfully for ${endpoint}. Stats: ${JSON.stringify(
          stats
        )}`
      );

      return {
        jobId: jobLog.jobId,
        message: `Sync completed for ${endpoint}`,
        stats,
        errors: errors.length > 0 ? errors : undefined,
      };
    } catch (error) {
      const errorMsg = `Failed to sync ${endpoint}: ${error.message}`;

      if (jobLog) {
        try {
          await jobLog.fail(errorMsg);
        } catch (logError) {
          console.error("Failed to update job log:", logError.message);
        }
      }

      console.error("Sync Error:", {
        error: error.message,
        stack: error.stack,
        endpoint,
      });

      throw new Error(errorMsg);
    }
  }

  // Helper method to safely complete job log
  static async completeJobLog(jobLog, stats, errors) {
    try {
      // Use the jobLog instance directly but refresh it from DB to avoid conflicts
      const jobId = jobLog.jobId;
      const freshJobLog = await JobLog.findOne({ jobId });

      if (!freshJobLog) {
        console.error("Job log not found for completion");
        return;
      }

      freshJobLog.endTime = new Date();
      freshJobLog.duration = freshJobLog.endTime - freshJobLog.startTime;
      freshJobLog.stats = { ...freshJobLog.stats, ...stats };

      // Format errors properly for the schema
      if (errors && errors.length > 0) {
        freshJobLog.errors = errors.map((error) => ({
          DocEntry: error.DocEntry || "unknown",
          error: error.error || "Unknown error",
          type: error.type || "UNKNOWN_ERROR",
          timestamp: error.timestamp || new Date(),
        }));
      }

      if (errors.length > 0 && stats.created > 0) {
        freshJobLog.status = "PARTIAL_SUCCESS";
      } else if (errors.length > 0) {
        freshJobLog.status = "FAILED";
      } else {
        freshJobLog.status = "COMPLETED";
      }

      await freshJobLog.save();
      console.log(`Job log ${jobId} completed successfully`);
    } catch (saveError) {
      console.error("Error completing job log:", saveError.message);
      // Don't throw here as the sync itself might have been successful
    }
  }
}

module.exports = BaseController;
