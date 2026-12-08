import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { env } from "../config/env.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { StudyDocument } from "../models/Document.js";
import { DocumentChunk } from "../models/DocumentChunk.js";
import { Flashcard } from "../models/Flashcard.js";
import { FlashcardCollection } from "../models/FlashcardCollection.js";
import { Note } from "../models/Note.js";
import { Topic } from "../models/Topic.js";
import { TopicRelationship } from "../models/TopicRelationship.js";
import { UserLearningPreferences } from "../models/UserLearningPreferences.js";
import { getAiServiceHealth } from "../services/aiClient.js";

export const settingsRouter = Router();

const updateSettingsSchema = z.object({
  defaultTeachingMode: z.enum(["direct", "socratic"]).optional(),
  defaultExplanationStyle: z
    .enum([
      "simple",
      "detailed",
      "exam_oriented",
      "step_by_step_derivation",
      "examples_analogies",
    ])
    .optional(),
  preferredLlmProvider: z
    .enum(["gemini", "openai_compatible", "ollama", "local_only"])
    .optional(),
  allowHostedAiProcessing: z.boolean().optional(),
  voiceEnabled: z.boolean().optional(),
  ttsRate: z.number().min(0.5).max(2.0).optional(),
  dailyReviewGoal: z.number().int().min(5).max(200).optional(),
});

settingsRouter.use(requireAuth);

settingsRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    let prefs = await UserLearningPreferences.findOne({
      userId: req.user!.id,
    });
    if (!prefs) {
      prefs = await UserLearningPreferences.create({ userId: req.user!.id });
    }
    res.json({ preferences: prefs });
  } catch (err) {
    next(err);
  }
});

settingsRouter.put(
  "/",
  validateBody(updateSettingsSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const updates = req.body as z.infer<typeof updateSettingsSchema>;
      const prefs = await UserLearningPreferences.findOneAndUpdate(
        { userId: req.user!.id },
        { $set: updates },
        { new: true, upsert: true, runValidators: true }
      );
      res.json({ preferences: prefs });
    } catch (err) {
      next(err);
    }
  }
);

settingsRouter.get("/ai-status", async (_req: AuthenticatedRequest, res, next) => {
  try {
    const aiHealth = await getAiServiceHealth();
    res.json({ aiService: aiHealth });
  } catch (err) {
    next(err);
  }
});

