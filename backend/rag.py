"""RAG helpers: load PDFs, store embeddings in Chroma (Docker), answer via Ollama.

On Windows, embedded PersistentClient segfaults — we use HttpClient against
a Chroma server (default: localhost:8001).
"""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

import chromadb
import ollama
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader

DATA_DIR = Path(__file__).resolve().parent / "data"
UPLOAD_DIR = DATA_DIR / "uploads"

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

DEFAULT_CHAT_MODEL = "llama3.2:3b"
DEFAULT_EMBED_MODEL = "nomic-embed-text"
COLLECTION_NAME = "manuals"

CHROMA_HOST = os.getenv("CHROMA_HOST", "127.0.0.1")
CHROMA_PORT = int(os.getenv("CHROMA_PORT", "8001"))

_client: chromadb.HttpClient | None = None


def get_chroma() -> chromadb.HttpClient:
    global _client
    if _client is None:
        try:
            _client = chromadb.HttpClient(host=CHROMA_HOST, port=CHROMA_PORT)
            _client.heartbeat()
        except Exception as exc:
            _client = None
            raise RuntimeError(
                f"Cannot reach Chroma at {CHROMA_HOST}:{CHROMA_PORT}. "
                "Start it with: docker start training-chroma "
                "(or: docker compose up -d chroma)"
            ) from exc
    return _client


def get_collection():
    return get_chroma().get_or_create_collection(
        name=COLLECTION_NAME,
        metadata={"hnsw:space": "cosine"},
    )


def list_documents() -> list[dict]:
    collection = get_collection()
    if collection.count() == 0:
        return []

    result = collection.get(include=["metadatas"])
    seen: dict[str, dict] = {}
    for meta in result.get("metadatas") or []:
        if not meta:
            continue
        name = meta.get("source", "unknown")
        if name not in seen:
            seen[name] = {
                "filename": name,
                "pages": meta.get("pages"),
            }
    return sorted(seen.values(), key=lambda d: d["filename"].lower())


def _file_id(filename: str, content: bytes) -> str:
    digest = hashlib.sha256(content).hexdigest()[:16]
    safe = "".join(c if c.isalnum() or c in "._-" else "_" for c in filename)
    return f"{safe}_{digest}"


def _extract_pdf_pages(path: Path) -> list[tuple[int, str]]:
    reader = PdfReader(str(path))
    pages: list[tuple[int, str]] = []
    for i, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if text:
            pages.append((i, text))
    return pages


def _embed(texts: list[str], embed_model: str) -> list[list[float]]:
    vectors: list[list[float]] = []
    for text in texts:
        response = ollama.embeddings(model=embed_model, prompt=text)
        embedding = getattr(response, "embedding", None)
        if embedding is None and isinstance(response, dict):
            embedding = response.get("embedding")
        if not embedding:
            raise RuntimeError("Ollama returned an empty embedding.")
        vectors.append(list(embedding))
    return vectors


def ingest_pdf(
    filename: str,
    content: bytes,
    *,
    embed_model: str = DEFAULT_EMBED_MODEL,
) -> dict:
    doc_id = _file_id(filename, content)
    dest = UPLOAD_DIR / f"{doc_id}.pdf"
    dest.write_bytes(content)

    pages = _extract_pdf_pages(dest)
    if not pages:
        dest.unlink(missing_ok=True)
        raise ValueError("No extractable text found in this PDF.")

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=800,
        chunk_overlap=150,
        length_function=len,
    )

    documents: list[str] = []
    metadatas: list[dict] = []
    ids: list[str] = []

    for page_num, page_text in pages:
        chunks = splitter.split_text(page_text)
        for idx, chunk in enumerate(chunks):
            chunk_id = f"{doc_id}_p{page_num}_c{idx}"
            ids.append(chunk_id)
            documents.append(chunk)
            metadatas.append(
                {
                    "source": filename,
                    "page": page_num,
                    "pages": len(pages),
                    "doc_id": doc_id,
                }
            )

    collection = get_collection()
    existing = collection.get(where={"doc_id": doc_id})
    if existing and existing.get("ids"):
        collection.delete(ids=existing["ids"])

    embeddings = _embed(documents, embed_model)
    collection.add(
        ids=ids,
        documents=documents,
        metadatas=metadatas,
        embeddings=embeddings,
    )

    return {
        "filename": filename,
        "doc_id": doc_id,
        "pages": len(pages),
        "chunks": len(documents),
    }


