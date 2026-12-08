import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { StudyDocument } from "../models/Document.js";
import { Flashcard } from "../models/Flashcard.js";
import { FlashcardCollection } from "../models/FlashcardCollection.js";
import { Note } from "../models/Note.js";
import { Question } from "../models/Question.js";
import { Quiz } from "../models/Quiz.js";
import { QuizAttempt } from "../models/QuizAttempt.js";
import { Summary } from "../models/Summary.js";
import { Topic } from "../models/Topic.js";
import { TopicMastery } from "../models/TopicMastery.js";
import { generateExplainableRecommendations } from "../services/adaptiveService.js";
import { renderExportFromAiService } from "../services/aiClient.js";
import { AppError } from "../utils/errors.js";

export const exportsRouter = Router();
exportsRouter.use(requireAuth);

const exportSchema = z.object({
  targetType: z.enum(["note", "summary", "quiz", "flashcards", "progress"]),
  targetId: z.string().optional(),
  format: z.enum(["pdf", "docx", "csv", "json"]),
});

exportsRouter.post(
  "/",
  validateBody(exportSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { targetType, targetId, format } = req.body as z.infer<
        typeof exportSchema
      >;
      const userId = req.user!.id;
      let payload: Record<string, unknown> = {};

      if (targetType === "note") {
        if (!targetId || !mongoose.Types.ObjectId.isValid(targetId)) {
          throw new AppError("Valid note targetId is required.", 400, "INVALID_ID");
        }
        const note = await Note.findOne({ _id: targetId, userId }).lean();
        if (!note) throw new AppError("Note not found.", 404, "NOTE_NOT_FOUND");
        payload = {
          title: note.title,
          subtitle: `StudyForge ${note.noteType.replace("_", " ")} notes (${note.depth})`,
          sections: note.sections,
          tags: note.tags,
        };
      } else if (targetType === "summary") {
        if (!targetId || !mongoose.Types.ObjectId.isValid(targetId)) {
          throw new AppError("Valid summary targetId is required.", 400, "INVALID_ID");
        }
        const sum = await Summary.findOne({ _id: targetId, userId }).lean();
        if (!sum) throw new AppError("Summary not found.", 404, "SUMMARY_NOT_FOUND");
        payload = {
          title: `${sum.documentTitle} — Summary`,
          subtitle: `Summary mode: ${sum.summaryType}`,
          contentMarkdown: sum.contentMarkdown,
          sectionSummaries: sum.sectionSummaries,
          coverageNotice: sum.coverageNotice,
          sourcePages: sum.sourcePages,
        };
      } else if (targetType === "quiz") {
        if (!targetId || !mongoose.Types.ObjectId.isValid(targetId)) {
          throw new AppError("Valid quiz targetId is required.", 400, "INVALID_ID");
        }
        const quiz = await Quiz.findOne({ _id: targetId, userId }).lean();
        if (!quiz) throw new AppError("Quiz not found.", 404, "QUIZ_NOT_FOUND");
        const questions = await Question.find({ quizId: quiz._id, userId }).lean();
        payload = {
          title: quiz.title,
          subtitle: `Difficulty: ${quiz.difficulty} | ${questions.length} questions`,
          questions,
        };
      } else if (targetType === "flashcards") {
        let title = "StudyForge Flashcards";
        const filter: Record<string, unknown> = { userId };
        if (targetId && mongoose.Types.ObjectId.isValid(targetId)) {
          const col = await FlashcardCollection.findOne({
            _id: targetId,
            userId,
          }).lean();
          if (col) {
            title = col.name;
            filter.collectionId = col._id;
          }
        }
        const cards = await Flashcard.find(filter).lean();
        if (cards.length === 0) {
          throw new AppError("No flashcards available to export.", 400, "EMPTY_EXPORT");
        }
        payload = {
          title,
          subtitle: `${cards.length} flashcard(s)`,
          cards,
        };
      } else if (targetType === "progress") {
        const [documentsStudied, topicsExplored, attempts, flashcards, masteries, recommendations] =
          await Promise.all([
            StudyDocument.countDocuments({ userId, status: "ready" }),
            Topic.countDocuments({ userId }),
            QuizAttempt.find({ userId }).lean(),
            Flashcard.find({ userId }).lean(),
            TopicMastery.find({ userId }).sort({ masteryScore: 1 }).lean(),
            generateExplainableRecommendations(userId),
          ]);
        const avgQuizAccuracy =
          attempts.length > 0
            ? Math.round(
                attempts.reduce((s, a) => s + a.accuracyPercent, 0) / attempts.length
              )
            : "N/A";
        const dueFlashcardsCount = flashcards.filter(
          (c) => new Date(c.dueAt) <= new Date()
        ).length;

        payload = {
          title: "StudyForge Learning Progress Report",
          subtitle: `Generated for ${req.user!.name} on ${new Date().toISOString().slice(0, 10)}`,
          stats: {
            documentsStudied,
            topicsExplored,
            quizAttemptsCount: attempts.length,
            avgQuizAccuracy,
            dueFlashcardsCount,
          },
          topicMasteries: masteries,
          recommendations,
        };
      }

      const rendered = await renderExportFromAiService({
        targetType,
        exportFormat: format,
        payload,
      });

      res.setHeader("Content-Type", rendered.contentType);
      res.setHeader("Content-Disposition", rendered.contentDisposition);
      res.send(rendered.buffer);
    } catch (err) {
      next(err);
    }
  }
);
