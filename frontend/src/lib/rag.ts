import { createHash } from "crypto";
import { splitText } from "./chunk";
import { embedTexts, generateAnswer, type ChatTurn } from "./gemini";
import {
  isChitchat,
  isHowToQuestion,
  isOverviewQuestion,
  searchQueries,
} from "./intent";
import { extractPdfPages } from "./pdf";
import {
  clearManualPdfs,
  deleteManualPdf,
  downloadManualPdf,
  manualPdfExists,
  uploadManualPdf,
} from "./storage";
import { getSupabase } from "./supabase";

const SIMILARITY_THRESHOLD = 0.5;
const DISPLAY_MIN_SIMILARITY = 0.58;
/** Cosine-distance equivalent of SIMILARITY_THRESHOLD (keep if distance <= 0.5). */
const DISTANCE_THRESHOLD = 1 - SIMILARITY_THRESHOLD;
const HOW_TO_TOP_K = 8;
const DEFAULT_TOP_K = 4;
const MAX_PROMPT_CHUNKS = 12;
const NO_MATCH_ANSWER =
  "I couldn't find anything in the manuals to answer that specific question.";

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

export type RetrieveHit = {
  text: string;
  source: string;
  page: number | null;
  score: number | null;
};

export class DuplicateDocumentError extends Error {
  readonly code = "DUPLICATE_DOCUMENT" as const;
  readonly existingFilename: string;

  constructor(existingFilename: string) {
    super(
      `This PDF is already indexed as “${existingFilename}”. ` +
        "The same content is not uploaded twice, even under a different file name.",
    );
    this.name = "DuplicateDocumentError";
    this.existingFilename = existingFilename;
  }
}

function contentHash(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

function isSameContentId(id: string, hash: string): boolean {
  return id === hash || id.endsWith(`_${hash}`);
}

async function findDuplicateByContent(
  hash: string,
): Promise<{ id: string; filename: string } | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("documents")
    .select("id, filename");
  if (error) throw new Error(error.message);

  return (
    (data ?? []).find((row) => isSameContentId(row.id, hash)) ?? null
  );
}

export async function listDocuments(): Promise<DocumentInfo[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("documents")
    .select("id, filename, pages")
    .order("filename", { ascending: true });

  if (error) throw new Error(error.message);
  return Promise.all(
    (data ?? []).map(async (row) => ({
      ...row,
      hasPdf: await manualPdfExists(row.id),
    })),
  );
}

async function findDocumentByFilename(filename: string) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("documents")
    .select("id, filename, pages")
    .eq("filename", filename)
    .limit(1);
  if (error) throw new Error(error.message);
  return data?.[0] ?? null;
}

function chunkIndex(id: string) {
  const at = id.lastIndexOf("_c");
  return at === -1 ? 0 : Number(id.slice(at + 2)) || 0;
}

function stitchChunks(parts: string[]): string {
  if (!parts.length) return "";
  let out = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const next = parts[i];
    let overlap = 0;
    const max = Math.min(out.length, next.length, 160);
    for (let n = max; n >= 20; n--) {
      if (out.endsWith(next.slice(0, n))) {
        overlap = n;
        break;
      }
    }
    out += next.slice(overlap);
  }
  return out;
}

export async function getDocumentPage(
  filename: string,
  page: number,
): Promise<DocumentPageView | null> {
  const doc = await findDocumentByFilename(filename);
  if (!doc) return null;

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("chunks")
    .select("id, content")
    .eq("doc_id", doc.id)
    .eq("page", page);
  if (error) throw new Error(error.message);

  const parts = [...(data ?? [])]
    .sort((a, b) => chunkIndex(a.id) - chunkIndex(b.id))
    .map((row) => row.content);

  return {
    filename: doc.filename,
    page,
    pages: doc.pages,
    text: stitchChunks(parts),
    hasPdf: await manualPdfExists(doc.id),
  };
}

export async function getManualPdf(filename: string) {
  const doc = await findDocumentByFilename(filename);
  if (!doc) return null;
  const bytes = await downloadManualPdf(doc.id);
  if (!bytes) return null;
  return { filename: doc.filename, bytes };
}

export async function attachManualFile(filename: string, content: Buffer) {
  const doc = await findDocumentByFilename(filename);
  if (!doc) {
    throw new Error("That manual is not in the index.");
  }

  const hash = contentHash(content);
  if (!isSameContentId(doc.id, hash)) {
    throw new Error(
      "This file does not match the indexed manual. Choose the original PDF.",
    );
  }

  await uploadManualPdf(doc.id, content);
  return { filename: doc.filename, stored: true };
}

