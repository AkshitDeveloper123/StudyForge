import { describe, expect, it, vi } from "vitest";
import { getAiServiceHealth } from "../src/services/aiClient.js";
import { logger } from "../src/utils/logger.js";

describe("Phase 1 Security & AI Client Resilience", () => {
  it("redacts sensitive keys in structured logger output", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    logger.info("Auth debug", {
      password: "super-secret-password",
      gemini_api_key: "AIzaFakeSecret123",
      userId: "u123",
    });

    expect(spy).toHaveBeenCalledTimes(1);
    const logged = String(spy.mock.calls[0][0]);
    expect(logged).not.toContain("super-secret-password");
    expect(logged).not.toContain("AIzaFakeSecret123");
    expect(logged).toContain("[REDACTED]");
    expect(logged).toContain("u123");
    spy.mockRestore();
  });

  it("handles unreachable AI service gracefully without throwing", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED 127.0.0.1:8000"));

    const health = await getAiServiceHealth();
    expect(health.reachable).toBe(false);
    expect(health.status).toBe("unreachable");
    expect(health.error).toContain("ECONNREFUSED");
    fetchSpy.mockRestore();
  });
});