def retrieve(
    query: str,
    *,
    top_k: int = 4,
    embed_model: str = DEFAULT_EMBED_MODEL,
) -> list[dict]:
    collection = get_collection()
    if collection.count() == 0:
        return []

    query_embedding = _embed([query], embed_model)[0]
    results = collection.query(
        query_embeddings=[query_embedding],
        n_results=min(top_k, collection.count()),
        include=["documents", "metadatas", "distances"],
    )

    hits: list[dict] = []
    docs = (results.get("documents") or [[]])[0]
    metas = (results.get("metadatas") or [[]])[0]
    dists = (results.get("distances") or [[]])[0]

    for doc, meta, dist in zip(docs, metas, dists):
        hits.append(
            {
                "text": doc,
                "source": (meta or {}).get("source", "unknown"),
                "page": (meta or {}).get("page"),
                "score": round(1 - float(dist), 4) if dist is not None else None,
            }
        )
    return hits


def build_prompt(question: str, hits: list[dict]) -> str:
    if not hits:
        return (
            "You are a training assistant. No manuals are indexed yet, "
            "or nothing relevant was found. Tell the user to upload manuals "
            "or rephrase the question.\n\n"
            f"Question: {question}"
        )

    context_blocks = []
    for i, hit in enumerate(hits, start=1):
        source = hit.get("source", "unknown")
        page = hit.get("page", "?")
        context_blocks.append(
            f"[{i}] Source: {source} (page {page})\n{hit['text']}"
        )
    context = "\n\n".join(context_blocks)

    return (
        "You are a helpful training assistant. Use ONLY the provided manual excerpts. "
        "Do not invent procedures, names, or facts that are not in the excerpts.\n\n"
        "If the excerpts discuss the topic — even as fragments, headings, or related steps — "
        "synthesize a clear answer from them. Questions like \"explain\", \"tell me about\", "
        "or \"what is\" should be answered by summarizing the relevant excerpts. You do not "
        "need a complete dedicated section that matches the question wording.\n\n"
        "Say you do not find it in the uploaded manuals ONLY when the excerpts are about a "
        "different topic and do not help with the question. If coverage is partial, answer "
        "with what is there and briefly note what the excerpts do not cover. "
        "Cite sources like [1], [2] when useful.\n\n"
        f"Manual excerpts:\n{context}\n\n"
        f"Question: {question}\n\n"
        "Answer:"
    )


def chat_rag(
    question: str,
    *,
    history: list[dict[str, str]] | None = None,
    model: str = DEFAULT_CHAT_MODEL,
    embed_model: str = DEFAULT_EMBED_MODEL,
    top_k: int = 4,
) -> dict:
    hits = retrieve(question, top_k=top_k, embed_model=embed_model)
    prompt = build_prompt(question, hits)

    messages: list[dict[str, str]] = list(history or [])
    messages.append({"role": "user", "content": prompt})

    response = ollama.chat(model=model, messages=messages)
    answer = response["message"]["content"]

    return {
        "answer": answer,
        "sources": [
            {
                "source": h["source"],
                "page": h["page"],
                "score": h["score"],
                "snippet": h["text"][:240] + ("…" if len(h["text"]) > 240 else ""),
            }
            for h in hits
        ],
    }


def clear_index() -> dict:
    client = get_chroma()
    try:
        client.delete_collection(COLLECTION_NAME)
    except Exception:
        pass
    get_collection()
    for path in UPLOAD_DIR.glob("*.pdf"):
        path.unlink(missing_ok=True)
    return {"cleared": True}
