import { requireAdmin } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";
import { DuplicateDocumentError, ingestPdf } from "@/lib/rag";
import { INGEST_ADMIN, enforceRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  const limited = await enforceRateLimit(
    [
      {
        key: `ingest:user:${auth.user.id}`,
        windowSec: INGEST_ADMIN.windowSec,
        max: INGEST_ADMIN.max,
      },
    ],
    "uploads",
  );
  if (limited) return limited;

  try {
    const form = await request.formData();
    const file = form.get("file");

    if (!(file instanceof File)) {
      return jsonError("Missing PDF file.", 400);
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      return jsonError("Only PDF files are supported.", 400);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!buffer.length) {
      return jsonError("Empty file.", 400);
    }

    const result = await ingestPdf(file.name, buffer);
    return jsonOk(result);
  } catch (err) {
    if (err instanceof DuplicateDocumentError) {
      return jsonError(err.message, 409);
    }
    const detail = err instanceof Error ? err.message : "Ingest failed";
    const status = /no extractable text/i.test(detail) ? 400 : 500;
    return jsonError(
      status === 500 ? `Ingest failed: ${detail}` : detail,
      status,
    );
  }
}
