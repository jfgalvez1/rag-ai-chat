"""FastAPI backend for the training RAG chatbot."""

from __future__ import annotations

import ollama
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from rag import (
    DEFAULT_CHAT_MODEL,
    DEFAULT_EMBED_MODEL,
    chat_rag,
    clear_index,
    ingest_pdf,
    list_documents,
)

app = FastAPI(title="Training RAG API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    question: str = Field(min_length=1)
    history: list[ChatMessage] = Field(default_factory=list)
    model: str = DEFAULT_CHAT_MODEL
    top_k: int = Field(default=4, ge=1, le=10)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/models")
def models():
    try:
        response = ollama.list()
        names = [m.model for m in response.models]
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Ollama unavailable: {exc}") from exc
    return {
        "models": names,
        "default_chat": DEFAULT_CHAT_MODEL,
        "default_embed": DEFAULT_EMBED_MODEL,
    }


@app.get("/documents")
def documents():
    return {"documents": list_documents()}


@app.post("/ingest")
async def ingest(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file.")

    try:
        result = ingest_pdf(file.filename, content)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Ingest failed: {exc}") from exc

    return result


@app.post("/chat")
def chat(body: ChatRequest):
    history = [{"role": m.role, "content": m.content} for m in body.history]
    # Keep only prior Q&A turns; do not resend the RAG-augmented user prompts
    safe_history = [
        m for m in history if m["role"] in {"user", "assistant"} and m["content"].strip()
    ][-6:]

    try:
        return chat_rag(
            body.question.strip(),
            history=safe_history,
            model=body.model,
            top_k=body.top_k,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Chat failed: {exc}") from exc


@app.delete("/documents")
def delete_documents():
    return clear_index()
