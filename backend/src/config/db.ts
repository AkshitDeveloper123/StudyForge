import mongoose from "mongoose";
import { env } from "./env.js";
import { logger } from "../utils/logger.js";

let memoryServerInstance: { getUri: () => string; stop: () => Promise<boolean> } | null = null;

export interface DatabaseStatus {
  connected: boolean;
  mode: "mongodb" | "in_memory_dev" | "disconnected";
  readyState: number;
}

export async function connectDatabase(customUri?: string): Promise<DatabaseStatus> {
  if (mongoose.connection.readyState === 1) {
    return getDatabaseStatus();
  }

  let uri = customUri || env.MONGODB_URI;

  if (!customUri && env.USE_IN_MEMORY_MONGO) {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    const binaryOpts =
      process.platform === "win32" && process.arch === "arm64" ? { arch: "x64" } : undefined;
    memoryServerInstance = await MongoMemoryServer.create({
      binary: binaryOpts,
    });
    uri = memoryServerInstance.getUri();
    logger.warn(
      "Connected to ephemeral in-memory MongoDB (USE_IN_MEMORY_MONGO=true). Data will not persist across restarts."
    );
  }

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  logger.info("MongoDB connection established", {
    mode: memoryServerInstance ? "in_memory_dev" : "mongodb",
  });

  return getDatabaseStatus();
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServerInstance) {
    await memoryServerInstance.stop();
    memoryServerInstance = null;
  }
}

export function getDatabaseStatus(): DatabaseStatus {
  const readyState = mongoose.connection.readyState;
  return {
    connected: readyState === 1,
    mode:
      readyState !== 1
        ? "disconnected"
        : memoryServerInstance
          ? "in_memory_dev"
          : "mongodb",
    readyState,
  };
}
