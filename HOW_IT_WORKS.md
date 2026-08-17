# How This Project Works

> **Current production path:** Next.js API routes + **Supabase pgvector** + **Gemini Flash**.  
> The original local pipeline (FastAPI + Chroma Docker + Ollama) is still in `backend/` for reference. Setup lives in `README.md`.

A plain-English guide to the **Manual Mentor** training RAG chatbot: project layout, how the LLM answers questions, what RAG means here, where LangChain fits in, and a deep dive into **chunking, embeddings, and retrieval** with examples.

---

## Big picture

This app lets you **upload PDF manuals**, then **ask questions** that are answered from those manuals — not from the model’s general memory alone.

Flow in one sentence:

> PDF → text chunks → embeddings → Chroma vector store → retrieve similar chunks → build a prompt with those chunks → Ollama LLM answers.

Three processes run together:

| Piece | Role | Default URL |
|-------|------|-------------|
| **Next.js frontend** | Upload PDFs, chat UI | http://localhost:3000 |
| **FastAPI backend** | Ingest + RAG + chat API | http://127.0.0.1:8000 |
| **Chroma (Docker)** | Vector database | http://127.0.0.1:8001 |
| **Ollama** (local) | Embeddings + chat model | http://localhost:11434 |

```
Browser (Next.js)
    │  /api/*  (rewritten by next.config.ts)
    ▼
FastAPI (backend/main.py)
    │
    ├── rag.py ──► Ollama (nomic-embed-text, llama3.2:3b)
    └── rag.py ──► Chroma HttpClient (Docker :8001)
```

---

## Project structure

```
LLM-Proj/
├── README.md                 # Setup & run instructions
├── HOW_IT_WORKS.md           # This file
├── docker-compose.yml        # Chroma vector DB container
├── chat.py                   # Legacy terminal chat (no RAG)
├── requirements.txt          # Only for chat.py
│
├── backend/
│   ├── main.py               # FastAPI routes (HTTP API)
│   ├── rag.py                # Core RAG logic (ingest, retrieve, answer)
│   ├── requirements.txt      # Backend Python deps
│   └── data/
│       ├── uploads/          # Saved PDF files
│       └── chroma_store/     # Chroma Docker volume data
│
└── frontend/
    ├── next.config.ts        # Proxies /api → FastAPI
    └── src/
        ├── app/
        │   ├── layout.tsx    # Page shell / fonts
        │   ├── page.tsx      # Main UI (upload + chat)
        │   └── globals.css
        └── lib/
            └── api.ts        # fetch() helpers for the backend
```

### What each important file does

| File | Purpose |
|------|---------|
| `backend/rag.py` | **Heart of the system** — PDF text, chunking, embeddings, Chroma, prompt building, Ollama chat |
| `backend/main.py` | Thin HTTP layer: `/ingest`, `/chat`, `/documents`, `/health` |
| `frontend/src/app/page.tsx` | UI: upload manuals, list docs, send questions, show sources |
| `frontend/src/lib/api.ts` | Typed API client (`ingestPdf`, `sendChat`, etc.) |
| `frontend/next.config.ts` | Rewrites browser `/api/...` calls to FastAPI so no CORS pain in the browser |
| `chat.py` | Older CLI that talks to Ollama directly — **no manuals / no RAG** |
| `docker-compose.yml` | Runs Chroma on host port **8001** (maps to container 8000) |

---

## What is RAG?

**RAG = Retrieval-Augmented Generation.**

A normal LLM only knows what it was trained on. RAG adds your documents at question time:

1. **Retrieve** the most relevant text chunks from your manuals.
2. **Augment** the prompt by pasting those chunks in as “Manual excerpts”.
3. **Generate** an answer with the LLM, told to use only that context.

So the model is not “fine-tuned” on your PDFs. It gets a short open-book exam every time you ask something.

In this project that lives almost entirely in `backend/rag.py`.

---

## How LangChain is used (and what it is *not*)

This project does **not** use a full LangChain “chain” (no `LLMChain`, no LCEL graph, no LangChain retriever wrappers).

It uses **one LangChain package**:

```text
langchain-text-splitters → RecursiveCharacterTextSplitter
```

That splitter breaks long page text into overlapping pieces so embeddings and retrieval work better.

Everything else is wired by hand:

- **PDF reading:** `pypdf` (`PdfReader`)
- **Embeddings & chat:** official `ollama` Python client
- **Vector store:** `chromadb` `HttpClient` (not LangChain’s Chroma wrapper)

