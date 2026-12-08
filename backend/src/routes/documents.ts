import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import mongoose from "mongoose";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { env } from "../config/env.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { Conversation } from "../models/Conversation.js";
import { StudyDocument } from "../models/Document.js";
import { DocumentChunk } from "../models/DocumentChunk.js";
import { Flashcard } from "../models/Flashcard.js";
import { FlashcardCollection } from "../models/FlashcardCollection.js";
import { Message } from "../models/Message.js";
import { Note } from "../models/Note.js";
import { ProcessingJob } from "../models/ProcessingJob.js";
import { Question } from "../models/Question.js";
import { Quiz } from "../models/Quiz.js";
import { Summary } from "../models/Summary.js";
import { Topic } from "../models/Topic.js";
import { TopicRelationship } from "../models/TopicRelationship.js";
import { UserLearningPreferences } from "../models/UserLearningPreferences.js";
import {
  deleteDocumentVectorsInAiService,
  explainSelectionInAiService,
  ingestDocumentInAiService,
  retrieveChunksFromAiService,
} from "../services/aiClient.js";
import { AppError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { hasPdfMagicHeader, resolveStoredUploadPath } from "../utils/pdfSecurity.js";

export const documentsRouter = Router();

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.user?.id || "anonymous";
    const userDir = path.join(env.UPLOAD_ROOT, userId);
    fs.mkdirSync(userDir, { recursive: true });
    cb(null, userDir);
  },
  filename: (_req, _file, cb) => {
    cb(null, `${uuidv4()}.pdf`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: env.MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isPdfMime =
      file.mimetype === "application/pdf" ||
      file.mimetype === "application/x-pdf" ||
      file.mimetype === "application/octet-stream";
    if (ext !== ".pdf" || !isPdfMime) {
      cb(new AppError("Only PDF files (.pdf) are allowed.", 400, "INVALID_FILE_TYPE"));
      return;
    }
    cb(null, true);
  },
});

async function runIngestionPipeline(params: {
  userId: string;
  documentId: string;
  jobId: string;
  title: string;
  filePath: string;
}): Promise<void> {
  try {
    await Promise.all([
      StudyDocument.findByIdAndUpdate(params.documentId, { status: "processing" }),
      ProcessingJob.findByIdAndUpdate(params.jobId, {
        status: "processing",
        progressPercent: 25,
        currentStep: "Extracting text, running OCR if needed, and indexing vectors",
        startedAt: new Date(),
      }),
    ]);

    const ingestResult = await ingestDocumentInAiService({
      userId: params.userId,
      documentId: params.documentId,
      documentTitle: params.title,
      filePath: params.filePath,
    });

    await DocumentChunk.deleteMany({
      userId: params.userId,
      documentId: params.documentId,
    });

    if (ingestResult.chunks.length > 0) {
      await DocumentChunk.insertMany(
        ingestResult.chunks.map((c) => ({
          userId: params.userId,
          documentId: params.documentId,
          chromaId: c.chroma_id,
          pageNumber: c.page_number,
          chunkIndex: c.chunk_index,
          charStart: c.char_start,
          charEnd: c.char_end,
          tokenEstimate: c.token_estimate,
          extractionMethod: c.extraction_method,
          previewText: c.preview_text,
        }))
      );
    }

    await Promise.all([
      StudyDocument.findByIdAndUpdate(params.documentId, {
        status: "ready",
        title: ingestResult.title || params.title,
        author: ingestResult.author || "",
        pageCount: ingestResult.page_count,
        ocrPagesCount: ingestResult.ocr_pages_count,
        chunkCount: ingestResult.chunk_count,
        errorMessage: undefined,
      }),
      ProcessingJob.findByIdAndUpdate(params.jobId, {
        status: "ready",
        progressPercent: 100,
        currentStep: "Indexed and ready for learning",
        completedAt: new Date(),
      }),
    ]);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to process PDF document.";
    logger.error("Document ingestion failed", {
      documentId: params.documentId,
      userId: params.userId,
      error: message,
    });
    await Promise.all([
      StudyDocument.findByIdAndUpdate(params.documentId, {
        status: "failed",
        errorMessage: message,
      }),
      ProcessingJob.findByIdAndUpdate(params.jobId, {
        status: "failed",
        progressPercent: 100,
        currentStep: "Processing failed",
        errorMessage: message,
        completedAt: new Date(),
      }),
    ]);
  }
}

