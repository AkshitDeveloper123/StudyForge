import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { StudyDocument } from "../models/Document.js";
import { Flashcard } from "../models/Flashcard.js";
import { Note } from "../models/Note.js";
import { Quiz } from "../models/Quiz.js";
import { Topic } from "../models/Topic.js";
import { TopicRelationship } from "../models/TopicRelationship.js";
import { UserLearningPreferences } from "../models/UserLearningPreferences.js";
import { extractTopicsInAiService } from "../services/aiClient.js";
import { AppError } from "../utils/errors.js";

export const topicsRouter = Router();
topicsRouter.use(requireAuth);

const extractSchema = z.object({
  documentId: z.string(),
});

topicsRouter.post(
  "/extract",
  validateBody(extractSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { documentId } = req.body as z.infer<typeof extractSchema>;
      if (!mongoose.Types.ObjectId.isValid(documentId)) {
        throw new AppError("Invalid document ID.", 400, "INVALID_ID");
      }
      const doc = await StudyDocument.findOne({
        _id: documentId,
        userId: req.user!.id,
      }).lean();
      if (!doc) throw new AppError("Document not found.", 404, "DOCUMENT_NOT_FOUND");

      const prefs = await UserLearningPreferences.findOne({
        userId: req.user!.id,
      }).lean();

      const aiRes = await extractTopicsInAiService({
        userId: req.user!.id,
        documentId: doc._id.toString(),
        documentTitle: doc.title,
        preferredProvider: prefs?.preferredLlmProvider,
        allowHostedAi: prefs?.allowHostedAiProcessing ?? true,
      });

      await Promise.all([
        Topic.deleteMany({ documentId: doc._id, userId: req.user!.id }),
        TopicRelationship.deleteMany({ documentId: doc._id, userId: req.user!.id }),
      ]);

      const topics = await Topic.insertMany(
        (aiRes.graph.topics || []).map((t) => ({
          userId: req.user!.id,
          documentId: doc._id,
          name: t.name,
          slug: t.slug,
          parentSlug: t.parent_slug || null,
          description: t.description || "",
          sourcePages: t.source_pages || [],
          isInferred: Boolean(t.is_inferred),
        }))
      );

      const relationships = await TopicRelationship.insertMany(
        (aiRes.graph.relationships || []).map((r) => ({
          userId: req.user!.id,
          documentId: doc._id,
          sourceSlug: r.source_slug,
          targetSlug: r.target_slug,
          relationType: r.relation_type || "related",
          isInferred: Boolean(r.is_inferred),
          evidenceSnippet: r.evidence_snippet || "",
          sourcePages: r.source_pages || [],
        }))
      );

      res.status(201).json({ topics, relationships });
    } catch (err) {
      next(err);
    }
  }
);

topicsRouter.get("/graph", async (req: AuthenticatedRequest, res, next) => {
  try {
    const filter: Record<string, unknown> = { userId: req.user!.id };
    if (
      typeof req.query.documentId === "string" &&
      mongoose.Types.ObjectId.isValid(req.query.documentId)
    ) {
      filter.documentId = req.query.documentId;
    }

    const [topics, relationships] = await Promise.all([
      Topic.find(filter).lean(),
      TopicRelationship.find(filter).lean(),
    ]);

    res.json({ topics, relationships });
  } catch (err) {
    next(err);
  }
});

topicsRouter.get("/:id/details", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new AppError("Invalid topic ID.", 400, "INVALID_ID");
    }
    const topic = await Topic.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    }).lean();
    if (!topic) throw new AppError("Topic not found.", 404, "TOPIC_NOT_FOUND");

    const escaped = topic.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");

    const [notes, quizzes, flashcards, relationships, relatedTopics] =
      await Promise.all([
        Note.find({
          userId: req.user!.id,
          $or: [{ documentIds: topic.documentId }, { title: regex }, { tags: regex }],
        })
          .select("_id title noteType")
          .limit(10)
          .lean(),
        Quiz.find({
          userId: req.user!.id,
          $or: [{ documentIds: topic.documentId }, { topicFocus: regex }, { title: regex }],
        })
          .select("_id title difficulty")
          .limit(10)
          .lean(),
        Flashcard.find({
          userId: req.user!.id,
          $or: [{ documentId: topic.documentId }, { topicName: regex }],
        })
          .select("_id front status topicName")
          .limit(12)
          .lean(),
        TopicRelationship.find({
          userId: req.user!.id,
          documentId: topic.documentId,
          $or: [{ sourceSlug: topic.slug }, { targetSlug: topic.slug }],
        }).lean(),
        Topic.find({
          userId: req.user!.id,
          documentId: topic.documentId,
          _id: { $ne: topic._id },
        })
          .select("_id name slug")
          .lean(),
      ]);

    res.json({
      topic,
      linkedNotes: notes,
      linkedQuizzes: quizzes,
      linkedFlashcards: flashcards,
      relationships,
      siblingTopics: relatedTopics,
    });
  } catch (err) {
    next(err);
  }
});
