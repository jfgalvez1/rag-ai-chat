import { jsonError } from "./http";
import { getSupabase } from "./supabase";

export const LOGIN_IP = { windowSec: 15 * 60, max: 20 } as const;
export const LOGIN_EMAIL = { windowSec: 15 * 60, max: 8 } as const;
export const CHAT_USER = { windowSec: 60 * 60, max: 40 } as const;
export const CHAT_IP = { windowSec: 60 * 60, max: 60 } as const;
export const INGEST_ADMIN = { windowSec: 60 * 60, max: 6 } as const;

type ConsumeRow = {
  allowed: boolean;
  retry_after_sec: number;
  current_count: number;
};

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const fromForwarded = forwarded?.split(",")[0]?.trim();
  const real = request.headers.get("x-real-ip")?.trim();
  const ip = fromForwarded || real || "unknown";
  return ip.slice(0, 64);
}

function waitPhrase(sec: number): string {
  if (sec <= 90) return `${Math.max(1, sec)} seconds`;
  const minutes = Math.ceil(sec / 60);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

export function tooManyRequests(action: string, retryAfterSec: number) {
  const retry = Math.max(1, Math.ceil(retryAfterSec));
  return jsonError(`Too many ${action}. Try again in ${waitPhrase(retry)}.`, 429, {
    "Retry-After": String(retry),
  });
}

export async function consumeRateLimit(
  key: string,
  windowSec: number,
  max: number,
): Promise<{ allowed: boolean; retryAfterSec: number } | { error: string }> {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("consume_rate_limit", {
    p_key: key.slice(0, 200),
    p_window_sec: windowSec,
    p_max: max,
  });

  if (error) {
    return { error: error.message };
  }

  const row = Array.isArray(data) ? (data[0] as ConsumeRow | undefined) : (data as ConsumeRow | null);
  if (!row) {
    return { error: "Rate limiter returned no result." };
  }

  return {
    allowed: Boolean(row.allowed),
    retryAfterSec: Number(row.retry_after_sec) || windowSec,
  };
}

export async function enforceRateLimit(
  specs: { key: string; windowSec: number; max: number }[],
  action: string,
) {
  for (const spec of specs) {
    const result = await consumeRateLimit(spec.key, spec.windowSec, spec.max);
    if ("error" in result) {
      return jsonError("Service is busy. Try again shortly.", 503);
    }
    if (!result.allowed) {
      return tooManyRequests(action, result.retryAfterSec);
    }
  }
  return null;
}
