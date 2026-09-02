# Training RAG chatbot

Upload PDF manuals, then ask questions answered from those docs (not from the model’s general memory).

## Stack

- **App:** Next.js (UI + API routes) — deploy on **Vercel**
- **Vector store / DB:** **Supabase** Postgres + pgvector
- **LLM / embeddings:** **Gemini** (`gemini-3.5-flash-lite` + `gemini-embedding-001`)

The browser still calls `/api/health`, `/api/ingest`, `/api/chat`, and `/api/documents`. Those routes now run inside Next.js.

The Python FastAPI + Ollama + Chroma code in `backend/` is optional/legacy.

## One-time setup

### 1. Supabase

1. Create a free project at [supabase.com](https://supabase.com).
2. SQL Editor → New query → paste and run [`supabase/schema.sql`](supabase/schema.sql).
3. Project Settings → API: copy **Project URL** and **service_role** key (not the anon key).

### 2. Gemini

Create an API key at [Google AI Studio](https://aistudio.google.com/apikey).

### 3. Frontend env

```bash
cd frontend
cp .env.example .env.local
```

Set in `.env.local`:

```
GEMINI_API_KEY=...
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...
AUTH_JWT_SECRET=...          # openssl rand -base64 32
AUTH_ADMIN_EMAIL=admin@example.com
AUTH_ADMIN_PASSWORD=...      # at least 8 characters
```

Optional:

```
GEMINI_CHAT_MODEL=gemini-3.5-flash-lite
GEMINI_EMBED_MODEL=gemini-embedding-001
```

If you change the embedding model, re-upload every PDF.

### 4. Seed the first admin and run

```bash
cd frontend
npm install
npm run seed:admin
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). You will be sent to `/login`. Sign in with `AUTH_ADMIN_EMAIL` / `AUTH_ADMIN_PASSWORD`.

If the users table is empty and those env vars are set, the first login also creates the admin automatically.

Health is **API online** only when the env vars are set **and** `schema.sql` has been applied (including `app_users`, `rate_limits`, and `rate_limit_settings`).

If you already ran an older `schema.sql`, re-run the file (it is idempotent) so those tables exist.

Login is capped per IP and email (fixed in code). Chat and ingest are capped per user (chat also per IP). Admins can change the chat/upload numbers at `/settings` without a deploy. Over the cap the API returns **429** with `Retry-After`. Details: [`RATE_LIMIT_PLAN.md`](RATE_LIMIT_PLAN.md).

## Auth and roles

Sessions use a **JWT in an httpOnly cookie** (`mm_session`). Passwords are stored as **bcrypt** hashes. There is no public sign-up.

| Role | Can do |
|------|--------|
| **user** | Sign in, chat, view manuals |
| **admin** | Everything a user can, plus upload/clear manuals, register accounts at `/register`, and tune chat/upload caps at `/settings` |

## Deploy on Vercel

1. Root directory: `frontend`
2. Same env vars as `.env.local` (Production + Preview)
3. Redeploy after saving env vars

Hobby functions time out around 10s. Small manuals are fine; a very large PDF may need Vercel Pro or smaller files.

Free Supabase projects **pause after 7 days of inactivity**. Open the dashboard and restore, or hit the app at least weekly.

## API endpoints

| Method | Path | What it does |
|--------|------|----------------|
| `GET` | `/api/health` | Env + Supabase reachable? |
| `POST` | `/api/auth/login` | Sign in (sets httpOnly JWT cookie; rate-limited) |
| `POST` | `/api/auth/logout` | Clear session cookie |
| `GET` | `/api/auth/me` | Current user |
| `POST` | `/api/auth/register` | Admin-only: create a user |
| `GET` / `PATCH` | `/api/settings/rate-limits` | Admin-only: read/update chat + upload caps |
| `GET` | `/api/documents` | Indexed manuals (signed in) |
| `POST` | `/api/ingest` | Admin-only: upload PDF, chunk + embed + store (rate-limited) |
| `POST` | `/api/chat` | RAG question → answer + sources (signed in; rate-limited) |
| `DELETE` | `/api/documents` | Admin-only: wipe the index |

## RAG evaluation

Measure retrieval quality and answer grounding against a golden question set (BCS manual).

```bash
cd frontend
npm install

# Schema check only (no API keys needed)
npm run eval:validate

# Requires .env.local + the BCS PDF indexed under the same filename
# (or a close match — eval matches filenames flexibly)
npm run eval:retrieval
npm run eval:answers

# Full suite
npm run eval

# Optional faithfulness judge (same Gemini model)
npm run eval:answers -- --judge
```

Details: [`RAG_EVALUATION_PLAN.md`](RAG_EVALUATION_PLAN.md). Golden set: `frontend/test-data/golden-set.json`.

## Legacy local stack (optional)

FastAPI + Docker Chroma + Ollama still lives in `backend/`. It is not used by the Next.js UI anymore.
