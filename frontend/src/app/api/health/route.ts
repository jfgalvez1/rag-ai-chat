import { CHAT_MODEL, EMBED_MODEL, missingServerEnv } from "@/lib/env";
import { jsonError, jsonOk } from "@/lib/http";
import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET() {
  const missing = missingServerEnv();
  if (missing.length) {
    return jsonError(
      `Missing environment variables: ${missing.join(", ")}`,
      503,
    );
  }

  const supabase = getSupabase();
  const { error } = await supabase.from("documents").select("id").limit(1);

  if (error) {
    return jsonError(
      `Supabase is not ready (${error.message}). Run supabase/schema.sql in the SQL Editor.`,
      503,
    );
  }

  const users = await supabase.from("app_users").select("id").limit(1);
  if (users.error) {
    return jsonError(
      `Auth tables are missing (${users.error.message}). Re-run supabase/schema.sql in the SQL Editor.`,
      503,
    );
  }

  return jsonOk({
    status: "ok",
    chat_model: CHAT_MODEL,
    embed_model: EMBED_MODEL,
  });
}
