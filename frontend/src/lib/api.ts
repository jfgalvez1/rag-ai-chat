/** Browser calls same-origin Next.js API routes (Supabase + Gemini). */
const API_BASE = "/api";

export type Role = "admin" | "user";

export type SessionUser = {
  id: string;
  email: string;
  role: Role;
};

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

export type FieldErrors = Partial<{
  email: string;
  password: string;
  role: string;
  chatUserMax: string;
  chatIpMax: string;
  ingestAdminMax: string;
}>;

export class ApiError extends Error {
  status: number;
  fieldErrors?: FieldErrors;

  constructor(message: string, status: number, fieldErrors?: FieldErrors) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

async function readError(res: Response): Promise<{
  detail: string;
  fieldErrors?: FieldErrors;
}> {
  try {
    const data = await res.json();
    const fieldErrors =
      data?.fieldErrors && typeof data.fieldErrors === "object"
        ? (data.fieldErrors as FieldErrors)
        : undefined;
    if (typeof data?.detail === "string") {
      return { detail: data.detail, fieldErrors };
    }
    return { detail: JSON.stringify(data), fieldErrors };
  } catch {
    return { detail: res.statusText || "Request failed" };
  }
}

async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    cache: "no-store",
    credentials: "include",
    ...init,
  });
}

export async function getHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/health`, {
      cache: "no-store",
      credentials: "include",
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function getMe(): Promise<SessionUser> {
  const res = await apiFetch("/auth/me");
  if (!res.ok) throw new ApiError((await readError(res)).detail, res.status);
  const data = await res.json();
  return data.user as SessionUser;
}

export async function login(
  email: string,
  password: string,
): Promise<SessionUser> {
  const res = await apiFetch("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const err = await readError(res);
    throw new ApiError(err.detail, res.status, err.fieldErrors);
  }
  const data = await res.json();
  return data.user as SessionUser;
}

export async function logout(): Promise<void> {
  await apiFetch("/auth/logout", { method: "POST" });
}

export type DirectoryUser = {
  id: string;
  email: string;
  role: Role;
  created_at: string;
};

export async function registerUser(input: {
  email: string;
  password: string;
  role: Role;
}): Promise<SessionUser> {
  const res = await apiFetch("/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const err = await readError(res);
    throw new ApiError(err.detail, res.status, err.fieldErrors);
  }
  const data = await res.json();
  return data.user as SessionUser;
}

export async function listUsers(): Promise<DirectoryUser[]> {
  const res = await apiFetch("/auth/users");
  if (!res.ok) throw new ApiError((await readError(res)).detail, res.status);
  const data = await res.json();
  return data.users ?? [];
}

export async function updateUserRole(
  id: string,
  role: Role,
): Promise<DirectoryUser> {
  const res = await apiFetch(`/auth/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
  if (!res.ok) throw new ApiError((await readError(res)).detail, res.status);
  const data = await res.json();
  return data.user as DirectoryUser;
}

export async function listDocuments(): Promise<DocumentInfo[]> {
  const res = await apiFetch("/documents");
  if (!res.ok) throw new ApiError((await readError(res)).detail, res.status);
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
  const res = await apiFetch("/ingest", {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new ApiError((await readError(res)).detail, res.status);
  return res.json();
}

export async function clearDocuments(): Promise<void> {
  const res = await apiFetch("/documents", { method: "DELETE" });
  if (!res.ok) throw new ApiError((await readError(res)).detail, res.status);
}

export async function sendChat(
  question: string,
  history: ChatMessage[],
): Promise<ChatResponse> {
  const res = await apiFetch("/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, history }),
  });
  if (!res.ok) throw new ApiError((await readError(res)).detail, res.status);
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
  const res = await apiFetch(`/documents/page?${params}`);
  if (!res.ok) throw new ApiError((await readError(res)).detail, res.status);
  return res.json();
}

export async function attachPdf(source: string, file: File): Promise<void> {
  const form = new FormData();
  form.append("source", source);
  form.append("file", file);
  const res = await apiFetch("/documents/pdf", {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new ApiError((await readError(res)).detail, res.status);
}

export type GeminiRateLimits = {
  chatUserMax: number;
  chatIpMax: number;
  ingestAdminMax: number;
};

export type GeminiLimitBound = { min: number; max: number; default: number };

export type GeminiLimitBounds = {
  chatUserMax: GeminiLimitBound;
  chatIpMax: GeminiLimitBound;
  ingestAdminMax: GeminiLimitBound;
};

export async function getRateLimits(): Promise<{
  settings: GeminiRateLimits;
  bounds: GeminiLimitBounds;
}> {
  const res = await apiFetch("/settings/rate-limits");
  if (!res.ok) throw new ApiError((await readError(res)).detail, res.status);
  return res.json();
}

export async function saveRateLimits(
  input: GeminiRateLimits,
): Promise<GeminiRateLimits> {
  const res = await apiFetch("/settings/rate-limits", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const err = await readError(res);
    throw new ApiError(err.detail, res.status, err.fieldErrors);
  }
  const data = await res.json();
  return data.settings as GeminiRateLimits;
}
