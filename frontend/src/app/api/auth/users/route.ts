import { jsonError, jsonOk } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/guard";
import { listUsers } from "@/lib/auth/users";

export const runtime = "nodejs";

export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  try {
    return jsonOk({ users: await listUsers() });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to list users";
    return jsonError(detail, 500);
  }
}
