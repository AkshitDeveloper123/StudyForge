import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root .env first, then allow backend-local .env overrides if present
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1).default("mongodb://localhost:27017/studyforge"),
  USE_IN_MEMORY_MONGO: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  JWT_SECRET: z.string().min(8).default("change-me-in-dev-use-long-random-string-in-prod"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  UPLOAD_DIR: z.string().default("./uploads"),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(100).default(25),
  AI_SERVICE_URL: z.string().url().default("http://localhost:8000"),
  INTERNAL_SERVICE_TOKEN: z.string().default(""),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid backend environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const config = parsed.data;

if (config.NODE_ENV === "production" && config.JWT_SECRET.startsWith("change-me")) {
  throw new Error("Production startup blocked: JWT_SECRET must not use the default placeholder.");
}

export const env = {
  ...config,
  UPLOAD_ROOT: path.resolve(process.cwd(), config.UPLOAD_DIR),
  MAX_UPLOAD_BYTES: Math.floor(config.MAX_UPLOAD_MB * 1024 * 1024),
  CORS_ORIGINS: config.CORS_ORIGIN.split(",")
    .map((o) => o.trim())
    .filter(Boolean),
};