function assertValidObjectId(id: string): void {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid document ID.", 400, "INVALID_ID");
  }
}

documentsRouter.use(requireAuth);

documentsRouter.post(
  "/upload",
  upload.single("file"),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const file = req.file;
      if (!file) {
        throw new AppError("PDF file is required under field 'file'.", 400, "FILE_REQUIRED");
      }

      if (!hasPdfMagicHeader(file.path)) {
        fs.unlinkSync(file.path);
        throw new AppError(
          "Uploaded file failed PDF header validation (%PDF-).",
          400,
          "INVALID_PDF_CONTENT"
        );
      }

      const customTitle =
        typeof req.body?.title === "string" && req.body.title.trim()
          ? req.body.title.trim()
          : path.parse(file.originalname).name;

      const relativeKey = path.relative(env.UPLOAD_ROOT, file.path);

      const doc = await StudyDocument.create({
        userId: req.user!.id,
        title: customTitle,
        originalFilename: file.originalname,
        storageKey: relativeKey,
        mimeType: "application/pdf",
        fileSizeBytes: file.size,
        status: "queued",
      });

      const job = await ProcessingJob.create({
        userId: req.user!.id,
        documentId: doc._id,
        jobType: "ingest",
        status: "queued",
        progressPercent: 10,
        currentStep: "PDF validated and queued",
      });

      // Run ingestion asynchronously so upload responds immediately with job handle
      void runIngestionPipeline({
        userId: req.user!.id,
        documentId: doc._id.toString(),
        jobId: job._id.toString(),
        title: customTitle,
        filePath: file.path,
      });

      res.status(201).json({
        document: doc,
        job,
      });
    } catch (err) {
      next(err);
    }
  }
);

documentsRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const docs = await StudyDocument.find({ userId: req.user!.id })
      .sort({ updatedAt: -1 })
      .lean();
    res.json({ documents: docs });
  } catch (err) {
    next(err);
  }
});

const searchSchema = z.object({
  query: z.string().trim().min(1, "Search query is required").max(500),
  documentIds: z.array(z.string()).optional(),
  topK: z.number().int().min(1).max(20).optional(),
});

documentsRouter.post(
  "/search",
  validateBody(searchSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { query, documentIds, topK } = req.body as z.infer<typeof searchSchema>;

      let scopedDocIds: string[] | undefined;
      if (documentIds && documentIds.length > 0) {
        documentIds.forEach(assertValidObjectId);
        const owned = await StudyDocument.find({
          _id: { $in: documentIds },
          userId: req.user!.id,
        })
          .select("_id")
          .lean();
        scopedDocIds = owned.map((d) => d._id.toString());
        if (scopedDocIds.length === 0) {
          res.json({ query, results: [] });
          return;
        }
      }

      const data = await retrieveChunksFromAiService({
        userId: req.user!.id,
        query,
        documentIds: scopedDocIds,
        topK: topK ?? 6,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

documentsRouter.get("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    assertValidObjectId(req.params.id);
    const doc = await StudyDocument.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    }).lean();
    if (!doc) {
      throw new AppError("Document not found.", 404, "DOCUMENT_NOT_FOUND");
    }

    const latestJob = await ProcessingJob.findOne({
      documentId: doc._id,
      userId: req.user!.id,
    })
      .sort({ createdAt: -1 })
      .lean();

    res.json({ document: doc, job: latestJob });
  } catch (err) {
    next(err);
  }
});

