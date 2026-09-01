import { NextResponse } from "next/server";
import { jsonError, jsonOk } from "@/lib/http";
import { createSession } from "@/lib/auth/session";
import { ensureDefaultAdmin } from "@/lib/auth/seed";
import { findUserByEmail, toSessionUser } from "@/lib/auth/users";
import { verifyPassword } from "@/lib/auth/password";
import {
  normalizeEmail,
  validateEmail,
  validateLoginFields,
} from "@/lib/auth/validate";
import {
  LOGIN_EMAIL,
  LOGIN_IP,
  clientIp,
  enforceRateLimit,
} from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const ipLimited = await enforceRateLimit(
      [
        {
          key: `login:ip:${clientIp(request)}`,
          windowSec: LOGIN_IP.windowSec,
          max: LOGIN_IP.max,
        },
      ],
      "sign-in attempts",
    );
    if (ipLimited) return ipLimited;

    await ensureDefaultAdmin();

    let body: { email?: unknown; password?: unknown };
    try {
      body = (await request.json()) as { email?: unknown; password?: unknown };
    } catch {
      return jsonError("Invalid request body.", 400);
    }

    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";

    if (validateEmail(email) === null) {
      const emailLimited = await enforceRateLimit(
        [
          {
            key: `login:email:${email}`,
            windowSec: LOGIN_EMAIL.windowSec,
            max: LOGIN_EMAIL.max,
          },
        ],
        "sign-in attempts",
      );
      if (emailLimited) return emailLimited;
    }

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
