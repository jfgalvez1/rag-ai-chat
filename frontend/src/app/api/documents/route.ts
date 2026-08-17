import { jsonError, jsonOk } from "@/lib/http";
import { clearIndex, listDocuments } from "@/lib/rag";

export const runtime = "nodejs";

export async function GET() {
  try {
    const documents = await listDocuments();
    return jsonOk({ documents });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to list documents";
    return jsonError(detail, 500);
  }
}

export async function DELETE() {
  try {
    return jsonOk(await clearIndex());
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to clear index";
    return jsonError(detail, 500);
  }
}
