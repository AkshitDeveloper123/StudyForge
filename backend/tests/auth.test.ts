import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { User } from "../src/models/User.js";
import { UserLearningPreferences } from "../src/models/UserLearningPreferences.js";

let mongoServer: MongoMemoryServer;
const app = createApp();

beforeAll(async () => {
  const binaryOpts =
    process.platform === "win32" && process.arch === "arm64" ? { arch: "x64" } : undefined;
  mongoServer = await MongoMemoryServer.create({ binary: binaryOpts });
  await connectDatabase(mongoServer.getUri());
});

beforeEach(async () => {
  await User.deleteMany({});
  await UserLearningPreferences.deleteMany({});
});

afterAll(async () => {
  await disconnectDatabase();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe("Phase 1 Auth, Settings & Health API", () => {
  it("reports backend health with database connected", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.database.connected).toBe(true);
  });

  it("registers a new user, hashes password, creates preferences, and fetches /me", async () => {
    const registerRes = await request(app).post("/api/v1/auth/register").send({
      name: "Ada Lovelace",
      email: "ada@studyforge.dev",
      password: "StrongPassword123!",
    });

    expect(registerRes.status).toBe(201);
    expect(registerRes.body.token).toBeTypeOf("string");
    expect(registerRes.body.user.email).toBe("ada@studyforge.dev");
    expect(registerRes.body.user.passwordHash).toBeUndefined();
    expect(registerRes.body.preferences.defaultTeachingMode).toBe("direct");

    const meRes = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${registerRes.body.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.name).toBe("Ada Lovelace");
  });

  it("rejects duplicate email registration and invalid passwords", async () => {
    await request(app).post("/api/v1/auth/register").send({
      name: "Ada",
      email: "dup@studyforge.dev",
      password: "Password1234",
    });

    const dupRes = await request(app).post("/api/v1/auth/register").send({
      name: "Ada Two",
      email: "dup@studyforge.dev",
      password: "Password1234",
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe("EMAIL_IN_USE");

    const shortPwRes = await request(app).post("/api/v1/auth/register").send({
      name: "Bob",
      email: "bob@studyforge.dev",
      password: "123",
    });
    expect(shortPwRes.status).toBe(400);
    expect(shortPwRes.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("enforces authentication and isolates user settings", async () => {
    const unauth = await request(app).get("/api/v1/settings");
    expect(unauth.status).toBe(401);

    const user1 = await request(app).post("/api/v1/auth/register").send({
      name: "User One",
      email: "u1@studyforge.dev",
      password: "Password1234",
    });
    const user2 = await request(app).post("/api/v1/auth/register").send({
      name: "User Two",
      email: "u2@studyforge.dev",
      password: "Password1234",
    });

    const update1 = await request(app)
      .put("/api/v1/settings")
      .set("Authorization", `Bearer ${user1.body.token}`)
      .send({
        defaultTeachingMode: "socratic",
        allowHostedAiProcessing: false,
        preferredLlmProvider: "ollama",
      });

    expect(update1.status).toBe(200);
    expect(update1.body.preferences.defaultTeachingMode).toBe("socratic");
    expect(update1.body.preferences.allowHostedAiProcessing).toBe(false);

    const read2 = await request(app)
      .get("/api/v1/settings")
      .set("Authorization", `Bearer ${user2.body.token}`);
    expect(read2.status).toBe(200);
    expect(read2.body.preferences.defaultTeachingMode).toBe("direct");
    expect(read2.body.preferences.allowHostedAiProcessing).toBe(true);
  });

  it("logs in existing user and rejects wrong password", async () => {
    await request(app).post("/api/v1/auth/register").send({
      name: "Grace Hopper",
      email: "grace@studyforge.dev",
      password: "CompilerPassword9!",
    });

    const badLogin = await request(app).post("/api/v1/auth/login").send({
      email: "grace@studyforge.dev",
      password: "WrongPassword",
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(app).post("/api/v1/auth/login").send({
      email: "grace@studyforge.dev",
      password: "CompilerPassword9!",
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.body.token).toBeTypeOf("string");
  });
});
