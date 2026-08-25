import { jsonOk } from "@/lib/http";
import { clearSession } from "@/lib/auth/session";

export const runtime = "nodejs";

export async function POST() {
  await clearSession();
  return jsonOk({ ok: true });
}
