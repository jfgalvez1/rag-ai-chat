import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";
import {
  GEMINI_LIMIT_BOUNDS,
  getGeminiRateLimits,
  parseGeminiRateLimits,
  saveGeminiRateLimits,
} from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  try {
    return jsonOk({
      settings: await getGeminiRateLimits(),
      bounds: GEMINI_LIMIT_BOUNDS,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to load limits";
    return jsonError(
      `Rate-limit settings are missing (${detail}). Re-run supabase/schema.sql in the SQL Editor.`,
      503,
    );
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  try {
    let body: {
      chatUserMax?: unknown;
      chatIpMax?: unknown;
      ingestAdminMax?: unknown;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return jsonError("Invalid request body.", 400);
    }

    const parsed = parseGeminiRateLimits(body);
    if ("fieldErrors" in parsed) {
      return NextResponse.json(
        { detail: "Please fix the highlighted fields.", fieldErrors: parsed.fieldErrors },
        { status: 400 },
      );
    }

    return jsonOk({ settings: await saveGeminiRateLimits(parsed.settings) });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to save limits";
    return jsonError(detail, 500);
  }
}
