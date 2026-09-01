# Rate-limit plan

**Goal:** Stop unbounded login guessing and unbounded Gemini spend. Auth (session + admin role) already blocks anonymous chat/ingest; it does not cap a signed-in loop, a leaked `mm_session` cookie, or password stuffing on `/login`.

**Context:** Next.js API routes on Vercel · Supabase Postgres (service role) · Gemini embeddings + `generateContent`. There are **no limiters in the app today**. The only `429` handling is Gemini quota retry in `frontend/src/lib/gemini.ts`, which can **increase** spend.

---

## Why not in-memory

Vercel runs many isolates. A `Map` in the process (or in Edge middleware) does not share counters and resets on cold start. Attackers effectively get a fresh budget per instance.

**Store:** a `rate_limits` table in the existing Supabase project, plus an atomic `consume_rate_limit` RPC. No extra vendor (Upstash / Vercel KV) unless this outgrows Postgres.

Do **not** put the limiter only in `middleware.ts`: login email is in the JSON body, and chat user id is in the JWT after `requireUser()`.

---

## Surfaces

| Route | Auth today | Gemini? | Limit |
|-------|------------|---------|--------|
| `POST /api/auth/login` | Public | No (bcrypt 12) | IP + email, **before** bcrypt |
| `POST /api/chat` | Signed-in | Embed 1–2 queries + generate | User + IP, **before** `chatRag()` |
| `POST /api/ingest` | Admin | Embed every PDF chunk | Admin user id, **before** `ingestPdf()` |
| Eval CLI | Local npm | Yes | Out of scope (not HTTP) |

Login already uses a dummy bcrypt hash for unknown emails (timing) and a generic 401. Keep that. Rate-limit **unknown emails the same as known ones** so 429 vs 401 cannot leak whether an account exists.

---

## Buckets

| Bucket | Key | Window | Max | Counts |
|--------|-----|--------|-----|--------|
| `login_ip` | Client IP | 15 min | 20 | Failed **and** successful sign-ins |
| `login_email` | Normalized email | 15 min | 8 | Same; apply only when the email looks valid |
| `chat_user` | Session user id | 1 hour | 40 | Each question |
| `chat_ip` | Client IP | 1 hour | 60 | Backup if cookies are reused from one host |
| `ingest_admin` | Admin user id | 1 hour | 6 | Each upload |

Messages stay generic (do not say which bucket fired). Response is `429` with `Retry-After` and `{ detail }` so the existing `ApiError` UI can show it.

If the RPC itself fails, **fail closed** (`503`) — a down counter must not become a free Gemini firehose or an open login.

---

## Schema

Add to `supabase/schema.sql` (idempotent; re-run in the SQL Editor):

- Table `public.rate_limits (key text PK, window_start timestamptz, count int)`
- Function `consume_rate_limit(p_key, p_window_sec, p_max)` → `allowed`, `retry_after_sec`, `current_count`
- Fixed window: `floor(epoch / window) * window`. RLS on, `GRANT` to `service_role` only.

`GET /api/health` should fail until this table exists, same as `app_users`.

---

## Code

| File | Change |
|------|--------|
| `supabase/schema.sql` | Table + RPC |
| `frontend/src/lib/rate-limit.ts` | `clientIp()`, `enforceRateLimit()`, bucket constants |
| `frontend/src/lib/http.ts` | `429` + `Retry-After` |
| `frontend/src/app/api/auth/login/route.ts` | IP then email, then bcrypt |
| `frontend/src/app/api/chat/route.ts` | After `requireUser()`, before `chatRag()` |
| `frontend/src/app/api/ingest/route.ts` | After `requireAdmin()`, before `ingestPdf()` |
| `frontend/src/app/api/health/route.ts` | Probe `rate_limits` |

Login and chat pages already render `ApiError.message` (`detail`). No CAPTCHA in v1.

---

## Build order

1. Schema + RPC
2. Helper + HTTP 429
3. Login limiter (brute-force)
4. Chat limiter (Gemini generate + retrieve)
5. Ingest limiter (embed bursts)
6. Health check so a missed SQL re-run is obvious

---

## Operator step

After deploy, run the updated `supabase/schema.sql` in the Supabase SQL Editor (file is idempotent). Until then, health stays offline and login/chat/ingest fail closed.