documentsRouter.get("/:id/status", async (req: AuthenticatedRequest, res, next) => {
  try {
    assertValidObjectId(req.params.id);
    const doc = await StudyDocument.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    }).lean();
    if (!doc) {
      throw new AppError("Document not found.", 404, "DOCUMENT_NOT_FOUND");
    }

    const job = await ProcessingJob.findOne({
      documentId: doc._id,
      userId: req.user!.id,
    })
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      status: doc.status,
      progressPercent: job?.progressPercent ?? (doc.status === "ready" ? 100 : 0),
      currentStep: job?.currentStep ?? doc.status,
      errorMessage: doc.errorMessage || job?.errorMessage,
      document: doc,
    });
  } catch (err) {
    next(err);
  }
});

documentsRouter.get("/:id/file", async (req: AuthenticatedRequest, res, next) => {
  try {
    assertValidObjectId(req.params.id);
    const doc = await StudyDocument.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    });
    if (!doc) {
      throw new AppError("Document not found.", 404, "DOCUMENT_NOT_FOUND");
    }

    const filePath = resolveStoredUploadPath(doc.storageKey);
    if (!fs.existsSync(filePath)) {
      throw new AppError("Stored PDF file missing on disk.", 404, "FILE_MISSING");
    }

    doc.lastOpenedAt = new Date();
    await doc.save();

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${path.basename(doc.originalFilename).replace(/"/g, "")}"`
    );
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    next(err);
  }
});

documentsRouter.get("/:id/chunks", async (req: AuthenticatedRequest, res, next) => {
  try {
    assertValidObjectId(req.params.id);
    const doc = await StudyDocument.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    }).lean();
    if (!doc) {
      throw new AppError("Document not found.", 404, "DOCUMENT_NOT_FOUND");
    }

    const filter: Record<string, unknown> = {
      documentId: doc._id,
      userId: req.user!.id,
    };

    if (typeof req.query.page === "string" && /^\d+$/.test(req.query.page)) {
      filter.pageNumber = Number(req.query.page);
    }
    if (typeof req.query.q === "string" && req.query.q.trim()) {
      const escaped = req.query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.previewText = { $regex: escaped, $options: "i" };
    }

    const chunks = await DocumentChunk.find(filter)
      .sort({ pageNumber: 1, chunkIndex: 1 })
      .limit(200)
      .lean();

    res.json({ chunks });
  } catch (err) {
    next(err);
  }
});

documentsRouter.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    assertValidObjectId(req.params.id);
    const doc = await StudyDocument.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    });
    if (!doc) {
      throw new AppError("Document not found.", 404, "DOCUMENT_NOT_FOUND");
    }

    const cascade = req.query.cascade !== "false";

    try {
      await deleteDocumentVectorsInAiService({
        userId: req.user!.id,
        documentId: doc._id.toString(),
      });
    } catch (err) {
      logger.warn("Could not purge Chroma vectors during document delete", {
        documentId: doc._id.toString(),
        error: err instanceof Error ? err.message : String(err),
      });
    }

    try {
      const filePath = resolveStoredUploadPath(doc.storageKey);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (err) {
      logger.warn("Could not remove PDF file during delete", {
        documentId: doc._id.toString(),
        error: err instanceof Error ? err.message : String(err),
      });
    }

    await DocumentChunk.deleteMany({ documentId: doc._id, userId: req.user!.id });
    await ProcessingJob.deleteMany({ documentId: doc._id, userId: req.user!.id });

    if (cascade) {
      const exclusiveConvs = await Conversation.find({
        userId: req.user!.id,
        documentIds: [doc._id],
      })
        .select("_id")
        .lean();
      if (exclusiveConvs.length > 0) {
        const convIds = exclusiveConvs.map((c) => c._id);
        await Message.deleteMany({ conversationId: { $in: convIds }, userId: req.user!.id });
        await Conversation.deleteMany({ _id: { $in: convIds }, userId: req.user!.id });
      }

      await Promise.all([
        Summary.deleteMany({ documentId: doc._id, userId: req.user!.id }),
        Topic.deleteMany({ documentId: doc._id, userId: req.user!.id }),
        TopicRelationship.deleteMany({ documentId: doc._id, userId: req.user!.id }),
        Note.deleteMany({ userId: req.user!.id, documentIds: [doc._id] }),
        Flashcard.deleteMany({ userId: req.user!.id, documentId: doc._id }),
        FlashcardCollection.deleteMany({ userId: req.user!.id, documentId: doc._id }),
      ]);

      const exclusiveQuizzes = await Quiz.find({
        userId: req.user!.id,
        documentIds: [doc._id],
      })
        .select("_id")
        .lean();
      if (exclusiveQuizzes.length > 0) {
        const qIds = exclusiveQuizzes.map((q) => q._id);
        await Question.deleteMany({ quizId: { $in: qIds }, userId: req.user!.id });
        await Quiz.deleteMany({ _id: { $in: qIds }, userId: req.user!.id });
      }
    } else {
      await Promise.all([
        Flashcard.updateMany(
          { userId: req.user!.id, documentId: doc._id },
          { $unset: { documentId: "" } }
        ),
        FlashcardCollection.updateMany(
          { userId: req.user!.id, documentId: doc._id },
          { $unset: { documentId: "" } }
        ),
        Summary.deleteMany({ documentId: doc._id, userId: req.user!.id }),
        Topic.deleteMany({ documentId: doc._id, userId: req.user!.id }),
        TopicRelationship.deleteMany({ documentId: doc._id, userId: req.user!.id }),
      ]);
    }
    await Promise.all([
      Conversation.updateMany(
        { userId: req.user!.id, documentIds: doc._id },
        { $pull: { documentIds: doc._id } }
      ),
      Note.updateMany(
        { userId: req.user!.id, documentIds: doc._id },
        { $pull: { documentIds: doc._id } }
      ),
      Quiz.updateMany(
        { userId: req.user!.id, documentIds: doc._id },
        { $pull: { documentIds: doc._id } }
      ),
    ]);

    await StudyDocument.deleteOne({ _id: doc._id, userId: req.user!.id });

    res.json({
      deleted: true,
      documentId: doc._id.toString(),
      cascadeDerived: cascade,
    });
  } catch (err) {
    next(err);
  }
});

const explainSelectionSchema = z.object({
  selectedText: z.string().trim().min(3).max(4000),
  pageNumber: z.number().int().min(1),
  actionType: z
    .enum(["explain", "summarize", "examples", "quiz"])
    .default("explain"),
  teachingMode: z.enum(["direct", "socratic"]).optional(),
  explanationStyle: z
    .enum([
      "simple",
      "detailed",
      "exam_oriented",
      "step_by_step_derivation",
      "examples_analogies",
    ])
    .optional(),
});

documentsRouter.post(
  "/:id/explain-selection",
  validateBody(explainSelectionSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      assertValidObjectId(req.params.id);
      const doc = await StudyDocument.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      }).lean();
      if (!doc) {
        throw new AppError("Document not found.", 404, "DOCUMENT_NOT_FOUND");
      }

      const body = req.body as z.infer<typeof explainSelectionSchema>;
      const prefs = await UserLearningPreferences.findOne({
        userId: req.user!.id,
      }).lean();

      const result = await explainSelectionInAiService({
        userId: req.user!.id,
        documentId: doc._id.toString(),
        documentTitle: doc.title,
        selectedText: body.selectedText,
        pageNumber: body.pageNumber,
        actionType: body.actionType,
        teachingMode: body.teachingMode || prefs?.defaultTeachingMode || "direct",
        explanationStyle:
          body.explanationStyle || prefs?.defaultExplanationStyle || "detailed",
        preferredProvider: prefs?.preferredLlmProvider,
        allowHostedAi: prefs?.allowHostedAiProcessing ?? true,
      });

      res.json({
        answerMarkdown: result.answer_markdown,
        grounding: result.grounding,
        citations: result.citations.map((c) => ({
          sourceTag: c.source_tag,
          documentId: c.document_id,
          documentTitle: c.document_title,
          pageNumber: c.page_number,
          chunkIndex: c.chunk_index,
          score: c.score,
          snippet: c.snippet,
        })),
        providerUsed: result.provider_used,
        modelUsed: result.model_used,
      });
    } catch (err) {
      next(err);
    }
  }
);
