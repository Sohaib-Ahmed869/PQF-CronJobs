// config/config.js
module.exports = {
  // Database configuration
  mongoUrl: process.env.MONGO_URL || "mongodb://localhost:27017/sapb1sync",
  
  // Server configuration
  port: process.env.PORT || 3000,
  
  // SAP B1 Service Layer configuration
  baseUrl: process.env.BASE_URL || "https://htpc19865p01.cloudiax.com:50000/b1s/v1",
  
  // SAP B1 Authentication
  sapAuth: {
    CompanyDB: process.env.COMPANY_DB || "your_company_db",
    UserName: process.env.USER_NAME || "your_username",
    Password: process.env.PASSWORD || "your_password",
  },
  
  // Email configuration for Gmail SMTP
  email: {
    user: process.env.EMAIL_USER || "your-email@gmail.com",
    password: process.env.EMAIL_APP_PASSWORD, // Gmail App Password (not regular password)
    recipients: [
      "sohaibahmedsipra@gmail.com"
    ]
  },
  
  // Sync configuration
  sync: {
    retryAttempts: 3,
    retryDelay: 5000, // milliseconds
    batchSize: 20,
    cronSchedule: "0 4 * * *", // Daily at 4:00 AM UTC
  },
  
  // Logging configuration
  logging: {
    level: process.env.LOG_LEVEL || "info",
    enableConsole: true,
    enableFile: false,
  }
};