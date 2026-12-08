import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";

/**
 * Verifies the uploaded file begins with the PDF magic header (%PDF-).
 */
export function hasPdfMagicHeader(filePath: string): boolean {
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(8);
    const bytesRead = fs.readSync(fd, buf, 0, 8, 0);
    if (bytesRead < 5) {
      return false;
    }
    return buf.subarray(0, 5).toString("ascii") === "%PDF-";
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Resolves a stored upload key safely inside UPLOAD_ROOT to block path traversal.
 */
export function resolveStoredUploadPath(storageKey: string): string {
  const root = path.resolve(env.UPLOAD_ROOT);
  const resolved = path.resolve(root, storageKey);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error("Unsafe storage path detected.");
  }
  return resolved;
}
