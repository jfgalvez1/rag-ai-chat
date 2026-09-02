import { jsonError } from "./http";
import { getSupabase } from "./supabase";

export const LOGIN_IP = { windowSec: 15 * 60, max: 20 } as const;
export const LOGIN_EMAIL = { windowSec: 15 * 60, max: 8 } as const;
export const CHAT_WINDOW_SEC = 60 * 60;
export const INGEST_WINDOW_SEC = 60 * 60;

export const GEMINI_LIMIT_BOUNDS = {
  chatUserMax: { min: 10, max: 200, default: 40 },
  chatIpMax: { min: 10, max: 300, default: 60 },
  ingestAdminMax: { min: 1, max: 30, default: 6 },
} as const;

export type GeminiRateLimits = {
  chatUserMax: number;
  chatIpMax: number;
  ingestAdminMax: number;
};

export type GeminiRateLimitFieldErrors = Partial<{
  chatUserMax: string;
  chatIpMax: string;
  ingestAdminMax: string;
}>;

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

function clampDefault(value: unknown, min: number, max: number, fallback: number) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return fallback;
  return n;
}

export async function getGeminiRateLimits(): Promise<GeminiRateLimits> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("rate_limit_settings")
    .select("chat_user_max, chat_ip_max, ingest_admin_max")
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    const { error: insertError } = await supabase
      .from("rate_limit_settings")
      .insert({ id: 1 });
    if (insertError && !/duplicate key|unique constraint/i.test(insertError.message)) {
      throw new Error(insertError.message);
    }
    return {
      chatUserMax: GEMINI_LIMIT_BOUNDS.chatUserMax.default,
      chatIpMax: GEMINI_LIMIT_BOUNDS.chatIpMax.default,
      ingestAdminMax: GEMINI_LIMIT_BOUNDS.ingestAdminMax.default,
    };
  }

  return {
    chatUserMax: clampDefault(
      data.chat_user_max,
      GEMINI_LIMIT_BOUNDS.chatUserMax.min,
      GEMINI_LIMIT_BOUNDS.chatUserMax.max,
      GEMINI_LIMIT_BOUNDS.chatUserMax.default,
    ),
    chatIpMax: clampDefault(
      data.chat_ip_max,
      GEMINI_LIMIT_BOUNDS.chatIpMax.min,
      GEMINI_LIMIT_BOUNDS.chatIpMax.max,
      GEMINI_LIMIT_BOUNDS.chatIpMax.default,
    ),
    ingestAdminMax: clampDefault(
      data.ingest_admin_max,
      GEMINI_LIMIT_BOUNDS.ingestAdminMax.min,
      GEMINI_LIMIT_BOUNDS.ingestAdminMax.max,
      GEMINI_LIMIT_BOUNDS.ingestAdminMax.default,
    ),
  };
}

function parseBound(
  value: unknown,
  label: string,
  min: number,
  max: number,
): { value: number } | { error: string } {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value.trim())
        : NaN;
  if (!Number.isInteger(n)) {
    return { error: `${label} must be a whole number.` };
  }
  if (n < min || n > max) {
    return { error: `${label} must be between ${min} and ${max}.` };
  }
  return { value: n };
}

export function parseGeminiRateLimits(body: {
  chatUserMax?: unknown;
  chatIpMax?: unknown;
  ingestAdminMax?: unknown;
}): { settings: GeminiRateLimits } | { fieldErrors: GeminiRateLimitFieldErrors } {
  const chatUser = parseBound(
    body.chatUserMax,
    "Questions per user",
    GEMINI_LIMIT_BOUNDS.chatUserMax.min,
    GEMINI_LIMIT_BOUNDS.chatUserMax.max,
  );
  const chatIp = parseBound(
    body.chatIpMax,
    "Questions per network",
    GEMINI_LIMIT_BOUNDS.chatIpMax.min,
    GEMINI_LIMIT_BOUNDS.chatIpMax.max,
  );
  const ingest = parseBound(
    body.ingestAdminMax,
    "Uploads per admin",
    GEMINI_LIMIT_BOUNDS.ingestAdminMax.min,
    GEMINI_LIMIT_BOUNDS.ingestAdminMax.max,
  );

  const fieldErrors: GeminiRateLimitFieldErrors = {};
  if ("error" in chatUser) fieldErrors.chatUserMax = chatUser.error;
  if ("error" in chatIp) fieldErrors.chatIpMax = chatIp.error;
  if ("error" in ingest) fieldErrors.ingestAdminMax = ingest.error;
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  return {
    settings: {
      chatUserMax: "value" in chatUser ? chatUser.value : GEMINI_LIMIT_BOUNDS.chatUserMax.default,
      chatIpMax: "value" in chatIp ? chatIp.value : GEMINI_LIMIT_BOUNDS.chatIpMax.default,
      ingestAdminMax: "value" in ingest ? ingest.value : GEMINI_LIMIT_BOUNDS.ingestAdminMax.default,
    },
  };
}

export async function saveGeminiRateLimits(settings: GeminiRateLimits): Promise<GeminiRateLimits> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("rate_limit_settings")
    .upsert({
      id: 1,
      chat_user_max: settings.chatUserMax,
      chat_ip_max: settings.chatIpMax,
      ingest_admin_max: settings.ingestAdminMax,
      updated_at: new Date().toISOString(),
    })
    .select("chat_user_max, chat_ip_max, ingest_admin_max")
    .single();

  if (error) throw new Error(error.message);

  return {
    chatUserMax: data.chat_user_max,
    chatIpMax: data.chat_ip_max,
    ingestAdminMax: data.ingest_admin_max,
  };
}
