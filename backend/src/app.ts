import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { authRouter } from "./routes/auth.js";
import { documentsRouter } from "./routes/documents.js";
import { exportsRouter } from "./routes/exports.js";
import { flashcardsRouter } from "./routes/flashcards.js";
import { healthRouter } from "./routes/health.js";
import { mlRouter } from "./routes/ml.js";
import { notesRouter, summariesRouter } from "./routes/notes.js";
import { progressRouter } from "./routes/progress.js";
import { quizzesRouter } from "./routes/quizzes.js";
import { settingsRouter } from "./routes/settings.js";
import { topicsRouter } from "./routes/topics.js";
import { tutorRouter } from "./routes/tutor.js";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.NODE_ENV === "test" ? 1000 : 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        code: "RATE_LIMITED",
        message: "Too many authentication requests. Please wait and try again.",
      },
    },
  });

  app.use("/api/v1/health", healthRouter);
  app.use("/api/v1/auth", authLimiter, authRouter);
  app.use("/api/v1/settings", settingsRouter);
  app.use("/api/v1/documents", documentsRouter);
  app.use("/api/v1/conversations", tutorRouter);
  app.use("/api/v1/notes", notesRouter);
  app.use("/api/v1/summaries", summariesRouter);
  app.use("/api/v1/quizzes", quizzesRouter);
  app.use("/api/v1/flashcards", flashcardsRouter);
  app.use("/api/v1/topics", topicsRouter);
  app.use("/api/v1/progress", progressRouter);
  app.use("/api/v1/ml", mlRouter);
  app.use("/api/v1/exports", exportsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
