import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { StudyDocument } from "../models/Document.js";
import { Flashcard } from "../models/Flashcard.js";
import { FlashcardCollection } from "../models/FlashcardCollection.js";
import { FlashcardReview } from "../models/FlashcardReview.js";
import { StudySession } from "../models/StudySession.js";
import { UserLearningPreferences } from "../models/UserLearningPreferences.js";
import { computeSm2, refreshTopicMasteriesForUser } from "../services/adaptiveService.js";
import { generateFlashcardsInAiService } from "../services/aiClient.js";
import { AppError } from "../utils/errors.js";

export const flashcardsRouter = Router();
flashcardsRouter.use(requireAuth);

const generateCardsSchema = z.object({
  documentIds: z.array(z.string()).min(1, "Select at least one document"),
  topicFocus: z.string().trim().max(200).optional(),
  numCards: z.number().int().min(1).max(30).default(8),
  collectionId: z.string().optional(),
});

const createCollectionSchema = z.object({
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().max(500).optional(),
});

const createCardSchema = z.object({
  collectionId: z.string(),
  topicName: z.string().trim().min(1).max(120).default("General"),
  front: z.string().trim().min(1),
  back: z.string().trim().min(1),
  sourcePages: z.array(z.number().int().min(1)).default([]),
});

const updateCardSchema = z.object({
  front: z.string().trim().min(1).optional(),
  back: z.string().trim().min(1).optional(),
  topicName: z.string().trim().min(1).max(120).optional(),
  status: z.enum(["needs_revision", "uncertain", "known"]).optional(),
});

const reviewCardSchema = z.object({
  rating: z.number().int().min(0).max(5),
});

flashcardsRouter.post(
  "/generate",
  validateBody(generateCardsSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof generateCardsSchema>;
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

      const aiRes = await generateFlashcardsInAiService({
        userId: req.user!.id,
        documentIds: body.documentIds,
        topicFocus: body.topicFocus,
        numCards: body.numCards,
        preferredProvider: prefs?.preferredLlmProvider,
        allowHostedAi: prefs?.allowHostedAiProcessing ?? true,
      });

      let collection = body.collectionId
        ? await FlashcardCollection.findOne({
            _id: body.collectionId,
            userId: req.user!.id,
          })
        : null;

      if (!collection) {
        collection = await FlashcardCollection.create({
          userId: req.user!.id,
          documentId: body.documentIds[0],
          name: aiRes.deck.collection_name || `${docs[0].title} Flashcards`,
          description: body.topicFocus ? `Topic: ${body.topicFocus}` : "",
          cardCount: 0,
        });
      }

      const now = new Date();
      const inserted = await Flashcard.insertMany(
        (aiRes.deck.cards || []).map((c) => ({
          userId: req.user!.id,
          collectionId: collection!._id,
          documentId: body.documentIds[0],
          topicName: c.topic_name || body.topicFocus || "General",
          front: c.front,
          back: c.back,
          sourcePages: c.source_pages || [],
          status: "needs_revision",
          dueAt: now,
        }))
      );

      collection.cardCount = await Flashcard.countDocuments({
        collectionId: collection._id,
        userId: req.user!.id,
      });
      await collection.save();

      res.status(201).json({ collection, cards: inserted });
    } catch (err) {
      next(err);
    }
  }
);

flashcardsRouter.get("/collections", async (req: AuthenticatedRequest, res, next) => {
  try {
    const collections = await FlashcardCollection.find({ userId: req.user!.id })
      .sort({ updatedAt: -1 })
      .lean();
    res.json({ collections });
  } catch (err) {
    next(err);
  }
});

flashcardsRouter.post(
  "/collections",
  validateBody(createCollectionSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof createCollectionSchema>;
      const collection = await FlashcardCollection.create({
        userId: req.user!.id,
        name: body.name,
        description: body.description || "",
        cardCount: 0,
      });
      res.status(201).json({ collection });
    } catch (err) {
      next(err);
    }
  }
);

flashcardsRouter.get("/due", async (req: AuthenticatedRequest, res, next) => {
  try {
    const now = new Date();
    const cards = await Flashcard.find({
      userId: req.user!.id,
      dueAt: { $lte: now },
    })
      .sort({ dueAt: 1 })
      .lean();

    const overdueCount = cards.filter(
      (c) => new Date(c.dueAt).getTime() < now.getTime() - 3600 * 1000
    ).length;

    res.json({ cards, totalDue: cards.length, overdueCount });
  } catch (err) {
    next(err);
  }
});

flashcardsRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const filter: Record<string, unknown> = { userId: req.user!.id };
    if (
      typeof req.query.collectionId === "string" &&
      mongoose.Types.ObjectId.isValid(req.query.collectionId)
    ) {
      filter.collectionId = req.query.collectionId;
    }
    const cards = await Flashcard.find(filter).sort({ dueAt: 1 }).lean();
    res.json({ cards });
  } catch (err) {
    next(err);
  }
});

flashcardsRouter.post(
  "/",
  validateBody(createCardSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof createCardSchema>;
      if (!mongoose.Types.ObjectId.isValid(body.collectionId)) {
        throw new AppError("Invalid collection ID.", 400, "INVALID_ID");
      }
      const collection = await FlashcardCollection.findOne({
        _id: body.collectionId,
        userId: req.user!.id,
      });
      if (!collection) {
        throw new AppError("Collection not found.", 404, "COLLECTION_NOT_FOUND");
      }

      const card = await Flashcard.create({
        userId: req.user!.id,
        collectionId: collection._id,
        documentId: collection.documentId,
        topicName: body.topicName,
        front: body.front,
        back: body.back,
        sourcePages: body.sourcePages,
      });

      collection.cardCount = await Flashcard.countDocuments({
        collectionId: collection._id,
        userId: req.user!.id,
      });
      await collection.save();

      res.status(201).json({ card });
    } catch (err) {
      next(err);
    }
  }
);

flashcardsRouter.patch(
  "/:id",
  validateBody(updateCardSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        throw new AppError("Invalid flashcard ID.", 400, "INVALID_ID");
      }
      const updates = req.body as z.infer<typeof updateCardSchema>;
      const card = await Flashcard.findOneAndUpdate(
        { _id: req.params.id, userId: req.user!.id },
        { $set: updates },
        { new: true, runValidators: true }
      );
      if (!card) throw new AppError("Flashcard not found.", 404, "CARD_NOT_FOUND");
      res.json({ card });
    } catch (err) {
      next(err);
    }
  }
);

flashcardsRouter.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new AppError("Invalid flashcard ID.", 400, "INVALID_ID");
    }
    const deleted = await Flashcard.findOneAndDelete({
      _id: req.params.id,
      userId: req.user!.id,
    });
    if (!deleted) throw new AppError("Flashcard not found.", 404, "CARD_NOT_FOUND");

    await Promise.all([
      FlashcardReview.deleteMany({ flashcardId: deleted._id, userId: req.user!.id }),
      FlashcardCollection.findByIdAndUpdate(deleted.collectionId, {
        cardCount: await Flashcard.countDocuments({
          collectionId: deleted.collectionId,
          userId: req.user!.id,
        }),
      }),
    ]);

    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

flashcardsRouter.post(
  "/:id/review",
  validateBody(reviewCardSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        throw new AppError("Invalid flashcard ID.", 400, "INVALID_ID");
      }
      const card = await Flashcard.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      });
      if (!card) throw new AppError("Flashcard not found.", 404, "CARD_NOT_FOUND");

      const { rating } = req.body as z.infer<typeof reviewCardSchema>;
      const prevInterval = card.intervalDays;
      const sm2 = computeSm2(
        rating,
        card.repetitions,
        card.intervalDays,
        card.easeFactor,
        card.lapses
      );

      card.repetitions = sm2.repetitions;
      card.intervalDays = sm2.intervalDays;
      card.easeFactor = sm2.easeFactor;
      card.lapses = sm2.lapses;
      card.status = sm2.status;
      card.dueAt = sm2.dueAt;
      card.lastReviewedAt = new Date();
      await card.save();

      await Promise.all([
        FlashcardReview.create({
          userId: req.user!.id,
          flashcardId: card._id,
          collectionId: card.collectionId,
          topicName: card.topicName,
          rating,
          previousIntervalDays: prevInterval,
          newIntervalDays: sm2.intervalDays,
        }),
        refreshTopicMasteriesForUser(req.user!.id, [card.topicName]),
        StudySession.create({
          userId: req.user!.id,
          documentId: card.documentId,
          module: "flashcards",
          topicName: card.topicName,
          durationSeconds: 30,
        }),
      ]);

      res.json({ card, schedule: sm2 });
    } catch (err) {
      next(err);
    }
  }
);
