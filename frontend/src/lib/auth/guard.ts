import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http";
import { getSessionUser } from "./session";
import type { SessionUser } from "./types";

type AuthOk = { user: SessionUser };
type AuthErr = { error: NextResponse };

export async function requireUser(): Promise<AuthOk | AuthErr> {
  const user = await getSessionUser();
  if (!user) return { error: jsonError("Not authenticated.", 401) };
  return { user };
}

export async function requireAdmin(): Promise<AuthOk | AuthErr> {
  const result = await requireUser();
  if ("error" in result) return result;
  if (result.user.role !== "admin") {
    return { error: jsonError("Admin access required.", 403) };
  }
  return result;
}