So: **LangChain = text chunking only.** The RAG pipeline is custom.

---

## Pipeline A — Ingest (upload a PDF)

Triggered by: UI upload → `POST /api/ingest` → `ingest_pdf()` in `rag.py`.

```
PDF bytes
  → save under backend/data/uploads/
  → extract text per page (pypdf)
  → split each page into chunks (~800 chars, 150 overlap)
  → embed each chunk (Ollama: nomic-embed-text)
  → store id + text + metadata + embedding in Chroma collection "manuals"
```

### Code walkthrough (`ingest_pdf`)

1. **Stable doc id** — hash of file content + safe filename (`_file_id`), so re-uploads of the same bytes replace old chunks instead of duplicating forever.
2. **Extract pages** — `_extract_pdf_pages` returns `(page_number, text)` pairs; empty pages are skipped.
3. **Chunk with LangChain**

```python
splitter = RecursiveCharacterTextSplitter(
    chunk_size=800,
    chunk_overlap=150,
    length_function=len,
)
```

- `chunk_size=800`: each piece is about 800 characters.
- `chunk_overlap=150`: consecutive chunks share text so ideas that span a boundary are less likely to be cut in half.
- `RecursiveCharacterTextSplitter` tries to split on paragraphs / sentences / spaces before hard-cutting.

4. **Metadata per chunk** — `source` (original filename), `page`, `pages` (total), `doc_id`.
5. **Embed** — `_embed()` calls `ollama.embeddings(model="nomic-embed-text", prompt=text)` for each chunk. A vector is a list of floats that represents meaning.
6. **Upsert into Chroma** — delete any existing chunks with the same `doc_id`, then `collection.add(...)`.

Chroma is configured with **cosine** distance (`hnsw:space: cosine`). Similar meanings → closer vectors → better retrieval.

---

## Pipeline B — Chat (ask a question)

Triggered by: UI Send → `POST /api/chat` → `chat_rag()` in `rag.py`.

```
User question
  → embed the question (same embedding model)
  → Chroma.query: top_k nearest chunks (default 4)
  → build_prompt: system-style instructions + excerpts + question
  → ollama.chat(llama3.2:3b, messages=[history..., user prompt])
  → return answer + source snippets to the UI
```

### Retrieve (`retrieve`)

1. Embed the question with `nomic-embed-text` (must match ingest model).
2. Ask Chroma for the nearest chunks (`n_results=top_k`).
3. Convert cosine **distance** to a rough **score**: `score = 1 - distance` (higher is better).
4. Return list of hits: text, source filename, page, score.

### Build prompt (`build_prompt`)

The LLM does not see the raw user question alone. It sees something like:

```text
You are a helpful training assistant. Answer ONLY using the provided
manual excerpts. If the answer is not in the excerpts, say you do not
find it in the uploaded manuals. Cite sources like [1], [2] when useful.

Manual excerpts:
[1] Source: Gatekeeper-Support-Playbook.pdf (page 3)
...chunk text...

[2] Source: ...
...

Question: How do I reset a user password?

Answer:
```

That instruction is why the bot stays grounded in manuals instead of inventing procedures.

### Generate (`chat_rag`)

1. Call `retrieve`.
2. Call `build_prompt`.
3. Optionally prepend recent chat history (last few user/assistant turns from the API).
4. Call `ollama.chat(model="llama3.2:3b", messages=...)`.
5. Return `{ answer, sources }` — sources are truncated snippets for the UI “Sources” panel.

### History note (`main.py`)

The API keeps only the last **6** plain user/assistant messages. It does **not** resend the long RAG-augmented prompts from earlier turns (those would bloat context and confuse the model).

---

## How the LLM “works” in this app

Two Ollama models, two jobs:

| Model | Job |
|-------|-----|
| `nomic-embed-text` | Turn text → vector (ingest + query) |
| `llama3.2:3b` | Read the prompt and write the answer |

Important mental model:

- **Embeddings** are for *search* (“which chunks are about this question?”).
- **The chat model** is for *writing* (“given these excerpts, answer in English”).

Neither model permanently “learns” your PDF when you upload it. Knowledge for Q&A lives in **Chroma**. Clear the index (`DELETE /documents`) and that knowledge is gone from retrieval (uploaded files are deleted too).

Ollama itself runs as a local service on your machine. The Python `ollama` package is just an HTTP client to that service.

