# Training RAG chatbot

Upload PDF manuals, then chat with a local Ollama model grounded in those docs.

## Stack

- **Frontend:** Next.js (App Router) + TypeScript
- **Backend:** FastAPI + **ChromaDB** (Docker) + pypdf
- **LLM / embeddings:** Ollama (`llama3.2:3b`, `nomic-embed-text`)

> On Windows, embedded Chroma (`PersistentClient`) can segfault. This project runs Chroma in Docker and connects with `HttpClient` on port **8001**.

## What you need installed

| Requirement | Notes |
|-------------|--------|
| **Python 3.11+** | Backend |
| **Node.js 20+** | Frontend |
| **Docker Desktop** | Chroma server |
| **Ollama** | Local LLM ([ollama.com](https://ollama.com)) |
| **Models** | `llama3.2:3b`, `nomic-embed-text` |

### One-time setup

```bash
# Models
ollama pull llama3.2:3b
ollama pull nomic-embed-text

# Python deps
python -m venv .venv
source .venv/Scripts/activate   # Windows Git Bash
pip install -r backend/requirements.txt

# Frontend
cd frontend && npm install && cd ..

# Chroma (Docker)
docker compose up -d chroma
```

## Run (three pieces)

**1) Chroma** (if not already running)

```bash
docker start training-chroma
# or: docker compose up -d chroma
```

**2) API**

```bash
source .venv/Scripts/activate
cd backend
uvicorn main:app --host 127.0.0.1 --port 8000
```

**3) UI**

```bash
cd frontend
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## API endpoints

- `GET /health` — backend status  
- `GET /documents` — indexed manuals  
- `POST /ingest` — upload PDF  
- `POST /chat` — ask a question  
- `DELETE /documents` — clear the index  

Docs: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)

## Data locations

- Uploaded PDFs: `backend/data/uploads/`
- Chroma data (Docker volume): `backend/data/chroma_store/`
