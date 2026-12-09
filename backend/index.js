require("dotenv").config();
const http = require("http");
const mongoose = require("mongoose");
const { Server } = require("socket.io");
const app = require("./src/app");
const seedAdmin = require("./src/config/seedAdmin");
const PORT = process.env.PORT || 5000;
const NODE_ENV = process.env.NODE_ENV || "development";
const MONGO_URI = process.env.MONGO_URI;

if (!MONGO_URI) {
  console.error(
    "❌ CRITICAL ERROR: MONGO_URI is missing in environment variables (.env file).",
  );
  process.exit(1);
}

// Connect to Database & Start Server
mongoose
  .connect(MONGO_URI)
  .then(async () => {
    console.log("✅ Connected to MongoDB successfully");

    // Seed initial Admin account safely
    try {
      await seedAdmin();
    } catch (seedErr) {
      console.error("⚠️ Warning: Seed admin failed:", seedErr.message);
    }

    // Self-heal: drop the stale unique index left by an older Event schema
    // (events.proposal, index name "proposal_1"). No current code reads
    // that field, but the index rejects every new event with a duplicate
    // key error on { proposal: null }. Safe to drop when present.
    try {
      await mongoose.connection.db.collection("events").dropIndex("proposal_1");
      console.log("🧹 Dropped stale events.proposal_1 index");
    } catch (indexErr) {
      if (indexErr?.codeName !== "IndexNotFound") {
        console.error(
          "⚠️ Warning: could not drop stale events index:",
          indexErr.message,
        );
      }
    }

    // Start HTTP server and attach Socket.IO to the same port as the API.
    const httpServer = http.createServer(app);
    const configuredFrontendOrigins = [
      process.env.FRONTEND_URL,
      process.env.CLIENT_URL,
      ...(process.env.CORS_ORIGINS || "").split(","),
    ]
      .map((origin) => origin?.trim().replace(/\/$/, ""))
      .filter(Boolean);
    const socketAllowedOrigins = [
      ...configuredFrontendOrigins,
      "http://localhost:5173",
      "http://localhost:3000",
      "http://127.0.0.1:5173",
      "http://localhost:5174",
      "http://127.0.0.1:5174",
      "https://somis-capstone.vercel.app",
    ];
    const isSocketOriginAllowed = (origin) => {
      if (!origin) return true;
      const normalized = origin.replace(/\/$/, "");
      return (
        socketAllowedOrigins.includes(normalized) ||
        /^https:\/\/[a-z0-9-]+(?:-[a-z0-9-]+)*\.vercel\.app$/i.test(
          normalized,
        )
      );
    };

    const io = new Server(httpServer, {
      cors: {
        origin(origin, callback) {
          if (isSocketOriginAllowed(origin)) return callback(null, true);
          return callback(
            new Error(`Socket origin is not allowed: ${origin}`),
          );
        },
        credentials: true,
      },
    });

    io.on("connection", (socket) => {
      console.log(`🔌 Realtime client connected: ${socket.id}`);
      socket.on("disconnect", () => {
        console.log(`🔌 Realtime client disconnected: ${socket.id}`);
      });
    });

    /*     app.local.io = io; = okay
    httpServer.listen(PORT, () => {
      console.log(
        `✅ Server running in ${NODE_ENV} mode on http://localhost:${PORT}`,
      );
    });
  }) */
    app.locals.io = io;
    // Bind IPv4 explicitly. The frontend normalizes a localhost socket URL to
    // 127.0.0.1 so Firefox does not attempt an IPv6-only connection first.
    httpServer.listen(PORT, "0.0.0.0", () => {
      console.log(
        `✅ Server running safely on port ${PORT} in ${process.env.NODE_ENV || "production"} mode`,
      );
    });
  })
  .catch((err) => {
    console.error("❌ MongoDB connection failed!");
    console.error("Error Details:", err.message);
    process.exit(1);
  });
