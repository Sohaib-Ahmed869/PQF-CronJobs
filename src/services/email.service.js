// services/email.service.js
const nodemailer = require("nodemailer");

class EmailService {
  constructor() {
    this.transporter = null;
    this.initialized = false;
  }

  initTransporter() {
    // Don't initialize multiple times
    if (this.initialized) {
      return;
    }

    console.log("🔧 Initializing email transporter...");
    console.log("📧 EMAIL_USER:", process.env.EMAIL_USER ? "SET" : "NOT SET");
    console.log(
      "📧 EMAIL_PASSWORD:",
      process.env.EMAIL_PASSWORD ? "SET" : "NOT SET"
    );

    // Validate required environment variables
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
      console.error(
        "❌ Missing EMAIL_USER or EMAIL_PASSWORD environment variables"
      );
      console.error("Current EMAIL_USER:", process.env.EMAIL_USER);
      console.error(
        "Current EMAIL_PASSWORD:",
        process.env.EMAIL_PASSWORD ? "[HIDDEN]" : "undefined"
      );
      this.initialized = false;
      return;
    }

    try {
      this.transporter = nodemailer.createTransport({
        host: "ssl0.ovh.net",
        port: 465,
        secure: true, // true for 465, false for other ports
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASSWORD,
        },
        debug: false, // Reduce noise
        logger: false,
        // Add timeout settings
        connectionTimeout: 10000, // 10 seconds
        greetingTimeout: 5000, // 5 seconds
        socketTimeout: 10000, // 10 seconds
      });

