import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new AppError("Endpoint not found.", 404, "NOT_FOUND"));
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof multer.MulterError) {
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    res.status(status).json({
      error: {
        code: err.code,
        message:
          err.code === "LIMIT_FILE_SIZE"
            ? `Uploaded PDF exceeds maximum limit of ${env.MAX_UPLOAD_MB} MB.`
            : err.message,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  // Handle Mongoose duplicate key errors safely
  if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: number }).code === 11000
  ) {
    res.status(409).json({
      error: {
        code: "DUPLICATE_RESOURCE",
        message: "A record with this unique value already exists.",
      },
    });
    return;
  }

  logger.error("Unhandled backend error", {
    errorName: err instanceof Error ? err.name : "UnknownError",
    errorMessage: err instanceof Error ? err.message : String(err),
  });

  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message:
        env.NODE_ENV === "production"
          ? "An unexpected server error occurred."
          : err instanceof Error
            ? err.message
            : "Internal server error",
    },
  });
}
