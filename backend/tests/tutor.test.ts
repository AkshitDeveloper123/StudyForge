import fs from "node:fs";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { Conversation } from "../src/models/Conversation.js";
import { StudyDocument } from "../src/models/Document.js";
import { Message } from "../src/models/Message.js";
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
    Conversation.deleteMany({}),
    Message.deleteMany({}),
  ]);
});

afterAll(async () => {
  await disconnectDatabase();
  if (mongoServer) {
    await mongoServer.stop();
  }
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

describe("Phase 3 AI Tutor Conversations & Explain Selection", () => {
  it("persists conversations, switches Direct/Socratic modes, returns citations, and isolates users", async () => {
    const userA = await registerUser("tutor_a@studyforge.dev", "Student A");
    const userB = await registerUser("tutor_b@studyforge.dev", "Student B");

    const doc = await StudyDocument.create({
      userId: userA.user.id,
      title: "Calculus Notes",
      originalFilename: "calc.pdf",
      storageKey: "fake/calc.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 1024,
      pageCount: 5,
      status: "ready",
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const body = init?.body ? JSON.parse(String(init.body)) : {};

      if (url.endsWith("/internal/tutor/chat")) {
        return new Response(
          JSON.stringify({
            answer_markdown:
              body.teaching_mode === "socratic"
                ? "Let's check [S1]: what happens to the derivative at a local extremum?"
                : "By [S1], the derivative f'(x) = 0 at critical points.",
            grounding: {
              in_document: "Supported by Calculus Notes page 3.",
              general_background: "None",
              limitations: "None",
            },
            citations: [
              {
                source_tag: "S1",
                document_id: doc._id.toString(),
                document_title: "Calculus Notes",
                page_number: 3,
                chunk_index: 2,
                score: 0.89,
                snippet: "Critical points occur where f'(x) = 0 or is undefined.",
              },
            ],
            provider_used: "gemini",
            model_used: "gemini-2.0-flash",
            is_local: false,
            retrieved_count: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.endsWith("/internal/tutor/explain-selection")) {
        return new Response(
          JSON.stringify({
            answer_markdown: "This rule states the derivative of a sum equals the sum of derivatives.",
            grounding: {
              in_document: "Directly explains page 2 selection.",
              general_background: "None",
              limitations: "None",
            },
            citations: [
              {
                source_tag: "SEL",
                document_id: doc._id.toString(),
                document_title: "Calculus Notes",
                page_number: 2,
                chunk_index: 0,
                score: 1.0,
                snippet: body.selected_text,
              },
            ],
            provider_used: "gemini",
            model_used: "gemini-2.0-flash",
            is_local: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response("{}", { status: 404 });
    });

    const createRes = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${userA.token}`)
      .send({
        documentIds: [doc._id.toString()],
        teachingMode: "direct",
        explanationStyle: "step_by_step_derivation",
      });
    expect(createRes.status).toBe(201);
    const convId = createRes.body.conversation._id as string;

    const msg1 = await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set("Authorization", `Bearer ${userA.token}`)
      .send({ content: "What are critical points?" });
    expect(msg1.status).toBe(201);
    expect(msg1.body.assistantMessage.citations[0].pageNumber).toBe(3);
    expect(msg1.body.conversation.title).toContain("What are critical points?");

    const msg2 = await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set("Authorization", `Bearer ${userA.token}`)
      .send({
        content: "Is the slope always zero?",
        teachingMode: "socratic",
      });
    expect(msg2.status).toBe(201);
    expect(msg2.body.assistantMessage.teachingMode).toBe("socratic");
    expect(msg2.body.assistantMessage.content).toContain("?");

    const explainRes = await request(app)
      .post(`/api/v1/documents/${doc._id.toString()}/explain-selection`)
      .set("Authorization", `Bearer ${userA.token}`)
      .send({
        selectedText: "(f + g)' = f' + g'",
        pageNumber: 2,
        actionType: "explain",
      });
    expect(explainRes.status).toBe(200);
    expect(explainRes.body.citations[0].pageNumber).toBe(2);

    // User B cannot read or message User A's conversation
    const bRead = await request(app)
      .get(`/api/v1/conversations/${convId}/messages`)
      .set("Authorization", `Bearer ${userB.token}`);
    expect(bRead.status).toBe(404);

    // Rename & delete conversation
    const rename = await request(app)
      .patch(`/api/v1/conversations/${convId}`)
      .set("Authorization", `Bearer ${userA.token}`)
      .send({ title: "Critical Points Review" });
    expect(rename.status).toBe(200);
    expect(rename.body.conversation.title).toBe("Critical Points Review");

    const del = await request(app)
      .delete(`/api/v1/conversations/${convId}`)
      .set("Authorization", `Bearer ${userA.token}`);
    expect(del.status).toBe(200);
    expect(await Message.countDocuments({ conversationId: convId })).toBe(0);

    fetchSpy.mockRestore();
  });

  it("propagates 503 LLM_NOT_CONFIGURED cleanly with setupHint", async () => {
    const user = await registerUser("nokey@studyforge.dev", "No Key User");
    const convRes = await request(app)
      .post("/api/v1/conversations")
      .set("Authorization", `Bearer ${user.token}`)
      .send({ documentIds: [] });
    const convId = convRes.body.conversation._id as string;

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          detail: {
            code: "LLM_NOT_CONFIGURED",
            message: "Gemini API key is not configured.",
            setup_hint: "Set GEMINI_API_KEY in .env",
            provider: "gemini",
          },
        }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      )
    );

    const msgRes = await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set("Authorization", `Bearer ${user.token}`)
      .send({ content: "Explain Bayes theorem" });

    expect(msgRes.status).toBe(503);
    expect(msgRes.body.error.code).toBe("LLM_NOT_CONFIGURED");
    expect(msgRes.body.error.details.setupHint).toContain("GEMINI_API_KEY");
    fetchSpy.mockRestore();
  });
});
