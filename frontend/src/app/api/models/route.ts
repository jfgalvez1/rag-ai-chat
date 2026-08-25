import { requireUser } from "@/lib/auth/guard";
import { CHAT_MODEL, EMBED_MODEL } from "@/lib/env";
import { jsonOk } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  return jsonOk({
    models: [CHAT_MODEL, EMBED_MODEL],
    default_chat: CHAT_MODEL,
    default_embed: EMBED_MODEL,
  });
}
