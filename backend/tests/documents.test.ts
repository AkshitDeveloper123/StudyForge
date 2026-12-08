import fs from "node:fs";
import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { StudyDocument } from "../src/models/Document.js";
import { DocumentChunk } from "../src/models/DocumentChunk.js";
import { ProcessingJob } from "../src/models/ProcessingJob.js";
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
    DocumentChunk.deleteMany({}),
    ProcessingJob.deleteMany({}),
  ]);
});

afterAll(async () => {
  await disconnectDatabase();
  if (mongoServer) {
    await mongoServer.stop();
  }
  // Clean up test uploads directory
  if (fs.existsSync(env.UPLOAD_ROOT)) {
    fs.rmSync(env.UPLOAD_ROOT, { recursive: true, force: true });
  }
});

async function registerUser(email: string, name: string) {
  const res = await request(app).post("/api/v1/auth/register").send({
    name,
    email,
    password: "Password1234!",
  });
  return res.body as { token: string; user: { id: string } };
}

describe("Phase 2 Documents, Upload Validation & Isolation", () => {
  it("rejects non-PDF extensions and fake PDF files lacking %PDF- magic header", async () => {
    const user = await registerUser("sec@studyforge.dev", "Security Tester");

    const txtRes = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${user.token}`)
      .attach("file", Buffer.from("plain text"), "notes.txt");
    expect(txtRes.status).toBe(400);
    expect(txtRes.body.error.code).toBe("INVALID_FILE_TYPE");

    const fakePdfRes = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${user.token}`)
      .attach("file", Buffer.from("NOT A REAL PDF FILE"), "spoof.pdf");
    expect(fakePdfRes.status).toBe(400);
    expect(fakePdfRes.body.error.code).toBe("INVALID_PDF_CONTENT");
  });

  it("uploads a valid PDF, processes chunks, isolates across users, streams PDF, and deletes cleanly", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith("/internal/documents/ingest")) {
          return new Response(
            JSON.stringify({
              document_id: "ignored",
              title: "Linear Algebra Notes",
              author: "Prof. Strang",
              page_count: 2,
              ocr_pages_count: 0,
              chunk_count: 2,
              embedding_backend: "sentence_transformers",
              chunks: [
                {
                  chroma_id: "c1",
                  page_number: 1,
                  chunk_index: 0,
                  char_start: 0,
                  char_end: 80,
                  token_estimate: 20,
                  extraction_method: "pymupdf",
                  preview_text: "Eigenvalues satisfy det(A - lambda I) = 0.",
                  full_text: "Eigenvalues satisfy det(A - lambda I) = 0.",
                },
                {
                  chroma_id: "c2",
                  page_number: 2,
                  chunk_index: 1,
                  char_start: 0,
                  char_end: 70,
                  token_estimate: 18,
                  extraction_method: "pymupdf",
                  preview_text: "Symmetric matrices have real eigenvalues.",
                  full_text: "Symmetric matrices have real eigenvalues.",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.endsWith("/internal/rag/retrieve")) {
          return new Response(
            JSON.stringify({
              query: "eigenvalues",
              results: [
                {
                  chroma_id: "c1",
                  document_id: "doc1",
                  document_title: "Linear Algebra Notes",
                  page_number: 1,
                  chunk_index: 0,
                  extraction_method: "pymupdf",
                  text: "Eigenvalues satisfy det(A - lambda I) = 0.",
                  score: 0.91,
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({ deleted: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      });

    const userA = await registerUser("owner@studyforge.dev", "Owner");
    const userB = await registerUser("intruder@studyforge.dev", "Other Student");

    const samplePdfBytes = Buffer.from("%PDF-1.4\n%StudyForge mock PDF\n%%EOF\n");
    const uploadRes = await request(app)
      .post("/api/v1/documents/upload")
      .set("Authorization", `Bearer ${userA.token}`)
      .field("title", "Linear Algebra Notes")
      .attach("file", samplePdfBytes, "linalg.pdf");

    expect(uploadRes.status).toBe(201);
    const docId = uploadRes.body.document._id as string;
    const storageKey = uploadRes.body.document.storageKey as string;
    const savedFilePath = path.resolve(env.UPLOAD_ROOT, storageKey);
    expect(fs.existsSync(savedFilePath)).toBe(true);

    // Wait briefly for async ingestion pipeline to finish updating MongoDB
    let statusBody: { status: string; document: { chunkCount: number } } | null = null;
    for (let i = 0; i < 20; i++) {
      const sRes = await request(app)
        .get(`/api/v1/documents/${docId}/status`)
        .set("Authorization", `Bearer ${userA.token}`);
      if (sRes.body.status === "ready") {
        statusBody = sRes.body;
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }

    expect(statusBody?.status).toBe("ready");
    expect(statusBody?.document.chunkCount).toBe(2);

    // User A can stream PDF file and search chunks
    const fileRes = await request(app)
      .get(`/api/v1/documents/${docId}/file`)
      .set("Authorization", `Bearer ${userA.token}`);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers["content-type"]).toContain("application/pdf");

    const chunksRes = await request(app)
      .get(`/api/v1/documents/${docId}/chunks?q=Symmetric`)
      .set("Authorization", `Bearer ${userA.token}`);
    expect(chunksRes.status).toBe(200);
    expect(chunksRes.body.chunks).toHaveLength(1);
    expect(chunksRes.body.chunks[0].pageNumber).toBe(2);

    const searchRes = await request(app)
      .post("/api/v1/documents/search")
      .set("Authorization", `Bearer ${userA.token}`)
      .send({ query: "eigenvalues", documentIds: [docId] });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.results).toHaveLength(1);

    // User B cannot access, stream, or delete User A's document
    const bGet = await request(app)
      .get(`/api/v1/documents/${docId}`)
      .set("Authorization", `Bearer ${userB.token}`);
    expect(bGet.status).toBe(404);

    const bFile = await request(app)
      .get(`/api/v1/documents/${docId}/file`)
      .set("Authorization", `Bearer ${userB.token}`);
    expect(bFile.status).toBe(404);

    const bDel = await request(app)
      .delete(`/api/v1/documents/${docId}`)
      .set("Authorization", `Bearer ${userB.token}`);
    expect(bDel.status).toBe(404);

    // Owner deletes document -> file and MongoDB chunks are removed
    const delRes = await request(app)
      .delete(`/api/v1/documents/${docId}?cascade=true`)
      .set("Authorization", `Bearer ${userA.token}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);
    expect(fs.existsSync(savedFilePath)).toBe(false);
    expect(await DocumentChunk.countDocuments({ documentId: docId })).toBe(0);

    fetchSpy.mockRestore();
  });
});