// Minimal valid 1-page PDF bytes containing StudyForge sample text for explicit Demo Data mode
function buildSampleDemoPdfBuffer(): Buffer {
  const streamContent =
    "BT /F1 14 Tf 50 720 Td ([DEMO DATA] StudyForge Sample: Thermodynamics & Entropy) Tj 0 -28 Td /F1 11 Tf (First Law: Conservation of energy dU = dQ - dW.) Tj 0 -20 Td (Second Law: Total entropy of an isolated system never decreases.) Tj ET";
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${Buffer.byteLength(streamContent)} >> stream\n${streamContent}\nendstream endobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

settingsRouter.post("/demo-seed", async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const existing = await StudyDocument.findOne({ userId, isDemoData: true }).lean();
    if (existing) {
      res.json({ seeded: true, message: "Demo workspace data is already loaded." });
      return;
    }

    const userDir = path.join(env.UPLOAD_ROOT, userId);
    fs.mkdirSync(userDir, { recursive: true });
    const filename = `${uuidv4()}.pdf`;
    const fullPath = path.join(userDir, filename);
    const pdfBytes = buildSampleDemoPdfBuffer();
    fs.writeFileSync(fullPath, pdfBytes);

    const doc = await StudyDocument.create({
      userId,
      title: "[DEMO] Thermodynamics Sample Guide",
      author: "StudyForge Demo",
      originalFilename: "demo-thermodynamics.pdf",
      storageKey: path.relative(env.UPLOAD_ROOT, fullPath),
      mimeType: "application/pdf",
      fileSizeBytes: pdfBytes.length,
      pageCount: 1,
      ocrPagesCount: 0,
      chunkCount: 1,
      status: "ready",
      isDemoData: true,
    });

    await DocumentChunk.create({
      userId,
      documentId: doc._id,
      chromaId: `demo:${doc._id.toString()}:1:0`,
      pageNumber: 1,
      chunkIndex: 0,
      charStart: 0,
      charEnd: 140,
      tokenEstimate: 35,
      extractionMethod: "pymupdf",
      previewText:
        "[DEMO DATA] First Law: Conservation of energy dU = dQ - dW. Second Law: Total entropy of an isolated system never decreases.",
    });

    await Note.create({
      userId,
      documentIds: [doc._id],
      title: "[DEMO] Laws of Thermodynamics",
      noteType: "quick_revision",
      depth: "standard",
      tags: ["demo-data", "thermodynamics"],
      sections: [
        {
          id: uuidv4(),
          heading: "First & Second Laws (Demo Sample)",
          contentMarkdown:
            "- **First Law**: `dU = dQ - dW`\n- **Second Law**: Total entropy `S` of an isolated system does not decrease.",
          sourcePages: [1],
        },
      ],
    });

    const col = await FlashcardCollection.create({
      userId,
      documentId: doc._id,
      name: "[DEMO] Thermodynamics Deck",
      description: "Explicitly labeled demo sample cards",
      cardCount: 2,
    });

    await Flashcard.insertMany([
      {
        userId,
        collectionId: col._id,
        documentId: doc._id,
        topicName: "First Law",
        front: "[DEMO] State the First Law of Thermodynamics.",
        back: "Energy is conserved: dU = dQ - dW.",
        sourcePages: [1],
      },
      {
        userId,
        collectionId: col._id,
        documentId: doc._id,
        topicName: "Entropy",
        front: "[DEMO] What does the Second Law say about entropy in an isolated system?",
        back: "Total entropy never decreases (dS >= 0).",
        sourcePages: [1],
      },
    ]);

    await Topic.insertMany([
      {
        userId,
        documentId: doc._id,
        name: "First Law",
        slug: "first-law",
        description: "Conservation of internal energy",
        sourcePages: [1],
        isInferred: false,
      },
      {
        userId,
        documentId: doc._id,
        name: "Entropy",
        slug: "entropy",
        description: "Measure of irreversibility in isolated systems",
        sourcePages: [1],
        isInferred: false,
      },
    ]);

    await TopicRelationship.create({
      userId,
      documentId: doc._id,
      sourceSlug: "first-law",
      targetSlug: "entropy",
      relationType: "related",
      isInferred: true,
      evidenceSnippet: "Both govern thermodynamic state transitions.",
      sourcePages: [1],
    });

    res.status(201).json({
      seeded: true,
      message: "Loaded explicitly labeled demo workspace items.",
    });
  } catch (err) {
    next(err);
  }
});

settingsRouter.delete("/demo-seed", async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const demoDocs = await StudyDocument.find({ userId, isDemoData: true }).lean();
    const demoDocIds = demoDocs.map((d) => d._id);

    for (const d of demoDocs) {
      const p = path.resolve(env.UPLOAD_ROOT, d.storageKey);
      if (fs.existsSync(p)) {
        fs.unlinkSync(p);
      }
    }

    await Promise.all([
      StudyDocument.deleteMany({ userId, isDemoData: true }),
      DocumentChunk.deleteMany({ userId, documentId: { $in: demoDocIds } }),
      Note.deleteMany({ userId, documentIds: { $in: demoDocIds } }),
      Flashcard.deleteMany({ userId, documentId: { $in: demoDocIds } }),
      FlashcardCollection.deleteMany({ userId, documentId: { $in: demoDocIds } }),
      Topic.deleteMany({ userId, documentId: { $in: demoDocIds } }),
      TopicRelationship.deleteMany({ userId, documentId: { $in: demoDocIds } }),
    ]);

    res.json({ cleared: true });
  } catch (err) {
    next(err);
  }
});
