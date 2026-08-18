import { GoogleGenAI } from "@google/genai";
import {
  CHAT_MODEL,
  EMBED_DIMENSIONS,
  EMBED_MODEL,
  requireServerEnv,
} from "./env";

let ai: GoogleGenAI | null = null;

function getAi(): GoogleGenAI {
  requireServerEnv();
  if (!ai) {
    ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return ai;
}

function l2Normalize(values: number[]): number[] {
  const norm = Math.sqrt(values.reduce((sum, n) => sum + n * n, 0));
  if (!norm) return values;
  return values.map((n) => n / norm);
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (!/429|RESOURCE_EXHAUSTED|quota/i.test(msg) || i === attempts - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 600 * 2 ** i));
    }
  }
  throw last;
}

type EmbedTask = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export async function embedTexts(
  texts: string[],
  taskType: EmbedTask,
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const client = getAi();
  const vectors: number[][] = [];
  const batchSize = 16;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const response = await withRetry(() =>
      client.models.embedContent({
        model: EMBED_MODEL,
        contents: batch,
        config: {
          taskType,
          outputDimensionality: EMBED_DIMENSIONS,
        },
      }),
    );

    const embeddings = response.embeddings ?? [];
    if (embeddings.length !== batch.length) {
      throw new Error("Gemini returned a different number of embeddings than texts.");
    }

    for (const item of embeddings) {
      const values = item.values;
      if (!values?.length) {
        throw new Error("Gemini returned an empty embedding.");
      }
      vectors.push(l2Normalize(Array.from(values)));
    }
  }

  return vectors;
}

export type ChatTurn = { role: "user" | "assistant"; content: string };

export async function generateAnswer(
  prompt: string,
  history: ChatTurn[] = [],
  options?: { temperature?: number },
): Promise<string> {
  const client = getAi();
  const contents = [
    ...history
      .filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim())
      .slice(-6)
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
    { role: "user", parts: [{ text: prompt }] },
  ];

  const response = await withRetry(() =>
    client.models.generateContent({
      model: CHAT_MODEL,
      contents,
      config: { temperature: options?.temperature ?? 0.2 },
    }),
  );

  const text = response.text?.trim();
  if (!text) {
    throw new Error("Gemini returned an empty answer.");
  }
  return text;
}
