import { NextResponse } from "next/server";
import { jsonError, jsonOk } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/guard";
import { hashPassword } from "@/lib/auth/password";
import { createUser } from "@/lib/auth/users";
import {
  normalizeEmail,
  validateRegisterFields,
} from "@/lib/auth/validate";
import { isRole } from "@/lib/auth/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  try {
    let body: { email?: unknown; password?: unknown; role?: unknown };
    try {
      body = (await request.json()) as {
        email?: unknown;
        password?: unknown;
        role?: unknown;
      };
    } catch {
      return jsonError("Invalid request body.", 400);
    }

    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    const role = typeof body.role === "string" ? body.role : "user";
    const fieldErrors = validateRegisterFields(email, password, role);
    if (fieldErrors) {
      return NextResponse.json(
        { detail: "Please fix the highlighted fields.", fieldErrors },
        { status: 400 },
      );
    }
    if (!isRole(role)) {
      return jsonError("Role must be admin or user.", 400);
    }

    const user = await createUser({
      email,
      password_hash: await hashPassword(password),
      role,
    });
    return jsonOk({ user }, 201);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Registration failed";
    const status = /already exists/i.test(detail) ? 409 : 500;
    return jsonError(detail, status);
  }
}
