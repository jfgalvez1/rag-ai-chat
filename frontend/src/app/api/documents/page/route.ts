import { requireUser } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";
import { getDocumentPage } from "@/lib/rag";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  try {
    const url = new URL(request.url);
    const source = url.searchParams.get("source")?.trim();
    const page = Number(url.searchParams.get("page") ?? "1");
    if (!source) return jsonError("source is required.", 400);
    if (!Number.isInteger(page) || page < 1) {
      return jsonError("page must be a positive integer.", 400);
    }

    const view = await getDocumentPage(source, page);
    if (!view) return jsonError("Document not found.", 404);
    return jsonOk(view);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to load page";
    return jsonError(detail, 500);
  }
}
