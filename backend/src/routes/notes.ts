import { Router } from "express";
import mongoose from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { StudyDocument } from "../models/Document.js";
import { DocumentChunk } from "../models/DocumentChunk.js";
import { Note } from "../models/Note.js";
import { Summary } from "../models/Summary.js";
import { UserLearningPreferences } from "../models/UserLearningPreferences.js";
import {
  generateNotesInAiService,
  regenerateNoteSectionInAiService,
  summarizeInAiService,
} from "../services/aiClient.js";
import { AppError } from "../utils/errors.js";

export const notesRouter = Router();
export const summariesRouter = Router();

notesRouter.use(requireAuth);
summariesRouter.use(requireAuth);

const generateNoteSchema = z.object({
  documentIds: z.array(z.string()).min(1, "Select at least one document"),
  noteType: z
    .enum([
      "comprehensive",
      "quick_revision",
      "chapter",
      "formula_sheet",
      "definitions",
      "comparison",
      "exam",
    ])
    .default("comprehensive"),
  depth: z.enum(["concise", "standard", "deep"]).default("standard"),
  topicFocus: z.string().trim().max(200).optional(),
});

const updateNoteSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  tags: z.array(z.string()).optional(),
  sections: z
    .array(
      z.object({
        id: z.string(),
        heading: z.string().trim().min(1),
        contentMarkdown: z.string(),
        sourcePages: z.array(z.number().int().min(1)).default([]),
      })
    )
    .optional(),
});

const regenerateSectionSchema = z.object({
  instruction: z.string().trim().max(400).optional(),
});

async function verifyOwnedDocuments(userId: string, ids: string[]) {
  for (const id of ids) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError("Invalid document ID.", 400, "INVALID_ID");
    }
  }
  const docs = await StudyDocument.find({ _id: { $in: ids }, userId }).lean();
  if (docs.length !== ids.length) {
    throw new AppError("One or more documents were not found.", 404, "DOCUMENT_NOT_FOUND");
  }
  return docs;
}

notesRouter.post(
  "/generate",
  validateBody(generateNoteSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof generateNoteSchema>;
      await verifyOwnedDocuments(req.user!.id, body.documentIds);
      const prefs = await UserLearningPreferences.findOne({
        userId: req.user!.id,
      }).lean();

      const aiRes = await generateNotesInAiService({
        userId: req.user!.id,
        documentIds: body.documentIds,
        noteType: body.noteType,
        depth: body.depth,
        topicFocus: body.topicFocus,
        preferredProvider: prefs?.preferredLlmProvider,
        allowHostedAi: prefs?.allowHostedAiProcessing ?? true,
      });

      const sections = (aiRes.note.sections || []).map((s) => ({
        id: uuidv4(),
        heading: s.heading || "Section",
        contentMarkdown: s.content_markdown || "",
        sourcePages: Array.isArray(s.source_pages) ? s.source_pages : [],
      }));

      const note = await Note.create({
        userId: req.user!.id,
        documentIds: body.documentIds,
        title: aiRes.note.title || `${body.noteType} Study Notes`,
        noteType: body.noteType,
        depth: body.depth,
        sections,
        tags: Array.isArray(aiRes.note.tags) ? aiRes.note.tags : [],
        isEdited: false,
      });

      res.status(201).json({ note });
    } catch (err) {
      next(err);
    }
  }
);

notesRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const notes = await Note.find({ userId: req.user!.id })
      .sort({ updatedAt: -1 })
      .lean();
    res.json({ notes });
  } catch (err) {
    next(err);
  }
});

notesRouter.get("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new AppError("Invalid note ID.", 400, "INVALID_ID");
    }
    const note = await Note.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    }).lean();
    if (!note) throw new AppError("Note not found.", 404, "NOTE_NOT_FOUND");
    res.json({ note });
  } catch (err) {
    next(err);
  }
});

notesRouter.patch(
  "/:id",
  validateBody(updateNoteSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        throw new AppError("Invalid note ID.", 400, "INVALID_ID");
      }
      const updates = req.body as z.infer<typeof updateNoteSchema>;
      const note = await Note.findOneAndUpdate(
        { _id: req.params.id, userId: req.user!.id },
        { $set: { ...updates, isEdited: true } },
        { new: true, runValidators: true }
      );
      if (!note) throw new AppError("Note not found.", 404, "NOTE_NOT_FOUND");
      res.json({ note });
    } catch (err) {
      next(err);
    }
  }
);

