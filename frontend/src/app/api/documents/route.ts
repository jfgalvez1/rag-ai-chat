import { requireAdmin, requireUser } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";
import { clearIndex, listDocuments } from "@/lib/rag";

export const runtime = "nodejs";

export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  try {
    const documents = await listDocuments();
    return jsonOk({ documents });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to list documents";
    return jsonError(detail, 500);
  }
}

export async function DELETE() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  try {
    return jsonOk(await clearIndex());
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to clear index";
    return jsonError(detail, 500);
  }
}
