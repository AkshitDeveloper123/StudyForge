import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { Conversation } from "../models/Conversation.js";
import { StudyDocument } from "../models/Document.js";
import { Message } from "../models/Message.js";
import { UserLearningPreferences } from "../models/UserLearningPreferences.js";
import { tutorChatInAiService } from "../services/aiClient.js";
import { AppError } from "../utils/errors.js";

export const tutorRouter = Router();
tutorRouter.use(requireAuth);

const teachingModeEnum = z.enum(["direct", "socratic"]);
const styleEnum = z.enum([
  "simple",
  "detailed",
  "exam_oriented",
  "step_by_step_derivation",
  "examples_analogies",
]);

const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  documentIds: z.array(z.string()).default([]),
  teachingMode: teachingModeEnum.optional(),
  explanationStyle: styleEnum.optional(),
});

const updateConversationSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  documentIds: z.array(z.string()).optional(),
  teachingMode: teachingModeEnum.optional(),
  explanationStyle: styleEnum.optional(),
});

const postMessageSchema = z.object({
  content: z.string().trim().min(1, "Message cannot be empty").max(4000),
  teachingMode: teachingModeEnum.optional(),
  explanationStyle: styleEnum.optional(),
  documentIds: z.array(z.string()).optional(),
  selectedTextContext: z.string().max(4000).optional(),
  selectedPage: z.number().int().min(1).optional(),
});

async function resolveOwnedDocIds(userId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  for (const id of ids) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError("Invalid document ID in conversation.", 400, "INVALID_ID");
    }
  }
  const owned = await StudyDocument.find({ _id: { $in: ids }, userId })
    .select("_id")
    .lean();
  if (owned.length !== ids.length) {
    throw new AppError(
      "One or more selected documents were not found.",
      404,
      "DOCUMENT_NOT_FOUND"
    );
  }
  return owned.map((d) => d._id.toString());
}

tutorRouter.post(
  "/",
  validateBody(createConversationSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof createConversationSchema>;
      const ownedDocIds = await resolveOwnedDocIds(req.user!.id, body.documentIds);
      const prefs = await UserLearningPreferences.findOne({
        userId: req.user!.id,
      }).lean();

      const conv = await Conversation.create({
        userId: req.user!.id,
        title: body.title || "New Study Session",
        documentIds: ownedDocIds,
        teachingMode: body.teachingMode || prefs?.defaultTeachingMode || "direct",
        explanationStyle:
          body.explanationStyle || prefs?.defaultExplanationStyle || "detailed",
        lastMessageAt: new Date(),
      });

      res.status(201).json({ conversation: conv });
    } catch (err) {
      next(err);
    }
  }
);

tutorRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const conversations = await Conversation.find({ userId: req.user!.id })
      .sort({ lastMessageAt: -1 })
      .lean();
    res.json({ conversations });
  } catch (err) {
    next(err);
  }
});

tutorRouter.patch(
  "/:id",
  validateBody(updateConversationSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        throw new AppError("Invalid conversation ID.", 400, "INVALID_ID");
      }
      const updates = req.body as z.infer<typeof updateConversationSchema>;
      const patch: Record<string, unknown> = { ...updates };
      if (updates.documentIds !== undefined) {
        patch.documentIds = await resolveOwnedDocIds(
          req.user!.id,
          updates.documentIds
        );
      }

      const conv = await Conversation.findOneAndUpdate(
        { _id: req.params.id, userId: req.user!.id },
        { $set: patch },
        { new: true, runValidators: true }
      );
      if (!conv) {
        throw new AppError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
      }
      res.json({ conversation: conv });
    } catch (err) {
      next(err);
    }
  }
);

tutorRouter.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new AppError("Invalid conversation ID.", 400, "INVALID_ID");
    }
    const conv = await Conversation.findOneAndDelete({
      _id: req.params.id,
      userId: req.user!.id,
    });
    if (!conv) {
      throw new AppError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
    }
    await Message.deleteMany({ conversationId: conv._id, userId: req.user!.id });
    res.json({ deleted: true, conversationId: conv._id.toString() });
  } catch (err) {
    next(err);
  }
});

tutorRouter.get("/:id/messages", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new AppError("Invalid conversation ID.", 400, "INVALID_ID");
    }
    const conv = await Conversation.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    }).lean();
    if (!conv) {
      throw new AppError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
    }

    const messages = await Message.find({
      conversationId: conv._id,
      userId: req.user!.id,
    })
      .sort({ createdAt: 1 })
      .lean();

    res.json({ conversation: conv, messages });
  } catch (err) {
    next(err);
  }
});

tutorRouter.post(
  "/:id/messages",
  validateBody(postMessageSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        throw new AppError("Invalid conversation ID.", 400, "INVALID_ID");
      }
      const conv = await Conversation.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      });
      if (!conv) {
        throw new AppError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
      }

      const body = req.body as z.infer<typeof postMessageSchema>;
      const activeMode = body.teachingMode || conv.teachingMode;
      const activeStyle = body.explanationStyle || conv.explanationStyle;

      const activeDocIds =
        body.documentIds !== undefined
          ? await resolveOwnedDocIds(req.user!.id, body.documentIds)
          : conv.documentIds.map((id) => id.toString());

      const priorMessages = await Message.find({
        conversationId: conv._id,
        userId: req.user!.id,
      })
        .sort({ createdAt: -1 })
        .limit(10)
        .lean();
      priorMessages.reverse();

      const prefs = await UserLearningPreferences.findOne({
        userId: req.user!.id,
      }).lean();

      const aiResponse = await tutorChatInAiService({
        userId: req.user!.id,
        question: body.content,
        documentIds: activeDocIds,
        history: priorMessages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        teachingMode: activeMode,
        explanationStyle: activeStyle,
        selectedText: body.selectedTextContext,
        selectedPage: body.selectedPage,
        preferredProvider: prefs?.preferredLlmProvider,
        allowHostedAi: prefs?.allowHostedAiProcessing ?? true,
      });

      const userMessage = await Message.create({
        userId: req.user!.id,
        conversationId: conv._id,
        role: "user",
        content: body.content,
        teachingMode: activeMode,
        explanationStyle: activeStyle,
        selectedTextContext: body.selectedTextContext,
        selectedPage: body.selectedPage,
      });

      const assistantMessage = await Message.create({
        userId: req.user!.id,
        conversationId: conv._id,
        role: "assistant",
        content: aiResponse.answer_markdown,
        teachingMode: activeMode,
        explanationStyle: activeStyle,
        citations: aiResponse.citations.map((c) => ({
          sourceTag: c.source_tag,
          documentId: c.document_id,
          documentTitle: c.document_title,
          pageNumber: c.page_number,
          chunkIndex: c.chunk_index,
          score: c.score,
          snippet: c.snippet,
        })),
        groundingSummary: {
          inDocument: aiResponse.grounding.in_document,
          generalBackground: aiResponse.grounding.general_background,
          limitations: aiResponse.grounding.limitations,
        },
        providerUsed: aiResponse.provider_used,
        modelUsed: aiResponse.model_used,
      });

      conv.teachingMode = activeMode;
      conv.explanationStyle = activeStyle;
      conv.lastMessageAt = new Date();
      if (conv.title === "New Study Session") {
        conv.title = body.content.slice(0, 64) + (body.content.length > 64 ? "..." : "");
      }
      await conv.save();

      res.status(201).json({
        conversation: conv,
        userMessage,
        assistantMessage,
      });
    } catch (err) {
      next(err);
    }
  }
);
