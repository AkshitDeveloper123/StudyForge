import type { NextFunction, Request, Response } from "express";
import type { ZodTypeAny } from "zod";
import { AppError } from "../utils/errors.js";

export function validateBody(schema: ZodTypeAny) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(
        new AppError(
          "Validation failed.",
          400,
          "VALIDATION_ERROR",
          parsed.error.flatten().fieldErrors
        )
      );
      return;
    }
    req.body = parsed.data;
    next();
  };
}
