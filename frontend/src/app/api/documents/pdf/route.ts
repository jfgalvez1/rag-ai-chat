import { NextResponse } from "next/server";
import { jsonError, jsonOk } from "@/lib/http";
import { attachManualFile, getManualPdf } from "@/lib/rag";

export const runtime = "nodejs";
export const maxDuration = 60;

function asciiFilename(name: string) {
  return name.replace(/[^\w.\-]+/g, "_") || "manual.pdf";
}

export async function GET(request: Request) {
  try {
    const source = new URL(request.url).searchParams.get("source")?.trim();
    if (!source) return jsonError("source is required.", 400);

    const file = await getManualPdf(source);
    if (!file) {
      return jsonError(
        "Original PDF is not available. Choose the file in the viewer.",
        404,
      );
    }

    const payload = Buffer.from(file.bytes);
    return new NextResponse(payload, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${asciiFilename(file.filename)}"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to load PDF";
    return jsonError(detail, 500);
  }
}

export async function POST(request: Request) {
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

