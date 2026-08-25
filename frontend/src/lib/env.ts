export const CHAT_MODEL =
  process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite";
export const EMBED_MODEL =
  process.env.GEMINI_EMBED_MODEL || "gemini-embedding-001";
export const EMBED_DIMENSIONS = 768;

export function missingServerEnv(): string[] {
  const missing: string[] = [];
  if (!process.env.GEMINI_API_KEY) missing.push("GEMINI_API_KEY");
  if (!process.env.SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    missing.push("SUPABASE_SERVICE_ROLE_KEY");
  }
  if (!process.env.AUTH_JWT_SECRET) missing.push("AUTH_JWT_SECRET");
  return missing;
}

export function requireServerEnv(): void {
  const missing = missingServerEnv();
  if (missing.length) {
    throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  }
}