---

## Deep dive: chunking, embeddings, and retrieval

This section explains what actually happens behind the scenes when text is split, turned into vectors, and searched — with examples that match this project’s settings.

### 1. Text chunking — why we don’t embed whole PDFs

A manual might be 50 pages. Embedding one giant blob is bad because:

- The vector would mix *many* topics into one average meaning.
- Retrieval couldn’t point to “page 12, password reset” specifically.

So you **cut text into smaller overlapping pieces**.

Settings in `rag.py`:

```python
chunk_size=800      # ~800 characters per chunk
chunk_overlap=150   # next chunk reuses last ~150 chars
```

#### Example

Imagine one page says:

```text
To reset a user password, open Gatekeeper Admin. Click Users, then
select the account. Choose Reset Password. The user receives an email
link that expires in 24 hours. If the email never arrives, check the
spam folder and confirm SMTP is configured under Settings → Mail.
Escalation: after two failed resets, contact Tier 2 support.
```

`RecursiveCharacterTextSplitter` tries to split on natural boundaries (paragraphs → newlines → spaces) before hard-cutting. With overlap you might get something like:

| Chunk | Text (simplified) |
|-------|---------------------|
| **A** | `To reset a user password... email link that expires in 24 hours.` |
| **B** | `...expires in 24 hours. If the email never arrives... Tier 2 support.` |

Overlap keeps the sentence about “24 hours” in both chunks, so a question about expiry or spam doesn’t land on a broken half-thought.

Each chunk is stored with metadata: `source`, `page`, `doc_id`.

---

### 2. Embeddings — turning meaning into numbers

An **embedding** is a list of floats that represents *what the text is about*, not the exact words.

This project calls Ollama:

```python
ollama.embeddings(model="nomic-embed-text", prompt=text)
```

You get something like:

```text
[0.12, -0.44, 0.08, ..., 0.31]   # hundreds of dimensions
```

#### Intuition (2D cartoon)

Pretend embeddings were only 2 numbers so we can draw them:

```text
                    "password reset" topics
                           ↑
    Chunk A •              |         • "How do I reset a password?"
                           |
    "SMTP mail setup" •    |
                           |
    ←──────────────────────┼──────────────────→
                           |
              "vacation policy" •
```

- Similar meaning → points land **near** each other.
- Unrelated meaning → points land **far** apart.

The model was trained so that “reset password” and “forgot login credentials” end up close, even if wording differs. That’s why retrieval can work without exact keyword match.

#### Same model for ingest and query (critical)

At upload time you embed **chunks**.  
At question time you embed the **question** with the **same** model (`nomic-embed-text`).

If you mixed models, distances would be meaningless — like comparing GPS coords from two different map systems.

---

### 3. Retrieval — what happens when you ask

Behind the scenes in `retrieve()`:

```text
1. Embed the question → query_vector
2. Ask Chroma: "which stored chunk vectors are closest?"
3. Take top_k (default 4)
4. Hand those texts to build_prompt() → LLM
```

#### Distance / score in this project

Chroma collection uses **cosine** space:

```python
metadata={"hnsw:space": "cosine"}
```

Cosine cares about **direction** of the vectors (angle), not raw length — good for “same topic?”.

Chroma returns a **distance** (smaller = closer). The code flips it for the UI:

```python
score = 1 - distance   # higher score ≈ more similar
```

#### Concrete walkthrough

**Indexed chunks (already embedded):**

| ID | Snippet topic |
|----|----------------|
| c1 | Password reset steps |
| c2 | SMTP / email not arriving |
| c3 | Tier 2 escalation |
| c4 | Creating a new user |
| c5 | Vacation PTO policy |

**Question:** `"What if the reset email never arrives?"`

1. Embed that question → `q`.
2. Chroma compares `q` to all chunk vectors (via an HNSW index — approximate nearest neighbor, fast even with many chunks).
3. Closest might be:

| Rank | Chunk | Why |
|------|-------|-----|
| 1 | c2 | SMTP / spam / email not arriving |
| 2 | c1 | Reset flow (related) |
| 3 | c3 | Escalation after failed resets |
| 4 | c4 | Weakly related (users) |

`c5` (PTO) stays out — different meaning.

4. Those 4 texts are pasted into the prompt as `[1]…[4]`.
5. `llama3.2:3b` **only generates the answer** from that open-book context. It does **not** search Chroma itself.