notesRouter.post(
  "/:id/sections/:sectionId/regenerate",
  validateBody(regenerateSectionSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        throw new AppError("Invalid note ID.", 400, "INVALID_ID");
      }
      const note = await Note.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      });
      if (!note) throw new AppError("Note not found.", 404, "NOTE_NOT_FOUND");

      const section = note.sections.find((s) => s.id === req.params.sectionId);
      if (!section) {
        throw new AppError("Note section not found.", 404, "SECTION_NOT_FOUND");
      }

      const prefs = await UserLearningPreferences.findOne({
        userId: req.user!.id,
      }).lean();
      const body = req.body as z.infer<typeof regenerateSectionSchema>;

      const aiRes = await regenerateNoteSectionInAiService({
        userId: req.user!.id,
        documentIds: note.documentIds.map((d) => d.toString()),
        heading: section.heading,
        existingContent: section.contentMarkdown,
        noteType: note.noteType,
        instruction: body.instruction,
        preferredProvider: prefs?.preferredLlmProvider,
        allowHostedAi: prefs?.allowHostedAiProcessing ?? true,
      });

      section.heading = aiRes.section.heading || section.heading;
      section.contentMarkdown = aiRes.section.content_markdown || section.contentMarkdown;
      section.sourcePages = Array.isArray(aiRes.section.source_pages)
        ? aiRes.section.source_pages
        : section.sourcePages;
      note.isEdited = true;
      await note.save();

      res.json({ note });
    } catch (err) {
      next(err);
    }
  }
);

notesRouter.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new AppError("Invalid note ID.", 400, "INVALID_ID");
    }
    const deleted = await Note.findOneAndDelete({
      _id: req.params.id,
      userId: req.user!.id,
    });
    if (!deleted) throw new AppError("Note not found.", 404, "NOTE_NOT_FOUND");
    res.json({ deleted: true, noteId: deleted._id.toString() });
  } catch (err) {
    next(err);
  }
});

// ---- Summaries ----

const generateSummarySchema = z.object({
  documentId: z.string(),
  summaryType: z
    .enum([
      "quick",
      "detailed",
      "chapter",
      "exam",
      "bullets",
      "concepts",
      "definitions",
      "formulas",
    ])
    .default("detailed"),
});

summariesRouter.post(
  "/generate",
  validateBody(generateSummarySchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { documentId, summaryType } = req.body as z.infer<
        typeof generateSummarySchema
      >;
      const [doc] = await verifyOwnedDocuments(req.user!.id, [documentId]);
      const chunks = await DocumentChunk.find({
        documentId: doc._id,
        userId: req.user!.id,
      })
        .sort({ pageNumber: 1, chunkIndex: 1 })
        .limit(40)
        .lean();

      const prefs = await UserLearningPreferences.findOne({
        userId: req.user!.id,
      }).lean();

      const aiRes = await summarizeInAiService({
        userId: req.user!.id,
        documentId: doc._id.toString(),
        documentTitle: doc.title,
        summaryType,
        chunks: chunks.map((c) => ({
          page_number: c.pageNumber,
          text: c.previewText,
        })),
        preferredProvider: prefs?.preferredLlmProvider,
        allowHostedAi: prefs?.allowHostedAiProcessing ?? true,
      });

      const summary = await Summary.create({
        userId: req.user!.id,
        documentId: doc._id,
        documentTitle: doc.title,
        summaryType,
        contentMarkdown: aiRes.summary.content_markdown,
        sectionSummaries: (aiRes.summary.section_summaries || []).map((s) => ({
          sectionTitle: s.section_title,
          summaryMarkdown: s.summary_markdown,
          sourcePages: s.source_pages || [],
        })),
        sourcePages: aiRes.summary.source_pages || [],
        coverageNotice: aiRes.summary.coverage_notice || "",
      });

      res.status(201).json({ summary });
    } catch (err) {
      next(err);
    }
  }
);

summariesRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const summaries = await Summary.find({ userId: req.user!.id })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ summaries });
  } catch (err) {
    next(err);
  }
});

summariesRouter.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new AppError("Invalid summary ID.", 400, "INVALID_ID");
    }
    const deleted = await Summary.findOneAndDelete({
      _id: req.params.id,
      userId: req.user!.id,
    });
    if (!deleted) throw new AppError("Summary not found.", 404, "SUMMARY_NOT_FOUND");
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
