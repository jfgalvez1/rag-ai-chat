import { createHash } from "crypto";
import { splitText } from "./chunk";
import { embedTexts, generateAnswer, type ChatTurn } from "./gemini";
import { extractPdfPages } from "./pdf";
import { getSupabase } from "./supabase";

export type DocumentInfo = {
  filename: string;
  pages?: number | null;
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

function fileId(filename: string, content: Buffer): string {
  const digest = createHash("sha256").update(content).digest("hex").slice(0, 16);
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `${safe}_${digest}`;
}

export async function listDocuments(): Promise<DocumentInfo[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("documents")
    .select("filename, pages")
    .order("filename", { ascending: true });

  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function ingestPdf(filename: string, content: Buffer) {
  const pages = await extractPdfPages(new Uint8Array(content));
  if (pages.length === 0) {
    throw new Error("No extractable text found in this PDF.");
  }

  const docId = fileId(filename, content);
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
  const { error: deleteError } = await supabase
    .from("documents")
    .delete()
    .eq("id", docId);
  if (deleteError) throw new Error(deleteError.message);

  const { error: docError } = await supabase.from("documents").insert({
    id: docId,
    filename,
    pages: pages.length,
  });
  if (docError) throw new Error(docError.message);

  const rows = records.map((record, i) => ({
    id: record.id,
    doc_id: docId,
    content: record.content,
    page: record.page,
    embedding: embeddings[i],
  }));

  const insertBatch = 80;
  for (let i = 0; i < rows.length; i += insertBatch) {
    const { error } = await supabase
      .from("chunks")
      .insert(rows.slice(i, i + insertBatch));
    if (error) throw new Error(error.message);
  }

  return {
    filename,
    doc_id: docId,
    pages: pages.length,
    chunks: records.length,
  };
}

export async function retrieve(
  query: string,
  topK = 4,
): Promise<RetrieveHit[]> {
  const supabase = getSupabase();
  const { count, error: countError } = await supabase
    .from("chunks")
    .select("id", { count: "exact", head: true });
  if (countError) throw new Error(countError.message);
  if (!count) return [];

  const [queryEmbedding] = await embedTexts([query], "RETRIEVAL_QUERY");
  const { data, error } = await supabase.rpc("match_chunks", {
    query_embedding: queryEmbedding,
    match_count: topK,
  });

  if (error) throw new Error(error.message);

  return (data ?? []).map(
    (row: {
      content: string;
      filename: string;
      page: number | null;
      similarity: number | null;
    }) => ({
      text: row.content,
      source: row.filename,
      page: row.page,
      score:
        row.similarity == null ? null : Math.round(row.similarity * 10000) / 10000,
    }),
  );
}

export function buildPrompt(question: string, hits: RetrieveHit[]): string {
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
        `[${i + 1}] Source: ${hit.source} (page ${hit.page ?? "?"})\n${hit.text}`,
    )
    .join("\n\n");

  return (
    "You are a helpful training assistant. Answer ONLY using the provided " +
    "manual excerpts. If the answer is not in the excerpts, say you do not " +
    "find it in the uploaded manuals. Cite sources like [1], [2] when useful.\n\n" +
    `Manual excerpts:\n${context}\n\n` +
    `Question: ${question}\n\n` +
    "Answer:"
  );
}

export async function chatRag(
  question: string,
  history: ChatTurn[] = [],
  topK = 4,
) {
  const hits = await retrieve(question, topK);
  const prompt = buildPrompt(question, hits);
  const answer = await generateAnswer(prompt, history);

  const sources: SourceHit[] = hits.map((h) => ({
    source: h.source,
    page: h.page,
    score: h.score,
    snippet: h.text.length > 240 ? `${h.text.slice(0, 240)}…` : h.text,
  }));

  return { answer, sources };
}

export async function clearIndex() {
  const supabase = getSupabase();
  const { error } = await supabase.from("documents").delete().neq("id", "");
  if (error) throw new Error(error.message);
  return { cleared: true };
}
