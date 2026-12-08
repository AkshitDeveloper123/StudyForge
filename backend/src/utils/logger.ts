const REDACTED_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "authorization",
  "jwt_secret",
  "gemini_api_key",
  "openai_api_key",
  "internal_service_token",
]);

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      clean[key] = "[REDACTED]";
    } else if (typeof value === "string" && value.length > 500) {
      clean[key] = `${value.slice(0, 120)}...[truncated]`;
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    const clean = sanitizeMeta(meta);
    console.log(JSON.stringify({ level: "info", time: new Date().toISOString(), message, ...(clean ? { meta: clean } : {}) }));
  },
  warn(message: string, meta?: Record<string, unknown>) {
    const clean = sanitizeMeta(meta);
    console.warn(JSON.stringify({ level: "warn", time: new Date().toISOString(), message, ...(clean ? { meta: clean } : {}) }));
  },
  error(message: string, meta?: Record<string, unknown>) {
    const clean = sanitizeMeta(meta);
    console.error(JSON.stringify({ level: "error", time: new Date().toISOString(), message, ...(clean ? { meta: clean } : {}) }));
  },
};
