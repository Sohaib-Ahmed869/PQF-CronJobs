// app.js
require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const config = require("./src/config/config");
const syncRoutes = require("./src/routes/sync.routes");
const ScheduledSyncJob = require("./src/jobs/scheduledSync.job");
const EmailService = require("./src/services/email.service");

const app = express();

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Enhanced error handling middleware
app.use((err, req, res, next) => {
  console.error("💥 Unhandled error:", err);
  res.status(500).json({
    error: "Internal server error",
    message: err.message,
    timestamp: new Date().toISOString(),
  });
});

// Routes
app.use("/api", syncRoutes);

// Health check endpoint
app.get("/health", async (req, res) => {
  try {
    // Check database connection
    const dbStatus =
      mongoose.connection.readyState === 1 ? "connected" : "disconnected";

    // Check email service
    const emailStatus = await EmailService.testConnection();

    res.json({
      status: "healthy",
      timestamp: new Date().toISOString(),
      database: dbStatus,
      email: emailStatus ? "connected" : "failed",
      uptime: process.uptime(),
    });
  } catch (error) {
    res.status(500).json({
      status: "unhealthy",
      error: error.message,
      timestamp: new Date().toISOString(),
    });
  }
});

// Manual sync trigger endpoint
app.post("/api/sync/manual-trigger", async (req, res) => {
  try {
    console.log("🔧 Manual sync trigger received");
    const result = await ScheduledSyncJob.manualTrigger();
    res.json({
      message: "Manual sync completed",
      ...result,
    });
  } catch (error) {
    console.error("💥 Manual sync failed:", error);
    res.status(500).json({
      error: "Manual sync failed",
      message: error.message,
      timestamp: new Date().toISOString(),
    });
  }
});

// Root endpoint
app.get("/", (req, res) => {
  res.json({
    message: "SAP B1 Sync API",
    version: "2.0.0",
    status: "running",
    endpoints: {
      health: "/health",
      manualSync: "/api/sync/manual-trigger",
      syncInvoices: "/api/sync/invoices",
      syncPayments: "/api/sync/payments",
      syncCreditNotes: "/api/sync/creditnotes",
      syncReturns: "/api/sync/returns",
      syncPurchases: "/api/sync/purchases",
      syncAll: "/api/sync/all",
    },
  });
});

// MongoDB connection with enhanced error handling
mongoose
  .connect(config.mongoUrl, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
  })
  .then(async () => {
    console.log("✅ Connected to MongoDB");

    // Test email service
    console.log("📧 Testing email service...");
    const emailTestResult = await EmailService.testConnection();
    if (emailTestResult) {
      console.log("✅ Email service connected successfully");
    } else {
      console.error("❌ Email service connection failed");
    }

    // Initialize scheduled jobs
    console.log("⏰ Initializing scheduled sync jobs...");
    ScheduledSyncJob.init();
    console.log("✅ Scheduled sync jobs initialized successfully");
  })
  .catch((error) => {
    console.error("❌ MongoDB connection error:", error);
    process.exit(1);
  });

// Graceful shutdown handling
process.on("SIGTERM", gracefulShutdown);
process.on("SIGINT", gracefulShutdown);

async function gracefulShutdown(signal) {
  console.log(`\n🛑 Received ${signal}. Starting graceful shutdown...`);

  // Close database connection
  try {
    await mongoose.connection.close();
    console.log("✅ Database connection closed");
  } catch (error) {
    console.error("❌ Error closing database:", error);
  }

  // Close server
  server.close(() => {
    console.log("✅ HTTP server closed");
    process.exit(0);
  });

  // Force close after 10 seconds
  setTimeout(() => {
    console.error(
      "❌ Could not close connections in time, forcefully shutting down"
    );
    process.exit(1);
  }, 10000);
}

// Start server
const server = app.listen(config.port, () => {
  console.log(`🚀 Server is running on port ${config.port}`);
  console.log(
    `📊 Health check available at: http://localhost:${config.port}/health`
  );
  console.log(
    `🔧 Manual sync trigger: http://localhost:${config.port}/api/sync/manual-trigger`
  );
});
