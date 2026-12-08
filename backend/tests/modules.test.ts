import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { StudyDocument } from "../src/models/Document.js";
import { Flashcard } from "../src/models/Flashcard.js";
import { FlashcardCollection } from "../src/models/FlashcardCollection.js";
import { Note } from "../src/models/Note.js";
import { Question } from "../src/models/Question.js";
import { Quiz } from "../src/models/Quiz.js";
import { QuizAttempt } from "../src/models/QuizAttempt.js";
import { Summary } from "../src/models/Summary.js";
import { Topic } from "../src/models/Topic.js";
import { TopicMastery } from "../src/models/TopicMastery.js";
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
    Summary.deleteMany({}),
    Quiz.deleteMany({}),
    Question.deleteMany({}),
    QuizAttempt.deleteMany({}),
    FlashcardCollection.deleteMany({}),
    Flashcard.deleteMany({}),
    Topic.deleteMany({}),
    TopicMastery.deleteMany({}),
  ]);
});

afterAll(async () => {
  await disconnectDatabase();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe("Phase 4 Learning Modules & Explainable Adaptive Engine", () => {
  it("runs notes, summaries, quizzes (with hidden answers pre-submit), SM-2 flashcards, topic map, and progress recommendations", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      name: "Learner",
      email: "phase4@studyforge.dev",
      password: "Password1234!",
    });
    const token = reg.body.token as string;
    const userId = reg.body.user.id as string;

    const doc = await StudyDocument.create({
      userId,
      title: "Neural Networks 101",
      originalFilename: "nn.pdf",
      storageKey: "fake/nn.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 2048,
      pageCount: 6,
      status: "ready",
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/internal/modules/notes")) {
        return new Response(
          JSON.stringify({
            note: {
              title: "Backpropagation Notes",
              tags: ["backprop"],
              sections: [
                {
                  heading: "Chain Rule",
                  content_markdown: "dL/dW = dL/dy * dy/dW",
                  source_pages: [2],
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/internal/modules/notes/regenerate-section")) {
        return new Response(
          JSON.stringify({
            section: {
              heading: "Chain Rule",
              content_markdown: "Updated derivation: dL/dW = delta * x^T",
              source_pages: [2, 3],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/internal/modules/summarize")) {
        return new Response(
          JSON.stringify({
            summary: {
              content_markdown: "Backpropagation computes layer gradients via chain rule.",
              source_pages: [1, 2],
              coverage_notice: "Covered pages [1, 2].",
              section_summaries: [],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/internal/modules/quiz")) {
        return new Response(
          JSON.stringify({
            quiz: {
              title: "Backprop Check",
              questions: [
                {
                  topic_name: "Backpropagation",
                  question_type: "mcq_single",
                  difficulty: "medium",
                  prompt: "Which calculus rule powers backpropagation?",
                  options: ["Chain rule", "Simpson rule", "Cramer rule", "L'Hopital"],
                  correct_answer: "Chain rule",
                  explanation: "Gradients multiply backward using the chain rule.",
                  source_pages: [2],
                },
                {
                  topic_name: "Backpropagation",
                  question_type: "true_false",
                  difficulty: "easy",
                  prompt: "Vanishing gradients happen when sigmoid derivatives are small.",
                  options: ["True", "False"],
                  correct_answer: "True",
                  explanation: "Sigmoid max derivative is 0.25.",
                  source_pages: [4],
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/internal/modules/flashcards")) {
        return new Response(
          JSON.stringify({
            deck: {
              collection_name: "NN Core Deck",
              cards: [
                {
                  topic_name: "Backpropagation",
                  front: "What is the max derivative of sigmoid?",
                  back: "0.25 at x = 0",
                  source_pages: [4],
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/internal/modules/topics")) {
        return new Response(
          JSON.stringify({
            graph: {
              topics: [
                {
                  name: "Backpropagation",
                  slug: "backpropagation",
                  parent_slug: null,
                  description: "Gradient computation algorithm",
                  source_pages: [2],
                  is_inferred: false,
                },
                {
                  name: "Chain Rule",
                  slug: "chain-rule",
                  parent_slug: "backpropagation",
                  description: "Calculus prerequisite",
                  source_pages: [2],
                  is_inferred: true,
                },
              ],
              relationships: [
                {
                  source_slug: "chain-rule",
                  target_slug: "backpropagation",
                  relation_type: "prerequisite",
                  is_inferred: true,
                  evidence_snippet: "Requires multivariate chain rule.",
                  source_pages: [2],
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    });

    // 1. Notes + Section regeneration + Summary
    const noteRes = await request(app)
      .post("/api/v1/notes/generate")
      .set("Authorization", `Bearer ${token}`)
      .send({ documentIds: [doc._id.toString()], noteType: "formula_sheet" });
    expect(noteRes.status).toBe(201);
    const noteId = noteRes.body.note._id as string;
    const secId = noteRes.body.note.sections[0].id as string;

    const regenRes = await request(app)
      .post(`/api/v1/notes/${noteId}/sections/${secId}/regenerate`)
      .set("Authorization", `Bearer ${token}`)
      .send({ instruction: "Use matrix notation" });
    expect(regenRes.status).toBe(200);
    expect(regenRes.body.note.sections[0].contentMarkdown).toContain("delta * x^T");

    const sumRes = await request(app)
      .post("/api/v1/summaries/generate")
      .set("Authorization", `Bearer ${token}`)
      .send({ documentId: doc._id.toString(), summaryType: "quick" });
    expect(sumRes.status).toBe(201);

    // 2. Quiz generation & hidden answers before submit
    const quizGen = await request(app)
      .post("/api/v1/quizzes/generate")
      .set("Authorization", `Bearer ${token}`)
      .send({ documentIds: [doc._id.toString()], practiceRevealAllowed: false });
    expect(quizGen.status).toBe(201);
    const quizId = quizGen.body.quiz._id as string;

    const quizFetch = await request(app)
      .get(`/api/v1/quizzes/${quizId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(quizFetch.status).toBe(200);
    expect(quizFetch.body.questions[0].correctAnswer).toBeUndefined();

    // Submit 1 wrong + 1 right answer (50% accuracy -> triggers weak topic recommendation!)
    const qs = quizFetch.body.questions as Array<{ _id: string }>;
    const attemptRes = await request(app)
      .post(`/api/v1/quizzes/${quizId}/attempts`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        answers: [
          { questionId: qs[0]._id, userResponse: "Simpson rule" },
          { questionId: qs[1]._id, userResponse: "True" },
        ],
        durationSeconds: 90,
      });
    expect(attemptRes.status).toBe(201);
    expect(attemptRes.body.attempt.accuracyPercent).toBe(50);
    expect(attemptRes.body.review[0].explanation).toContain("chain rule");

    // 3. Flashcards + SM-2 review
    const fcGen = await request(app)
      .post("/api/v1/flashcards/generate")
      .set("Authorization", `Bearer ${token}`)
      .send({ documentIds: [doc._id.toString()], numCards: 1 });
    expect(fcGen.status).toBe(201);
    const cardId = fcGen.body.cards[0]._id as string;

    const dueBefore = await request(app)
      .get("/api/v1/flashcards/due")
      .set("Authorization", `Bearer ${token}`);
    expect(dueBefore.body.totalDue).toBe(1);

    const revRes = await request(app)
      .post(`/api/v1/flashcards/${cardId}/review`)
      .set("Authorization", `Bearer ${token}`)
      .send({ rating: 2 });
    expect(revRes.status).toBe(200);
    expect(revRes.body.card.intervalDays).toBe(1);
    expect(revRes.body.card.status).toBe("needs_revision");

    // 4. Topics & Knowledge Map
    const topicRes = await request(app)
      .post("/api/v1/topics/extract")
      .set("Authorization", `Bearer ${token}`)
      .send({ documentId: doc._id.toString() });
    expect(topicRes.status).toBe(201);
    const topicId = topicRes.body.topics[0]._id as string;

    const topicDetails = await request(app)
      .get(`/api/v1/topics/${topicId}/details`)
      .set("Authorization", `Bearer ${token}`);
    expect(topicDetails.status).toBe(200);
    expect(topicDetails.body.linkedNotes.length).toBeGreaterThanOrEqual(1);
    expect(topicDetails.body.linkedQuizzes.length).toBeGreaterThanOrEqual(1);
    expect(topicDetails.body.linkedFlashcards.length).toBeGreaterThanOrEqual(1);

    // 5. Progress & Explainable Recommendations
    const overview = await request(app)
      .get("/api/v1/progress/overview")
      .set("Authorization", `Bearer ${token}`);
    expect(overview.status).toBe(200);
    expect(overview.body.stats.quizAttemptsCount).toBe(1);
    expect(overview.body.stats.avgQuizAccuracy).toBe(50);

    const recs = await request(app)
      .get("/api/v1/progress/recommendations")
      .set("Authorization", `Bearer ${token}`);
    expect(recs.status).toBe(200);
    expect(recs.body.recommendations[0].topicName).toBe("Backpropagation");
    expect(recs.body.recommendations[0].reasons.length).toBeGreaterThanOrEqual(1);

    fetchSpy.mockRestore();
  });
});
