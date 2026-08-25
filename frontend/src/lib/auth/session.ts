import { cookies } from "next/headers";
import { AUTH_COOKIE, SESSION_MAX_AGE_SEC, signToken, verifyToken } from "./jwt";
import type { SessionUser } from "./types";

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(AUTH_COOKIE)?.value;
  if (!token) return null;
  return verifyToken(token);
}

export async function createSession(user: SessionUser): Promise<void> {
  const token = await signToken(user);
  (await cookies()).set(AUTH_COOKIE, token, cookieOptions(SESSION_MAX_AGE_SEC));
}

export async function clearSession(): Promise<void> {
  (await cookies()).set(AUTH_COOKIE, "", cookieOptions(0));
}
