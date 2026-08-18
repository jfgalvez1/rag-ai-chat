/** Browser calls same-origin Next.js API routes (Supabase + Gemini). */
const API_BASE = "/api";

export type DocumentInfo = {
  id?: string;
  filename: string;
  pages?: number | null;
  hasPdf?: boolean;
};

export type DocumentPageView = {
  filename: string;
  page: number;
  pages: number | null;
  text: string;
  hasPdf: boolean;
};

export type SourceHit = {
  source: string;
  page?: number | null;
  score?: number | null;
  snippet: string;
};

export type ChatResponse = {
  answer: string;
  sources: SourceHit[];
};

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

async function readError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") return data.detail;
    return JSON.stringify(data);
  } catch {
    return res.statusText || "Request failed";
  }
}

export async function getHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function listDocuments(): Promise<DocumentInfo[]> {
  const res = await fetch(`${API_BASE}/documents`, { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  return data.documents ?? [];
}

export async function ingestPdf(file: File): Promise<{
  filename: string;
  pages: number;
  chunks: number;
  stored?: boolean;
  attached?: boolean;
}> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/ingest`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function clearDocuments(): Promise<void> {
  const res = await fetch(`${API_BASE}/documents`, { method: "DELETE" });
  if (!res.ok) throw new Error(await readError(res));
}

export async function sendChat(
  question: string,
  history: ChatMessage[],
): Promise<ChatResponse> {
  const res = await fetch(`${API_BASE}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, history }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function getDocumentPage(
  source: string,
  page: number,
): Promise<DocumentPageView> {
  const params = new URLSearchParams({
    source,
    page: String(page),
  });
  const res = await fetch(`${API_BASE}/documents/page?${params}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function attachPdf(source: string, file: File): Promise<void> {
  const form = new FormData();
  form.append("source", source);
  form.append("file", file);
  const res = await fetch(`${API_BASE}/documents/pdf`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(await readError(res));
}
