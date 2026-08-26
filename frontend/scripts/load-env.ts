import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function loadEnvFile(file: string) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export function loadEvalEnv() {
  loadEnvFile(resolve(frontendRoot, ".env.local"));
  loadEnvFile(resolve(frontendRoot, ".env"));
  // Eval scripts call requireServerEnv() via rag/gemini; JWT is unused here.
  if (!process.env.AUTH_JWT_SECRET) {
    process.env.AUTH_JWT_SECRET = "eval-only-not-for-production";
  }
  return frontendRoot;
}

export function requireEvalEnv(keys: string[]) {
  const missing = keys.filter((key) => !process.env[key]);
  if (missing.length) {
    console.error(`Missing environment variables: ${missing.join(", ")}`);
    console.error("Copy frontend/.env.example to .env.local and fill values.");
    process.exit(1);
  }
}
