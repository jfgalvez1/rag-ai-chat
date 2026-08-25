import { NextResponse } from "next/server";
import { jsonError, jsonOk } from "@/lib/http";
import { createSession } from "@/lib/auth/session";
import { ensureDefaultAdmin } from "@/lib/auth/seed";
import { findUserByEmail, toSessionUser } from "@/lib/auth/users";
import { verifyPassword } from "@/lib/auth/password";
import {
  normalizeEmail,
  validateLoginFields,
} from "@/lib/auth/validate";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    await ensureDefaultAdmin();

    let body: { email?: unknown; password?: unknown };
    try {
      body = (await request.json()) as { email?: unknown; password?: unknown };
    } catch {
      return jsonError("Invalid request body.", 400);
    }

    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    const fieldErrors = validateLoginFields(email, password);
    if (fieldErrors) {
      return NextResponse.json(
        { detail: "Please fix the highlighted fields.", fieldErrors },
        { status: 400 },
      );
    }

    const user = await findUserByEmail(email);
    const matches = await verifyPassword(password, user?.password_hash);
    if (!user || !matches) {
      return jsonError("Incorrect email or password.", 401);
    }

    await createSession(toSessionUser(user));
    return jsonOk({
      user: { id: user.id, email: user.email, role: user.role },
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Login failed";
    return jsonError(detail, 500);
  }
}
