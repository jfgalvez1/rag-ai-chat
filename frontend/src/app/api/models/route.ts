import { CHAT_MODEL, EMBED_MODEL } from "@/lib/env";
import { jsonOk } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  return jsonOk({
    models: [CHAT_MODEL, EMBED_MODEL],
    default_chat: CHAT_MODEL,
    default_embed: EMBED_MODEL,
  });
}
