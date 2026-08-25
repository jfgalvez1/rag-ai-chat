import { NextResponse } from "next/server";
import { requireAdmin, requireUser } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";
import { attachManualFile, getManualPdf } from "@/lib/rag";

export const runtime = "nodejs";
export const maxDuration = 60;

function asciiFilename(name: string) {
  return name.replace(/[^\w.\-]+/g, "_") || "manual.pdf";
}

export async function GET(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  try {
    const url = new URL(request.url);
    const source = url.searchParams.get("source")?.trim();
    if (!source) return jsonError("source is required.", 400);

    const file = await getManualPdf(source);
    if (!file) {
      return jsonError(
        "Original PDF is not available. Choose the file in the viewer.",
        404,
      );
    }

    const download = url.searchParams.get("download") === "1";
    const payload = Buffer.from(file.bytes);
    const filename = asciiFilename(file.filename);
    return new NextResponse(payload, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to load PDF";
    return jsonError(detail, 500);
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  try {
    const form = await request.formData();
    const source = String(form.get("source") ?? "").trim();
    const file = form.get("file");
    if (!source) return jsonError("source is required.", 400);
    if (!(file instanceof File)) return jsonError("Missing PDF file.", 400);

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!buffer.length) return jsonError("Empty file.", 400);

    const result = await attachManualFile(source, buffer);
    return jsonOk(result);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to save PDF";
    const status = /does not match|not in the index/i.test(detail) ? 400 : 500;
    return jsonError(detail, status);
  }
}