So retrieval = **vector nearest-neighbor search**. Generation = **LLM reading the winners**.

---

### 4. Full path (chunk → embed → retrieve → answer)

```text
UPLOAD
  PDF page text
    → LangChain splitter (800 / 150)
    → many short strings
    → each string → nomic-embed-text → vector
    → Chroma stores: {id, document text, metadata, embedding}

ASK
  "How do I reset a password?"
    → same embed model → query vector
    → Chroma.query(top_k=4)  // cosine nearest neighbors
    → build_prompt(excerpts + question)
    → ollama.chat(llama3.2:3b)
    → answer + source snippets to UI
```

---

### 5. Common misconceptions

| Myth | Reality |
|------|---------|
| “The LLM stores the PDF in its weights when I upload” | No. Knowledge for Q&A lives as **vectors + text in Chroma**. |
| “Retrieval is keyword search like Ctrl+F” | Mostly **semantic** similarity via embeddings (can still miss if chunks are bad). |
| “Bigger chunks are always better” | Too big → muddy vectors. Too small → no context. Your 800/150 is a middle ground. |
| “Score 0.9 means the answer is correct” | It only means “this chunk was similar to the question,” not that the LLM answered well. |

---

### 6. Mini analogy

- **Chunking** = cutting a textbook into sticky notes, with a bit of repeated text on the edges.
- **Embedding** = putting each sticky note on a map of *meaning*.
- **Retrieval** = dropping your question on that map and picking the nearest sticky notes.
- **LLM** = reading those sticky notes and writing the reply.

---

## Frontend ↔ backend

1. Browser calls `/api/health`, `/api/ingest`, `/api/chat`, etc.
2. Next.js rewrite (`next.config.ts`) forwards `/api/:path*` → `http://127.0.0.1:8000/:path*`.
3. FastAPI CORS also allows `localhost:3000` for direct calls if needed.

`page.tsx` responsibilities:

- Poll API health.
- Upload PDF → show “Indexed … pages, … chunks”.
- Maintain chat thread; on Send, call `sendChat(question, history)`.
- Render assistant answer + source cards (filename, page, snippet).

---

## API map

| Method | Path | What it does |
|--------|------|----------------|
| `GET` | `/health` | Backend alive? |
| `GET` | `/models` | List Ollama models |
| `GET` | `/documents` | Indexed manuals (from Chroma metadata) |
| `POST` | `/ingest` | Upload one PDF, chunk + embed + store |
| `POST` | `/chat` | RAG question → answer + sources |
| `DELETE` | `/documents` | Wipe Chroma collection + uploaded PDFs |

Interactive docs when the API is running: http://127.0.0.1:8000/docs

---

## Why Chroma runs in Docker

On Windows, Chroma’s embedded `PersistentClient` can crash (segfault). This project always uses:

```python
chromadb.HttpClient(host="127.0.0.1", port=8001)
```

against the `training-chroma` container from `docker-compose.yml`. Data persists in `backend/data/chroma_store/`.

---

## End-to-end example

1. You upload `Gatekeeper-Support-Playbook.pdf`.
2. Backend extracts text, splits into ~800-char chunks, embeds each chunk, stores them in collection `manuals`.
3. You ask: “What is the escalation path for a locked account?”
4. That question is embedded; Chroma returns the 4 closest chunks.
5. Those chunks are pasted into the prompt; `llama3.2:3b` answers using only that text (or says it isn’t in the manuals).
6. UI shows the answer and which file/page each snippet came from.

---

## Mental checklist when something breaks

| Symptom | Likely cause |
|---------|----------------|
| “API offline” in UI | FastAPI not running on port 8000 |
| Ingest/chat errors about Chroma | Docker Chroma not up on 8001 |
| Empty / weak answers | No PDFs indexed, or question unrelated to manuals |
| Embedding / chat errors | Ollama not running, or models not pulled |
| Answers ignore the manuals | Prompt/retrieval issue — check that `sources` returned on `/chat` |

---

## Summary

- **Structure:** Next.js UI → FastAPI → `rag.py` → Ollama + Chroma.
- **RAG:** retrieve manual chunks, put them in the prompt, then generate.
- **LangChain:** only `RecursiveCharacterTextSplitter` for chunking.
- **LLM:** local Ollama; embeddings for search, chat model for answers.
- **Brain of the code:** `backend/rag.py` (`ingest_pdf`, `retrieve`, `build_prompt`, `chat_rag`).
