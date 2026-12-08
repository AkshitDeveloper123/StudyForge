import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { StudyDocument } from "../models/Document.js";
import { Question, type IQuestion } from "../models/Question.js";
import { Quiz } from "../models/Quiz.js";
import { QuizAttempt } from "../models/QuizAttempt.js";
import { StudySession } from "../models/StudySession.js";
import { UserLearningPreferences } from "../models/UserLearningPreferences.js";
import { refreshTopicMasteriesForUser } from "../services/adaptiveService.js";
import { generateQuizInAiService } from "../services/aiClient.js";
import { AppError } from "../utils/errors.js";

export const quizzesRouter = Router();
quizzesRouter.use(requireAuth);

const generateQuizSchema = z.object({
  documentIds: z.array(z.string()).min(1, "Select at least one document"),
  topicFocus: z.string().trim().max(200).optional(),
  difficulty: z.enum(["easy", "medium", "hard", "mixed"]).default("mixed"),
  numQuestions: z.number().int().min(1).max(20).default(5),
  questionTypes: z
    .array(
      z.enum([
        "mcq_single",
        "mcq_multi",
        "true_false",
        "fill_blank",
        "short_answer",
        "conceptual",
        "application",
      ])
    )
    .min(1)
    .default(["mcq_single", "true_false", "short_answer"]),
  practiceRevealAllowed: z.boolean().default(false),
});

const submitAttemptSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string(),
        userResponse: z.union([z.string(), z.array(z.string())]),
      })
    )
    .min(1),
  durationSeconds: z.number().int().min(0).max(14400).default(60),
});

function normalizeStr(v: string): string {
  return v.trim().toLowerCase().replace(/\s+/g, " ");
}

function gradeQuestion(
  q: IQuestion,
  rawResponse: string | string[]
): { isCorrect: boolean; scoreAwarded: number } {
  if (q.questionType === "mcq_multi") {
    const expected = Array.isArray(q.correctAnswer)
      ? q.correctAnswer.map(normalizeStr).sort()
      : [normalizeStr(String(q.correctAnswer))];
    const actual = Array.isArray(rawResponse)
      ? rawResponse.map(normalizeStr).sort()
      : [normalizeStr(String(rawResponse))];
    const match = JSON.stringify(expected) === JSON.stringify(actual);
    return { isCorrect: match, scoreAwarded: match ? 1 : 0 };
  }

  const actualStr = normalizeStr(
    Array.isArray(rawResponse) ? rawResponse.join(" ") : String(rawResponse || "")
  );
  const expectedStr = normalizeStr(
    Array.isArray(q.correctAnswer)
      ? q.correctAnswer.join(" ")
      : String(q.correctAnswer || "")
  );

  if (q.questionType === "mcq_single" || q.questionType === "true_false") {
    const ok = actualStr === expectedStr;
    return { isCorrect: ok, scoreAwarded: ok ? 1 : 0 };
  }

  if (q.questionType === "fill_blank") {
    const ok =
      actualStr === expectedStr ||
      (expectedStr.length >= 3 && actualStr.includes(expectedStr));
    return { isCorrect: ok, scoreAwarded: ok ? 1 : 0 };
  }

  // Open-ended short_answer / conceptual / application: token-overlap rubric
  if (!actualStr) return { isCorrect: false, scoreAwarded: 0 };
  const stop = new Set(["the", "and", "for", "with", "that", "this", "from", "into", "are", "was"]);
  const refTokens = Array.from(
    new Set(expectedStr.split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !stop.has(t)))
  );
  if (refTokens.length === 0) {
    const ok = actualStr.length >= 8;
    return { isCorrect: ok, scoreAwarded: ok ? 1 : 0 };
  }
  const actualSet = new Set(actualStr.split(/[^a-z0-9]+/));
  const matched = refTokens.filter((t) => actualSet.has(t)).length;
  const ratio = matched / refTokens.length;
  const ok = ratio >= 0.45;
  return { isCorrect: ok, scoreAwarded: ok ? 1 : Number(ratio.toFixed(2)) };
}

quizzesRouter.post(
  "/generate",
  validateBody(generateQuizSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof generateQuizSchema>;
      for (const id of body.documentIds) {
        if (!mongoose.Types.ObjectId.isValid(id)) {
          throw new AppError("Invalid document ID.", 400, "INVALID_ID");
        }
      }
      const docs = await StudyDocument.find({
        _id: { $in: body.documentIds },
        userId: req.user!.id,
      }).lean();
      if (docs.length !== body.documentIds.length) {
        throw new AppError("Selected document(s) not found.", 404, "DOCUMENT_NOT_FOUND");
      }

      const prefs = await UserLearningPreferences.findOne({
        userId: req.user!.id,
      }).lean();

      const aiRes = await generateQuizInAiService({
        userId: req.user!.id,
        documentIds: body.documentIds,
        topicFocus: body.topicFocus,
        difficulty: body.difficulty,
        numQuestions: body.numQuestions,
        questionTypes: body.questionTypes,
        preferredProvider: prefs?.preferredLlmProvider,
        allowHostedAi: prefs?.allowHostedAiProcessing ?? true,
      });

      const quiz = await Quiz.create({
        userId: req.user!.id,
        documentIds: body.documentIds,
        topicFocus: body.topicFocus,
        title: aiRes.quiz.title || "Practice Quiz",
        difficulty: body.difficulty,
        practiceRevealAllowed: body.practiceRevealAllowed,
        questionIds: [],
      });

      const createdQuestions = await Question.insertMany(
        (aiRes.quiz.questions || []).map((q) => ({
          userId: req.user!.id,
          quizId: quiz._id,
          documentId: body.documentIds[0],
          topicName: q.topic_name || body.topicFocus || "General",
          questionType: q.question_type || "mcq_single",
          difficulty: q.difficulty || "medium",
          prompt: q.prompt,
          options: q.options || [],
          correctAnswer: q.correct_answer,
          explanation: q.explanation || "",
          sourcePages: q.source_pages || [],
        }))
      );

      quiz.questionIds = createdQuestions.map((q) => q._id);
      await quiz.save();

      res.status(201).json({
        quiz,
        questionsCount: createdQuestions.length,
      });
    } catch (err) {
      next(err);
    }
  }
);

quizzesRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const quizzes = await Quiz.find({ userId: req.user!.id })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ quizzes });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.get("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new AppError("Invalid quiz ID.", 400, "INVALID_ID");
    }
    const quiz = await Quiz.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    }).lean();
    if (!quiz) throw new AppError("Quiz not found.", 404, "QUIZ_NOT_FOUND");

    const questions = await Question.find({
      quizId: quiz._id,
      userId: req.user!.id,
    }).lean();

    // Hide correct answers and explanations unless practiceRevealAllowed is enabled
    const sanitized = questions.map((q) => ({
      _id: q._id,
      quizId: q.quizId,
      topicName: q.topicName,
      questionType: q.questionType,
      difficulty: q.difficulty,
      prompt: q.prompt,
      options: q.options,
      sourcePages: q.sourcePages,
      ...(quiz.practiceRevealAllowed
        ? { correctAnswer: q.correctAnswer, explanation: q.explanation }
        : {}),
    }));

    res.json({ quiz, questions: sanitized });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.post(
  "/:id/attempts",
  validateBody(submitAttemptSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        throw new AppError("Invalid quiz ID.", 400, "INVALID_ID");
      }
      const quiz = await Quiz.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      });
      if (!quiz) throw new AppError("Quiz not found.", 404, "QUIZ_NOT_FOUND");

      const questions = await Question.find({
        quizId: quiz._id,
        userId: req.user!.id,
      });
      const qMap = new Map(questions.map((q) => [q._id.toString(), q]));

      const body = req.body as z.infer<typeof submitAttemptSchema>;
      const responseMap = new Map(
        body.answers.map((a) => [a.questionId, a.userResponse])
      );

      let totalScore = 0;
      const gradedAnswers = questions.map((q) => {
        const userResp = responseMap.get(q._id.toString()) ?? "";
        const graded = gradeQuestion(q, userResp);
        totalScore += graded.scoreAwarded;
        return {
          questionId: q._id,
          topicName: q.topicName,
          difficulty: q.difficulty,
          userResponse: userResp,
          isCorrect: graded.isCorrect,
          scoreAwarded: graded.scoreAwarded,
        };
      });

      const maxScore = questions.length || 1;
      const accuracyPercent = Math.round((totalScore / maxScore) * 100);

      const attempt = await QuizAttempt.create({
        userId: req.user!.id,
        quizId: quiz._id,
        answers: gradedAnswers,
        totalScore: Number(totalScore.toFixed(2)),
        maxScore,
        accuracyPercent,
        durationSeconds: body.durationSeconds,
        completedAt: new Date(),
      });

      await Promise.all([
        refreshTopicMasteriesForUser(
          req.user!.id,
          questions.map((q) => q.topicName)
        ),
        StudySession.create({
          userId: req.user!.id,
          documentId: quiz.documentIds[0],
          module: "quiz",
          topicName: quiz.topicFocus || questions[0]?.topicName,
          durationSeconds: Math.max(1, body.durationSeconds),
        }),
      ]);

      const review = questions.map((q, idx) => ({
        questionId: q._id,
        prompt: q.prompt,
        topicName: q.topicName,
        questionType: q.questionType,
        options: q.options,
        userResponse: gradedAnswers[idx]?.userResponse,
        correctAnswer: q.correctAnswer,
        isCorrect: gradedAnswers[idx]?.isCorrect,
        explanation: q.explanation,
        sourcePages: q.sourcePages,
      }));

      res.status(201).json({ attempt, review });
    } catch (err) {
      next(err);
    }
  }
);

quizzesRouter.get("/:id/attempts", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new AppError("Invalid quiz ID.", 400, "INVALID_ID");
    }
    const attempts = await QuizAttempt.find({
      quizId: req.params.id,
      userId: req.user!.id,
    })
      .sort({ completedAt: -1 })
      .lean();
    res.json({ attempts });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new AppError("Invalid quiz ID.", 400, "INVALID_ID");
    }
    const deleted = await Quiz.findOneAndDelete({
      _id: req.params.id,
      userId: req.user!.id,
    });
    if (!deleted) throw new AppError("Quiz not found.", 404, "QUIZ_NOT_FOUND");
    await Promise.all([
      Question.deleteMany({ quizId: deleted._id, userId: req.user!.id }),
      QuizAttempt.deleteMany({ quizId: deleted._id, userId: req.user!.id }),
    ]);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
