import { Router } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { StudyDocument } from "../models/Document.js";
import { Flashcard } from "../models/Flashcard.js";
import { FlashcardReview } from "../models/FlashcardReview.js";
import { QuizAttempt } from "../models/QuizAttempt.js";
import { StudySession } from "../models/StudySession.js";
import { Topic } from "../models/Topic.js";
import { TopicMastery } from "../models/TopicMastery.js";
import { generateExplainableRecommendations } from "../services/adaptiveService.js";

export const progressRouter = Router();
progressRouter.use(requireAuth);

progressRouter.get("/overview", async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const now = new Date();

    const [
      documentsCount,
      recentDocuments,
      topicsCount,
      sessions,
      attempts,
      flashcards,
      reviewsCount,
      masteries,
    ] = await Promise.all([
      StudyDocument.countDocuments({ userId, status: "ready" }),
      StudyDocument.find({ userId })
        .sort({ lastOpenedAt: -1, updatedAt: -1 })
        .limit(5)
        .lean(),
      Topic.countDocuments({ userId }),
      StudySession.find({ userId }).sort({ startedAt: -1 }).limit(30).lean(),
      QuizAttempt.find({ userId }).sort({ completedAt: 1 }).limit(30).lean(),
      Flashcard.find({ userId }).lean(),
      FlashcardReview.countDocuments({ userId }),
      TopicMastery.find({ userId }).sort({ masteryScore: 1 }).lean(),
    ]);

    const avgQuizAccuracy =
      attempts.length > 0
        ? Math.round(
            attempts.reduce((sum, a) => sum + a.accuracyPercent, 0) /
              attempts.length
          )
        : null;

    const dueFlashcardsCount = flashcards.filter(
      (c) => new Date(c.dueAt) <= now
    ).length;

    const flashcardBreakdown = {
      known: flashcards.filter((c) => c.status === "known").length,
      uncertain: flashcards.filter((c) => c.status === "uncertain").length,
      needsRevision: flashcards.filter((c) => c.status === "needs_revision").length,
    };

    const totalStudyMinutes = Math.round(
      sessions.reduce((sum, s) => sum + s.durationSeconds, 0) / 60
    );

    const weakTopics = masteries.filter((m) => m.masteryScore < 0.65);

    res.json({
      stats: {
        documentsStudied: documentsCount,
        topicsExplored: topicsCount,
        studySessionsCount: sessions.length,
        totalStudyMinutes,
        quizAttemptsCount: attempts.length,
        avgQuizAccuracy,
        flashcardsTotal: flashcards.length,
        dueFlashcardsCount,
        flashcardReviewsCount: reviewsCount,
      },
      flashcardBreakdown,
      recentDocuments,
      accuracyTrend: attempts.map((a, idx) => ({
        label: `Attempt ${idx + 1}`,
        accuracyPercent: a.accuracyPercent,
        completedAt: a.completedAt,
      })),
      topicMasteries: masteries,
      weakTopics,
      recentSessions: sessions.slice(0, 10),
    });
  } catch (err) {
    next(err);
  }
});

progressRouter.get("/recommendations", async (req: AuthenticatedRequest, res, next) => {
  try {
    const recommendations = await generateExplainableRecommendations(req.user!.id);
    res.json({
      algorithmSource: "heuristic_explainable_v1",
      recommendations,
    });
  } catch (err) {
    next(err);
  }
});

const sessionSchema = z.object({
  documentId: z.string().optional(),
  module: z.enum(["reader", "tutor", "notes", "quiz", "flashcards", "map"]),
  topicName: z.string().optional(),
  durationSeconds: z.number().int().min(1).max(14400).default(60),
});

progressRouter.post(
  "/sessions",
  validateBody(sessionSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof sessionSchema>;
      const session = await StudySession.create({
        userId: req.user!.id,
        documentId: body.documentId,
        module: body.module,
        topicName: body.topicName,
        durationSeconds: body.durationSeconds,
      });
      res.status(201).json({ session });
    } catch (err) {
      next(err);
    }
  }
);