      this.initialized = true;
      console.log(
        `✅ Email transporter initialized successfully for: ${process.env.EMAIL_USER}`
      );
    } catch (error) {
      console.error("❌ Failed to initialize email transporter:", error);
      this.initialized = false;
    }
  }

  // Ensure transporter is initialized before any operation
  ensureInitialized() {
    if (!this.initialized) {
      this.initTransporter();
    }

    if (!this.transporter) {
      throw new Error(
        "Email transporter not initialized - check environment variables"
      );
    }
  }

  async sendSyncReport(data) {
    this.ensureInitialized();

    const {
      jobId,
      startTime,
      endTime,
      duration,
      status,
      stats,
      results,
      period,
    } = data;

    const statusEmoji =
      status === "COMPLETED"
        ? "✅"
        : status === "PARTIAL_SUCCESS"
        ? "⚠️"
        : "❌";

    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            body { font-family: Arial, sans-serif; margin: 20px; }
            .header { background-color: #f4f4f4; padding: 20px; border-radius: 8px; margin-bottom: 20px; }
            .success { color: #28a745; }
            .warning { color: #ffc107; }
            .error { color: #dc3545; }
            .info { color: #17a2b8; }
            table { border-collapse: collapse; width: 100%; margin: 20px 0; }
            th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
            th { background-color: #f8f9fa; }
            .summary-box { background-color: #e9ecef; padding: 15px; border-radius: 5px; margin: 10px 0; }
            .metric { display: inline-block; margin: 10px 20px 10px 0; }
            .metric-value { font-size: 24px; font-weight: bold; }
            .metric-label { font-size: 12px; color: #666; text-transform: uppercase; }
        </style>
    </head>
    <body>
        <div class="header">
            <h1>${statusEmoji} SAP B1 Sync Report</h1>
            <p><strong>Job ID:</strong> ${jobId}</p>
            <p><strong>Status:</strong> <span class="${status.toLowerCase()}">${status}</span></p>
            <p><strong>Period:</strong> ${period}</p>
            <p><strong>Duration:</strong> ${this.formatDuration(duration)}</p>
            <p><strong>Start Time:</strong> ${new Date(
              startTime
            ).toLocaleString()}</p>
            <p><strong>End Time:</strong> ${new Date(
              endTime
            ).toLocaleString()}</p>
        </div>

        <div class="summary-box">
            <h2>📊 Summary Statistics</h2>
            <div class="metric">
                <div class="metric-value success">${stats.totalCreated}</div>
                <div class="metric-label">Created</div>
            </div>
            <div class="metric">
                <div class="metric-value info">${stats.totalProcessed}</div>
                <div class="metric-label">Processed</div>
            </div>
            <div class="metric">
                <div class="metric-value success">${stats.completedTasks}</div>
                <div class="metric-label">Completed Tasks</div>
            </div>
            <div class="metric">
                <div class="metric-value ${
                  stats.failedTasks > 0 ? "error" : "success"
                }">${stats.failedTasks}</div>
                <div class="metric-label">Failed Tasks</div>
            </div>
            <div class="metric">
                <div class="metric-value ${
                  stats.totalErrors > 0 ? "error" : "success"
                }">${stats.totalErrors}</div>
                <div class="metric-label">Total Errors</div>
            </div>
        </div>

        <h2>📋 Detailed Results</h2>
        <table>
            <thead>
                <tr>
                    <th>Service</th>
                    <th>Status</th>
                    <th>Processed</th>
                    <th>Created</th>
                    <th>Skipped</th>
                    <th>Errors</th>
                    <th>Notes</th>
                </tr>
            </thead>
            <tbody>
                ${results
                  .map(
                    (result) => `
                    <tr>
                        <td>${result.name}</td>
                        <td>
                            <span class="${
                              result.success ? "success" : "error"
                            }">
                                ${result.success ? "✅ Success" : "❌ Failed"}
                            </span>
                        </td>
                        <td>${result.stats?.totalProcessed || "N/A"}</td>
                        <td class="success">${result.stats?.created || 0}</td>
                        <td class="info">${result.stats?.skipped || 0}</td>
                        <td class="${
                          (result.stats?.errors || 0) > 0 ? "error" : "success"
                        }">
                            ${result.stats?.errors || 0}
                        </td>
                        <td>${
                          result.error ||
                          (result.success ? "Completed successfully" : "")
                        }</td>
                    </tr>
                `
                  )
                  .join("")}
            </tbody>
        </table>

        ${
          stats.totalErrors > 0
            ? `
        <div class="summary-box" style="background-color: #f8d7da; border-left: 4px solid #dc3545;">
            <h3>⚠️ Issues Detected</h3>
            <p>There were ${stats.totalErrors} error(s) during the sync process. Please review the failed tasks above and check the application logs for more details.</p>
        </div>
        `
            : `
        <div class="summary-box" style="background-color: #d4edda; border-left: 4px solid #28a745;">
            <h3>🎉 All Systems Operational</h3>
            <p>The sync completed successfully with no errors detected.</p>
        </div>
        `
        }

        <hr style="margin: 30px 0;">
        <p style="color: #666; font-size: 12px;">
            This is an automated report generated by the SAP B1 Sync System.<br>
            Generated at: ${new Date().toLocaleString()}
        </p>
    </body>
    </html>
    `;

    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: ["idrismohammed16@gmail.com", "sohaibahmedsipra@gmail.com"],
      subject: `${statusEmoji} SAP B1 Sync Report - ${status} (${stats.totalCreated} new records)`,
      html: htmlContent,
    };

    try {
      console.log("📧 Attempting to send sync report email...");
      const info = await this.transporter.sendMail(mailOptions);
      console.log("📧 Sync report email sent successfully:", info.messageId);
      return info;
    } catch (error) {
      console.error("📧 Failed to send sync report email:", error);
      throw error;
    }
  }

  async sendErrorReport(errorData) {
    this.ensureInitialized();

    const { error, stack, jobId, timestamp } = errorData;

    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            body { font-family: Arial, sans-serif; margin: 20px; }
            .error-header { background-color: #f8d7da; padding: 20px; border-radius: 8px; border-left: 4px solid #dc3545; }
            .error-details { background-color: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0; }
            .stack-trace { background-color: #f1f1f1; padding: 10px; font-family: monospace; font-size: 12px; overflow-x: auto; }
        </style>
    </head>
    <body>
        <div class="error-header">
            <h1>🚨 SAP B1 Sync Error Alert</h1>
            <p><strong>A critical error occurred during the scheduled sync process.</strong></p>
        </div>

        <div class="error-details">
            <h2>Error Details</h2>
            <p><strong>Job ID:</strong> ${jobId || "N/A"}</p>
            <p><strong>Timestamp:</strong> ${new Date(
              timestamp
            ).toLocaleString()}</p>
            <p><strong>Error Message:</strong></p>
            <p style="color: #dc3545; font-weight: bold;">${error}</p>
        </div>

        ${
          stack
            ? `
        <div class="error-details">
            <h3>Stack Trace</h3>
            <div class="stack-trace">${stack}</div>
        </div>
        `
            : ""
        }

        <div class="error-details">
            <h3>🔧 Recommended Actions</h3>
            <ul>
                <li>Check the application logs for more detailed error information</li>
                <li>Verify SAP B1 service availability and authentication</li>
                <li>Check database connectivity</li>
                <li>Manually trigger a sync to retry the operation</li>
                <li>Contact the development team if the issue persists</li>
            </ul>
        </div>

        <hr style="margin: 30px 0;">
        <p style="color: #666; font-size: 12px;">
            This is an automated error alert generated by the SAP B1 Sync System.<br>
            Generated at: ${new Date().toLocaleString()}
        </p>
    </body>
    </html>
    `;

    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: ["idrismohammed16@gmail.com", "sohaibahmedsipra@gmail.com"],
      subject: `🚨 URGENT: SAP B1 Sync Error - ${new Date().toLocaleDateString()}`,
      html: htmlContent,
    };

    try {
      console.log("📧 Attempting to send error report email...");
      const info = await this.transporter.sendMail(mailOptions);
      console.log("📧 Error report email sent successfully:", info.messageId);
      return info;
    } catch (error) {
      console.error("📧 Failed to send error report email:", error);
      throw error;
    }
  }

  formatDuration(milliseconds) {
    const seconds = Math.floor(milliseconds / 1000);
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;

    if (minutes > 0) {
      return `${minutes}m ${remainingSeconds}s`;
    }
    return `${remainingSeconds}s`;
  }

  async testConnection() {
    this.ensureInitialized();

    try {
      console.log("📧 Testing email connection...");
      const result = await this.transporter.verify();
      console.log("📧 Email service connection verified successfully");
      return true;
    } catch (error) {
      console.error("📧 Email service connection failed:");
      console.error("Error code:", error.code);
      console.error("Error message:", error.message);
      console.error("Response:", error.response);
      return false;
    }
  }

  // Add a test email method
  async sendTestEmail() {
    this.ensureInitialized();

    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: ["idrismohammed16@gmail.com", "sohaibahmedsipra@gmail.com"],
      subject: "🧪 SAP B1 Sync System - Test Email",
      html: `
        <h2>📧 Email Service Test</h2>
        <p>This is a test email to verify that the SAP B1 Sync System email service is working correctly.</p>
        <p><strong>Timestamp:</strong> ${new Date().toLocaleString()}</p>
        <p><strong>Server:</strong> ssl0.ovh.net</p>
        <p><strong>Status:</strong> ✅ Working</p>
        <p><strong>Environment Variables:</strong></p>
        <ul>
          <li>EMAIL_USER: ${process.env.EMAIL_USER ? "SET" : "NOT SET"}</li>
          <li>EMAIL_PASSWORD: ${
            process.env.EMAIL_PASSWORD ? "SET" : "NOT SET"
          }</li>
        </ul>
      `,
    };

    try {
      console.log("📧 Attempting to send test email...");
      const info = await this.transporter.sendMail(mailOptions);
      console.log("📧 Test email sent successfully:", info.messageId);
      return info;
    } catch (error) {
      console.error("📧 Failed to send test email:", error);
      throw error;
    }
  }

  // Manual initialization method
  forceInit() {
    this.initialized = false;
    this.transporter = null;
    this.initTransporter();
    return this.initialized;
  }

  // Get status
  getStatus() {
    return {
      initialized: this.initialized,
      hasTransporter: !!this.transporter,
      emailUser: process.env.EMAIL_USER || "NOT SET",
      emailPassword: process.env.EMAIL_PASSWORD ? "SET" : "NOT SET",
    };
  }
}

module.exports = new EmailService();
