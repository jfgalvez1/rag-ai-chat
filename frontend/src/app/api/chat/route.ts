import { requireUser } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";
import { chatRag } from "@/lib/rag";

export const runtime = "nodejs";
export const maxDuration = 60;

type ChatBody = {
  question?: string;
  history?: { role?: string; content?: string }[];
  top_k?: number;
};

export async function POST(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  try {
    const body = (await request.json()) as ChatBody;
    const question = body.question?.trim();
    if (!question) {
      return jsonError("Question is required.", 400);
    }

    const history = (body.history ?? [])
      .filter(
        (m) =>
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string" &&
          m.content.trim(),
      )
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content!.trim(),
      }))
      .slice(-6);

    const topK =
      typeof body.top_k === "number" && body.top_k >= 1 && body.top_k <= 12
        ? body.top_k
        : undefined;

    const result = await chatRag(question, history, topK);
    return jsonOk(result);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Chat failed";
    return jsonError(`Chat failed: ${detail}`, 500);
  }
}
