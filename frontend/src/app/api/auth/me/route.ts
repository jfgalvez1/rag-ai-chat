import { jsonOk } from "@/lib/http";
import { requireUser } from "@/lib/auth/guard";

export const runtime = "nodejs";

export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  return jsonOk({ user: auth.user });
}