export async function ingestPdf(filename: string, content: Buffer) {
  const docId = contentHash(content);
  const duplicate = await findDuplicateByContent(docId);
  if (duplicate) {
    const attached = await attachManualFile(duplicate.filename, content);
    return {
      filename: attached.filename,
      doc_id: duplicate.id,
      pages: 0,
      chunks: 0,
      stored: true,
      attached: true,
    };
  }

  const pages = await extractPdfPages(new Uint8Array(content));
  if (pages.length === 0) {
    throw new Error("No extractable text found in this PDF.");
  }

  const records: { id: string; content: string; page: number }[] = [];

  for (const page of pages) {
    const chunks = splitText(page.text);
    chunks.forEach((chunk, idx) => {
      records.push({
        id: `${docId}_p${page.page}_c${idx}`,
        content: chunk,
        page: page.page,
      });
    });
  }

  const embeddings = await embedTexts(
    records.map((r) => r.content),
    "RETRIEVAL_DOCUMENT",
  );

  const supabase = getSupabase();
  const { error: docError } = await supabase.from("documents").insert({
    id: docId,
    filename,
    pages: pages.length,
  });
  if (docError) {
    if (/duplicate key|unique constraint/i.test(docError.message)) {
      const again = await findDuplicateByContent(docId);
      if (again) {
        const attached = await attachManualFile(again.filename, content);
        return {
          filename: attached.filename,
          doc_id: again.id,
          pages: 0,
          chunks: 0,
          stored: true,
          attached: true,
        };
      }
      throw new DuplicateDocumentError(filename);
    }
    throw new Error(docError.message);
  }

  const rows = records.map((record, i) => ({
    id: record.id,
    doc_id: docId,
    content: record.content,
    page: record.page,
    embedding: embeddings[i],
  }));

  const insertBatch = 80;
  try {
    for (let i = 0; i < rows.length; i += insertBatch) {
      const { error } = await supabase
        .from("chunks")
        .insert(rows.slice(i, i + insertBatch));
      if (error) throw new Error(error.message);
    }
    await uploadManualPdf(docId, content);
  } catch (err) {
    await supabase.from("documents").delete().eq("id", docId);
    await deleteManualPdf(docId);
    throw err;
  }

  return {
    filename,
    doc_id: docId,
    pages: pages.length,
    chunks: records.length,
    stored: true,
  };
}

type MatchRow = {
  content: string;
  filename: string;
  page: number | null;
  similarity: number | null;
};

function toHit(row: MatchRow): RetrieveHit {
  return {
    text: row.content,
    source: row.filename,
    page: row.page,
    score:
      row.similarity == null ? null : Math.round(row.similarity * 10000) / 10000,
  };
}

function hitKey(hit: RetrieveHit): string {
  return `${hit.source}::${hit.page ?? ""}::${hit.text.slice(0, 120)}`;
}

function filenameFromJoin(documents: unknown): string | null {
  if (!documents) return null;
  if (Array.isArray(documents)) {
    const first = documents[0] as { filename?: string } | undefined;
    return first?.filename ?? null;
  }
  if (typeof documents === "object" && "filename" in documents) {
    return String((documents as { filename: string }).filename);
  }
  return null;
}

/**
 * match_chunks returns cosine similarity: `1 - (embedding <=> query)`.
 * Equivalent bouncer if a score were cosine distance: distance <= DISTANCE_THRESHOLD (0.5).
 */
function passesSimilarityThreshold(score: number | null): boolean {
  if (score == null) return false;
  const similarity = score;
  const distance = 1 - similarity;
  return similarity >= SIMILARITY_THRESHOLD && distance <= DISTANCE_THRESHOLD;
}

function filterBySimilarity(hits: RetrieveHit[]): RetrieveHit[] {
  return hits.filter((hit) => passesSimilarityThreshold(hit.score));
}

function toSourceHit(hit: RetrieveHit): SourceHit {
  return {
    source: hit.source,
    page: hit.page,
    score: hit.score,
    snippet: hit.text.length > 240 ? `${hit.text.slice(0, 240)}…` : hit.text,
  };
}

