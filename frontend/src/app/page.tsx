"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnswerBody } from "@/components/AnswerBody";
import { DocumentViewer, type ViewerTarget } from "@/components/DocumentViewer";
import {
  ChatMessage,
  SourceHit,
  clearDocuments,
  getHealth,
  getMe,
  ingestPdf,
  listDocuments,
  logout,
  sendChat,
  type DocumentInfo,
  type SessionUser,
} from "@/lib/api";

type UiMessage = ChatMessage & {
  sources?: SourceHit[];
};

export default function Home() {
  const [apiOk, setApiOk] = useState<boolean | null>(null);
  const [docs, setDocs] = useState<DocumentInfo[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<ViewerTarget | null>(null);
  const [me, setMe] = useState<SessionUser | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isAdmin = me?.role === "admin";

  const refreshDocs = useCallback(async () => {
    try {
      const list = await listDocuments();
      setDocs(list);
    } catch {
      setDocs([]);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getMe()
      .then((user) => {
        if (!cancelled) setMe(user);
      })
      .catch(() => {
        if (!cancelled) window.location.href = "/login";
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onLogout() {
    await logout();
    window.location.href = "/login";
  }

  useEffect(() => {
    let cancelled = false;
    let fails = 0;
    let timer: number | undefined;

    async function check() {
      const ok = await getHealth();
      if (cancelled) return;

      if (ok) {
        fails = 0;
        setApiOk(true);
        await refreshDocs();
        // Light poll while healthy — avoid hammering the API
        timer = window.setTimeout(check, 15000);
      } else {
        fails += 1;
        // Need 2 misses in a row before flipping to offline
        if (fails >= 2) setApiOk(false);
        timer = window.setTimeout(check, 3000);
      }
    }

    check();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [refreshDocs]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function onUpload(file: File | null) {
    if (!file) return;
    setUploading(true);
    setUploadMsg(null);
    setError(null);
    try {
      const result = await ingestPdf(file);
      if (result.attached) {
        setUploadMsg(
          `Saved “${result.filename}” for the viewer. Click it in the list to open the PDF.`,
        );
      } else {
        setUploadMsg(
          `Indexed “${result.filename}” — ${result.pages} pages, ${result.chunks} chunks. The PDF is saved for the viewer.`,
        );
      }
      await refreshDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function onClear() {
    if (!confirm("Clear all uploaded manuals from the index?")) return;
    setError(null);
    try {
      await clearDocuments();
      setDocs([]);
      setUploadMsg("Index cleared.");
      setMessages([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Clear failed");
    }
  }

  async function onSend(e: React.FormEvent) {
    e.preventDefault();
    const question = input.trim();
    if (!question || busy) return;

    setInput("");
    setError(null);
    const nextHistory = [...messages, { role: "user" as const, content: question }];
    setMessages(nextHistory);
    setBusy(true);

    try {
      const history = messages.map(({ role, content }) => ({ role, content }));
      const result = await sendChat(question, history);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: result.answer,
          sources: result.sources,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Chat failed");
      setMessages((prev) => prev.slice(0, -1));
      setInput(question);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="brand">Manual Mentor</p>
          <p className="tagline">Train on uploaded manuals. Ask anything in the docs.</p>
        </div>
        <div className="topbar-actions">
          {me && (
            <div className="account">
              <span className="account-email">{me.email}</span>
              <span className={`role-badge ${me.role}`}>{me.role}</span>
              {isAdmin && (
                <>
                  <a className="ghost account-link" href="/users">
                    Manage users
                  </a>
                  <a className="ghost account-link" href="/register">
                    Register user
                  </a>
                  <a className="ghost account-link" href="/settings">
                    Rate limits
                  </a>
                </>
              )}
              <button type="button" className="ghost" onClick={onLogout}>
                Sign out
              </button>
            </div>
          )}
          <div className={`status ${apiOk ? "ok" : apiOk === false ? "bad" : ""}`}>
            {apiOk === null ? "Checking API…" : apiOk ? "API online" : "API offline"}
          </div>
        </div>
      </header>

      <main className="layout">
        <aside className="panel side">
          <h2>Manuals</h2>
          <p className="hint">
            {isAdmin
              ? "Upload a PDF to index it and save the file for the viewer. If a manual is already in the list, upload that same file again once to keep the original PDF."
              : "Ask questions about the manuals your administrator has indexed. Only admins can upload or clear files."}
          </p>

          {isAdmin && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,application/pdf"
                className="file-input"
                disabled={uploading}
                onChange={(e) => onUpload(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                className={`drop ${uploading || !apiOk ? "disabled" : ""}`}
                disabled={uploading || !apiOk}
                onClick={() => fileRef.current?.click()}
              >
                {uploading
                  ? "Indexing…"
                  : !apiOk
                    ? "API offline — check env vars"
                    : "Choose PDF to upload"}
              </button>
            </>
          )}

          {uploadMsg && <p className="notice">{uploadMsg}</p>}

          <ul className="doc-list">
            {docs.length === 0 && (
              <li className="empty">No manuals indexed yet.</li>
            )}
            {docs.map((doc) => (
              <li key={doc.filename}>
                <button
                  type="button"
                  className="doc-item"
                  onClick={() =>
                    setViewer({ source: doc.filename, page: 1 })
                  }
                >
                  <span className="doc-name">{doc.filename}</span>
                  <span className="doc-meta">
                    {doc.pages != null ? `${doc.pages} pages` : "Indexed"}
                    {doc.hasPdf ? " · PDF saved" : " · upload again to save PDF"}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {isAdmin && (
            <button
              type="button"
              className="ghost"
              onClick={onClear}
              disabled={!apiOk || docs.length === 0}
            >
              Clear index
            </button>
          )}
        </aside>

        <section className="panel chat">
          <h2>Training chat</h2>
          <div className="thread">
            {messages.length === 0 && (
              <div className="welcome">
                <p>
                  Upload one or more manuals, then ask how something works,
                  where a setting lives, or what a procedure requires.
                </p>
              </div>
            )}
            {messages.map((msg, i) => (
              <article key={`${msg.role}-${i}`} className={`bubble ${msg.role}`}>
                <p className="role">{msg.role === "user" ? "You" : "Assistant"}</p>
                {msg.role === "assistant" ? (
                  <AnswerBody content={msg.content} />
                ) : (
                  <div className="body">{msg.content}</div>
                )}
                {msg.sources && msg.sources.length > 0 && (
                  <div className="sources">
                    <p className="sources-label">Sources</p>
                    {msg.sources.map((s, j) => (
                      <button
                        key={`${s.source}-${s.page}-${j}`}
                        type="button"
                        className="source"
                        onClick={() =>
                          setViewer({
                            source: s.source,
                            page: s.page && s.page > 0 ? s.page : 1,
                            snippet: s.snippet,
                          })
                        }
                      >
                        <strong>
                          {s.source}
                          {s.page != null ? ` · p.${s.page}` : ""}
                        </strong>
                        <span>{s.snippet}</span>
                        <span className="source-open">Open in viewer</span>
                      </button>
                    ))}
                  </div>
                )}
              </article>
            ))}
            {busy && (
              <article className="bubble assistant thinking">
                <p className="role">Assistant</p>
                <div className="body">Looking through the manuals…</div>
              </article>
            )}
            <div ref={bottomRef} />
          </div>

          {error && <p className="error">{error}</p>}

          <form className="composer" onSubmit={onSend}>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                docs.length
                  ? "Ask about a procedure, setting, or concept…"
                  : "Upload a manual first, then ask a question"
              }
              disabled={!apiOk || busy}
            />
            <button type="submit" disabled={!apiOk || busy || !input.trim()}>
              Send
            </button>
          </form>
        </section>
      </main>

      {viewer && (
        <DocumentViewer
          target={viewer}
          canAttach={isAdmin}
          onClose={() => setViewer(null)}
        />
      )}
    </div>
  );
}
