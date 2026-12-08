import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { StudyDocument } from "../models/Document.js";
import {
  extractiveQaInAiService,
  getQaModelStatusFromAiService,
} from "../services/aiClient.js";
import { AppError } from "../utils/errors.js";

export const mlRouter = Router();
mlRouter.use(requireAuth);

mlRouter.get("/qa-status", async (_req, res, next) => {
  try {
    const status = await getQaModelStatusFromAiService();
    res.json(status);
  } catch (err) {
    next(err);
  }
});

const extractiveQaSchema = z.object({
  question: z.string().trim().min(2, "Question must be at least 2 characters").max(500),
  context: z.string().max(12000).optional(),
  documentIds: z.array(z.string()).optional(),
});

mlRouter.post(
  "/extractive-qa",
  validateBody(extractiveQaSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof extractiveQaSchema>;
      let ownedIds: string[] | undefined;

      if (body.documentIds && body.documentIds.length > 0) {
        for (const id of body.documentIds) {
          if (!mongoose.Types.ObjectId.isValid(id)) {
            throw new AppError("Invalid document ID.", 400, "INVALID_ID");
          }
        }
        const docs = await StudyDocument.find({
          _id: { $in: body.documentIds },
          userId: req.user!.id,
        })
          .select("_id")
          .lean();
        if (docs.length !== body.documentIds.length) {
          throw new AppError("Selected document(s) not found.", 404, "DOCUMENT_NOT_FOUND");
        }
        ownedIds = docs.map((d) => d._id.toString());
      }

      const result = await extractiveQaInAiService({
        question: body.question,
        context: body.context,
        userId: req.user!.id,
        documentIds: ownedIds,
        topK: 4,
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);