function sourcesForAnswer(hits: RetrieveHit[]): SourceHit[] {
  const selected = hits.filter(
    (hit) => hit.score == null || hit.score >= DISPLAY_MIN_SIMILARITY,
  );
  const pool = selected.length ? selected : hits;

  const seen = new Set<string>();
  const sources: SourceHit[] = [];
  for (const hit of pool) {
    const key = `${hit.source}::${hit.page ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push(toSourceHit(hit));
  }
  return sources;
}

function orderByManual(hits: RetrieveHit[]): RetrieveHit[] {
  return [...hits].sort((a, b) => {
    const src = a.source.localeCompare(b.source);
    if (src) return src;
    return (a.page ?? 0) - (b.page ?? 0);
  });
}

async function matchQuery(
  queryEmbedding: number[],
  matchCount: number,
): Promise<RetrieveHit[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("match_chunks", {
    query_embedding: queryEmbedding,
    match_count: matchCount,
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as MatchRow[]).map(toHit);
}

async function expandWithNeighbors(
  hits: RetrieveHit[],
  maxChunks: number,
): Promise<RetrieveHit[]> {
  const pages = hits
    .map((hit) => hit.page)
    .filter((page): page is number => typeof page === "number" && page >= 1);
  if (!hits.length || pages.length === 0) {
    return orderByManual(hits).slice(0, maxChunks);
  }

  const neighborPages = [
    ...new Set(pages.flatMap((page) => [page - 1, page, page + 1].filter((n) => n >= 1))),
  ];
  const wanted = new Set(
    hits.flatMap((hit) => {
      if (hit.page == null) return [];
      return [hit.page - 1, hit.page, hit.page + 1]
        .filter((page) => page >= 1)
        .map((page) => `${hit.source}::${page}`);
    }),
  );

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("chunks")
    .select("content, page, documents!inner(filename)")
    .in("page", neighborPages);

  const merged = new Map<string, RetrieveHit>();
  for (const hit of hits) merged.set(hitKey(hit), hit);

  if (!error && data) {
    for (const row of data as {
      content: string;
      page: number | null;
      documents: unknown;
    }[]) {
      const filename = filenameFromJoin(row.documents);
      if (!filename || !wanted.has(`${filename}::${row.page ?? ""}`)) continue;
      const extra: RetrieveHit = {
        text: row.content,
        source: filename,
        page: row.page,
        score: null,
      };
      const key = hitKey(extra);
      if (!merged.has(key)) merged.set(key, extra);
    }
  }

  const originalKeys = new Set(hits.map(hitKey));
  const samePage = new Set(hits.map((hit) => `${hit.source}::${hit.page}`));
  const nextPage = new Set(
    hits
      .filter((hit) => hit.page != null)
      .map((hit) => `${hit.source}::${(hit.page as number) + 1}`),
  );
  const extras = [...merged.values()].filter((hit) => !originalKeys.has(hitKey(hit)));
  extras.sort((a, b) => {
    const rank = (hit: RetrieveHit) => {
      const key = `${hit.source}::${hit.page}`;
      if (samePage.has(key)) return 0;
      if (nextPage.has(key)) return 1;
      return 2;
    };
    const delta = rank(a) - rank(b);
    if (delta) return delta;
    return (a.page ?? 0) - (b.page ?? 0);
  });

  const room = Math.max(0, maxChunks - hits.length);
  return orderByManual([...hits, ...extras.slice(0, room)]);
}

export async function retrieve(
  query: string,
  topK = DEFAULT_TOP_K,
  extraQueries: string[] = [],
): Promise<RetrieveHit[]> {
  const supabase = getSupabase();
  const { count, error: countError } = await supabase
    .from("chunks")
    .select("id", { count: "exact", head: true });
  if (countError) throw new Error(countError.message);
  if (!count) return [];

  const queries = [...new Set([query, ...extraQueries].map((q) => q.trim()).filter(Boolean))];
  const embeddings = await embedTexts(queries, "RETRIEVAL_QUERY");
  const perQuery = Math.min(topK + 2, 12);
  const sets = await Promise.all(
    embeddings.map((embedding) => matchQuery(embedding, perQuery)),
  );

  const merged = new Map<string, RetrieveHit>();
  for (const hit of sets.flat()) {
    const key = hitKey(hit);
    const prev = merged.get(key);
    if (!prev || (hit.score ?? 0) > (prev.score ?? 0)) merged.set(key, hit);
  }

  const ranked = [...merged.values()].sort(
    (a, b) => (b.score ?? 0) - (a.score ?? 0),
  );
  return filterBySimilarity(ranked.slice(0, topK));
}

export function buildPrompt(
  question: string,
  hits: RetrieveHit[],
  howTo = false,
): string {
  if (!hits.length) {
    return (
      "You are a training assistant. No manuals are indexed yet, " +
      "or nothing relevant was found. Tell the user to upload manuals " +
      "or rephrase the question.\n\n" +
      `Question: ${question}`
    );
  }

  const context = hits
    .map(
      (hit, i) =>
        `Excerpt ${i + 1} — Source: ${hit.source} (page ${hit.page ?? "?"})\n${hit.text}`,
    )
    .join("\n\n");

  const format = howTo
    ? [
        "The user asked a how-to / procedure question. Format the answer so they can follow it:",
        "- Start with one sentence describing the task.",
        "- If the excerpts mention tools, warnings, or prerequisites, put them under a heading: Before you start",
        "- Then a heading: Steps",
        "- Numbered steps (1. 2. 3.) in the same order as the manual. One action per step.",
        "- If a later step is missing from the excerpts, say so. Do not invent steps.",
        "- Add If it doesn't work only when the excerpts include troubleshooting.",
        "- Do NOT put citation markers like [1] or [2] in the answer. Sources are shown separately by the app.",
      ].join("\n")
    : [
        "Write a clear, concise answer. Use short paragraphs or a list when that is easier to follow.",
        "If the user asked to explain, describe, or summarize a topic, synthesize an overview from the relevant excerpts.",
        "- Do NOT put citation markers like [1] or [2] in the answer. Sources are shown separately by the app.",
      ].join("\n");

  return (
    "You are a helpful training assistant. Use ONLY the provided manual excerpts. " +
    "Do not invent procedures, names, or facts that are not in the excerpts.\n\n" +
    "If the excerpts discuss the topic — even as fragments, headings, or related steps — " +
    "synthesize a clear answer from them. Questions like \"explain\", \"tell me about\", " +
    "or \"what is\" should be answered by summarizing the relevant excerpts. You do not " +
    "need a complete dedicated section that matches the question wording.\n\n" +
    "Say you do not find it in the uploaded manuals ONLY when the excerpts are about a " +
    "different topic and do not help with the question. If coverage is partial, answer " +
    "with what is there and briefly note what the excerpts do not cover.\n\n" +
    `${format}\n\n` +
    `Manual excerpts:\n${context}\n\n` +
    `Question: ${question}\n\n` +
    "Answer:"
  );
}

export async function chatRag(
  question: string,
  history: ChatTurn[] = [],
  topK?: number,
) {
  if (isChitchat(question)) {
    const prompt =
      "You are a helpful training assistant for uploaded user manuals.\n" +
      "The user sent a greeting or small-talk, not a question about the manuals.\n" +
      "Reply briefly and warmly. Invite them to ask about a procedure, setting, or concept.\n" +
      "Do not invent procedures and do not cite sources.\n\n" +
      `Message: ${question}`;
    const answer = await generateAnswer(prompt, history, { temperature: 0.4 });
    return { answer, sources: [] as SourceHit[] };
  }

  const queries = searchQueries(question, history);
  const howTo = isHowToQuestion(question) || queries.some(isHowToQuestion);
  const overview = isOverviewQuestion(question) || queries.some(isOverviewQuestion);
  const k = topK ?? (howTo ? HOW_TO_TOP_K : DEFAULT_TOP_K);
  const [primary, ...extra] = queries;
  const retrieved = await retrieve(primary ?? question, k, extra);
  const filtered = filterBySimilarity(retrieved);

  if (!filtered.length) {
    return { answer: NO_MATCH_ANSWER, sources: [] as SourceHit[] };
  }

  const hits =
    howTo || overview
      ? await expandWithNeighbors(filtered, MAX_PROMPT_CHUNKS)
      : filtered;

  const prompt = buildPrompt(question, hits, howTo);
  const answer = await generateAnswer(prompt, history, {
    temperature: howTo ? 0.1 : 0.2,
  });

  return { answer, sources: sourcesForAnswer(hits) };
}

export async function clearIndex() {
  const supabase = getSupabase();
  const { error } = await supabase.from("documents").delete().neq("id", "");
  if (error) throw new Error(error.message);
  await clearManualPdfs();
  return { cleared: true };
}
