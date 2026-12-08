import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { StudyDocument } from "../src/models/Document.js";
import { Note } from "../src/models/Note.js";
import { User } from "../src/models/User.js";

let mongoServer: MongoMemoryServer;
const app = createApp();

beforeAll(async () => {
  const binaryOpts =
    process.platform === "win32" && process.arch === "arm64" ? { arch: "x64" } : undefined;
  mongoServer = await MongoMemoryServer.create({ binary: binaryOpts });
  await connectDatabase(mongoServer.getUri());
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    StudyDocument.deleteMany({}),
    Note.deleteMany({}),
  ]);
});

afterAll(async () => {
  await disconnectDatabase();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe("Phase 5 & 6 Backend ML & Export APIs", () => {
  it("isolates exported notes by user and streams generated PDF bytes", async () => {
    const u1 = await request(app).post("/api/v1/auth/register").send({
      name: "Alice",
      email: "alice@studyforge.dev",
      password: "Password1234!",
    });
    const u2 = await request(app).post("/api/v1/auth/register").send({
      name: "Bob",
      email: "bob@studyforge.dev",
      password: "Password1234!",
    });

    const note = await Note.create({
      userId: u1.body.user.id,
      documentIds: [],
      title: "Fourier Transform",
      noteType: "formula_sheet",
      depth: "standard",
      sections: [
        {
          id: "s1",
          heading: "Definition",
          contentMarkdown: "F(w) = integral f(t) exp(-iwt) dt",
          sourcePages: [1],
        },
      ],
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/internal/export/render")) {
        return new Response(Buffer.from("%PDF-1.4\n%MockExport\n%%EOF\n"), {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": 'attachment; filename="studyforge-note.pdf"',
          },
        });
      }
      if (url.endsWith("/ml/qa/predict")) {
        return new Response(
          JSON.stringify({
            answer: "integral f(t) exp(-iwt) dt",
            score: 0.87,
            start: 7,
            end: 34,
            page_number: 1,
            document_title: "Signals PDF",
            model_type: "distilbert_extractive_qa",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    });

    // User 2 cannot export User 1's note
    const forbiddenExport = await request(app)
      .post("/api/v1/exports")
      .set("Authorization", `Bearer ${u2.body.token}`)
      .send({ targetType: "note", targetId: note._id.toString(), format: "pdf" });
    expect(forbiddenExport.status).toBe(404);

    // User 1 exports note as PDF
    const okExport = await request(app)
      .post("/api/v1/exports")
      .set("Authorization", `Bearer ${u1.body.token}`)
      .send({ targetType: "note", targetId: note._id.toString(), format: "pdf" });
    expect(okExport.status).toBe(200);
    expect(okExport.headers["content-type"]).toContain("application/pdf");

    // Extractive QA verifies document ownership
    const doc = await StudyDocument.create({
      userId: u1.body.user.id,
      title: "Signals PDF",
      originalFilename: "sig.pdf",
      storageKey: "fake/sig.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 1000,
      status: "ready",
    });

    const qaForbidden = await request(app)
      .post("/api/v1/ml/extractive-qa")
      .set("Authorization", `Bearer ${u2.body.token}`)
      .send({ question: "What is F(w)?", documentIds: [doc._id.toString()] });
    expect(qaForbidden.status).toBe(404);

    const qaOk = await request(app)
      .post("/api/v1/ml/extractive-qa")
      .set("Authorization", `Bearer ${u1.body.token}`)
      .send({ question: "What is F(w)?", documentIds: [doc._id.toString()] });
    expect(qaOk.status).toBe(200);
    expect(qaOk.body.answer).toContain("integral");

    fetchSpy.mockRestore();
  });
});
