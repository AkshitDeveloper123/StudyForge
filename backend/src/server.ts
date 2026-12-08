import fs from "node:fs";
import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";

async function startServer() {
  fs.mkdirSync(env.UPLOAD_ROOT, { recursive: true });

  try {
    await connectDatabase();
  } catch (err) {
    logger.error("Failed to connect to MongoDB at startup", {
      error: err instanceof Error ? err.message : String(err),
      hint: "Start MongoDB (Docker: `docker compose up -d mongo`) or use `npm run dev:memdb` for ephemeral local dev.",
    });
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info("StudyForge backend listening", {
      port: env.PORT,
      env: env.NODE_ENV,
      aiServiceUrl: env.AI_SERVICE_URL,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info("Graceful shutdown triggered", { signal });
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

void startServer();
