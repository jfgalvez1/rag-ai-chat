import { NextResponse } from "next/server";

export function jsonError(detail: string, status: number) {
  return NextResponse.json({ detail }, { status });
}

export function jsonOk(body: unknown, status = 200) {
  return NextResponse.json(body, { status });
}
