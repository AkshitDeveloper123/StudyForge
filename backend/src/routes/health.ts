import { Router } from "express";
import { getDatabaseStatus } from "../config/db.js";
import { getAiServiceHealth } from "../services/aiClient.js";

export const healthRouter = Router();

healthRouter.get("/", async (_req, res) => {
  const db = getDatabaseStatus();
  const aiService = await getAiServiceHealth();

  res.json({
    status: db.connected ? "ok" : "degraded",
    service: "studyforge-backend",
    timestamp: new Date().toISOString(),
    database: db,
    aiService,
  });
});
