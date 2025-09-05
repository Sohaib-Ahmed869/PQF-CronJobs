// services/auth.service.js
const axios = require("axios");
const config = require("../config/config");

class AuthService {
  constructor() {
    this.sessionPool = [];
    this.maxSessions = 5;
    this.sessionLifetime = 20 * 60 * 1000; // 20 minutes
    this.loginInProgress = false;
    this.axiosConfig = {
      timeout: 30000,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      // Add specific connection settings for SAP B1
      httpAgent: new (require("http").Agent)({
        keepAlive: false, // Don't keep alive - SAP B1 doesn't like it
        timeout: 30000,
      }),
      httpsAgent: new (require("https").Agent)({
        keepAlive: false, // Don't keep alive - SAP B1 doesn't like it
        timeout: 30000,
        rejectUnauthorized: false,
      }),
    };
  }

  async createNewSession() {
    const loginData = {
      CompanyDB: config.sapAuth.CompanyDB,
      UserName: config.sapAuth.UserName,
      Password: config.sapAuth.Password,
    };

    console.log(`🔐 Creating new SAP B1 session...`);
    console.log(`🔗 Base URL: ${config.sapAuth.CompanyDB}`);

    const response = await axios.post(
      `${config.baseUrl}/Login`,
      loginData,
      this.axiosConfig
    );

    const session = {
      id: response.data.SessionId,
      cookie: `B1SESSION=${response.data.SessionId}`,
      createdAt: Date.now(),
      lastUsed: Date.now(),
      requestCount: 0,
    };

    console.log(`✅ New session created: ${session.id.substring(0, 8)}...`);
    return session;
  }

  async getValidSession() {
    // Clean up expired sessions first
    this.cleanupExpiredSessions();

    // Find an available session
    let session = this.sessionPool.find(
      (s) =>
        s.requestCount < 50 && // Limit requests per session
        Date.now() - s.lastUsed < this.sessionLifetime
    );

    if (!session) {
      // Create new session if none available
      try {
        session = await this.createNewSession();
        this.sessionPool.push(session);

        // Remove oldest session if pool is full
        if (this.sessionPool.length > this.maxSessions) {
          const oldSession = this.sessionPool.shift();
          await this.logoutSession(oldSession);
        }
      } catch (error) {
        console.error(`❌ Failed to create session:`, error.message);
        throw error;
      }
    }

    // Update session usage
    session.lastUsed = Date.now();
    session.requestCount++;

    return session.cookie;
  }

  async logoutSession(session) {
    try {
      await axios.post(
        `${config.baseUrl}/Logout`,
        {},
        {
          ...this.axiosConfig,
          headers: {
            ...this.axiosConfig.headers,
            Cookie: session.cookie,
          },
        }
      );
      console.log(`🚪 Logged out session: ${session.id.substring(0, 8)}...`);
    } catch (error) {
      console.log(`⚠️ Logout failed for session: ${error.message}`);
    }
  }

  cleanupExpiredSessions() {
    const now = Date.now();
    const validSessions = [];

    for (const session of this.sessionPool) {
      if (now - session.createdAt < this.sessionLifetime) {
        validSessions.push(session);
      } else {
        this.logoutSession(session).catch(() => {}); // Silent logout
        console.log(
          `🗑️ Removed expired session: ${session.id.substring(0, 8)}...`
        );
      }
    }

    this.sessionPool = validSessions;
  }

  async makeAuthenticatedRequest(url, options = {}) {
    let lastError;
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const cookie = await this.getValidSession();

        const response = await axios.get(url, {
          ...this.axiosConfig,
          ...options,
          headers: {
            ...this.axiosConfig.headers,
            ...options.headers,
            Cookie: cookie,
          },
        });

        return response;
      } catch (error) {
        lastError = error;
        const status = error.response?.status;

        console.log(
          `🔄 Request attempt ${attempt} failed (Status: ${status}): ${error.message}`
        );

        // If it's an auth error, clear sessions and retry
        if (status === 400 || status === 401 || status === 403) {
          console.log(`🔄 Auth error detected, clearing session pool...`);
          await this.clearAllSessions();

          if (attempt < maxAttempts) {
            await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
            continue;
          }
        }

        // For other errors, don't retry
        if (
          attempt === maxAttempts ||
          (status && status !== 400 && status !== 401 && status !== 403)
        ) {
          throw error;
        }

        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
    }

    throw lastError;
  }

  async clearAllSessions() {
    console.log(`🧹 Clearing all sessions (${this.sessionPool.length})...`);

    const logoutPromises = this.sessionPool.map(
      (session) => this.logoutSession(session).catch(() => {}) // Silent logout
    );

    await Promise.all(logoutPromises);
    this.sessionPool = [];
  }

  async gracefulShutdown() {
    console.log("🛑 Shutting down auth service...");
    await this.clearAllSessions();
  }

  getSessionInfo() {
    return {
      activeSessions: this.sessionPool.length,
      sessions: this.sessionPool.map((s) => ({
        id: s.id.substring(0, 8) + "...",
        age: Date.now() - s.createdAt,
        requestCount: s.requestCount,
        lastUsed: Date.now() - s.lastUsed,
      })),
    };
  }
}

// Create singleton instance
const authService = new AuthService();

// Handle process termination
process.on("SIGTERM", () => authService.gracefulShutdown());
process.on("SIGINT", () => authService.gracefulShutdown());

module.exports = authService;
