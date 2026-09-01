import { NextResponse } from "next/server";

export function jsonError(
  detail: string,
  status: number,
  headers?: HeadersInit,
) {
  return NextResponse.json({ detail }, { status, headers });
}

export function jsonOk(body: unknown, status = 200) {
  return NextResponse.json(body, { status });
}
