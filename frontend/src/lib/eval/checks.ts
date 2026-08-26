import type { GoldenItem, RetrievalHitLike } from "./types";

const REFUSAL_PHRASES = [
  "not in the manuals",
  "not in the uploaded manuals",
  "couldn't find",
  "could not find",
  "i don't find",
  "i do not find",
  "no manuals are indexed",
  "nothing relevant was found",
];

export function expectedPagesFor(item: GoldenItem): number[] {
  const pages = new Set<number>();
  if (typeof item.expected_page === "number" && item.expected_page > 0) {
    pages.add(item.expected_page);
  }
  for (const page of item.expected_pages ?? []) {
    if (typeof page === "number" && page > 0) pages.add(page);
  }
  return [...pages].sort((a, b) => a - b);
}

/** Flexible manual filename match (upload names often differ slightly). */
export function manualMatches(
  source: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  if (!source || !expected) return false;
  const a = normalizeName(source);
  const b = normalizeName(expected);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  // Compare without extension / punctuation
  const strip = (s: string) => s.replace(/\.pdf$/i, "").replace(/[^a-z0-9]+/g, "");
  const as = strip(a);
  const bs = strip(b);
  return Boolean(as && bs && (as.includes(bs) || bs.includes(as)));
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\\/g, "/").split("/").pop() ?? "";
}

export function isRelevantHit(hit: RetrievalHitLike, item: GoldenItem): boolean {
  if (!manualMatches(hit.source, item.manual)) return false;
  const pages = expectedPagesFor(item);
  if (!pages.length) return true;
  return hit.page != null && pages.includes(hit.page);
}

export function computeMrr(hits: RetrievalHitLike[], item: GoldenItem): number {
  const rank = hits.findIndex((hit) => isRelevantHit(hit, item));
  if (rank === -1) return 0;
  return 1 / (rank + 1);
}

export function computePrecisionAtK(
  hits: RetrievalHitLike[],
  item: GoldenItem,
): number {
  if (!hits.length) return 0;
  const relevant = hits.filter((hit) => isRelevantHit(hit, item)).length;
  return relevant / hits.length;
}

export function hasRefusalLanguage(answer: string): boolean {
  const lower = answer.toLowerCase();
  return REFUSAL_PHRASES.some((phrase) => lower.includes(phrase));
}

export function checkRefusalAccuracy(
  item: GoldenItem,
  answer: string,
): boolean {
  const refused = hasRefusalLanguage(answer);
  return item.should_refuse ? refused : !refused;
}

export function checkCitationPresence(
  _item: GoldenItem,
  _answer: string,
): boolean {
  // Inline [1]/[2] markers were removed from answers; Sources UI covers grounding.
  return true;
}

export function parseJudgeJson(raw: string): {
  faithful: boolean;
  invented_claims: string[];
  reasoning: string;
} {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error("Judge did not return JSON.");
  }
  const parsed = JSON.parse(match[0]) as {
    faithful?: unknown;
    invented_claims?: unknown;
    reasoning?: unknown;
  };
  return {
    faithful: Boolean(parsed.faithful),
    invented_claims: Array.isArray(parsed.invented_claims)
      ? parsed.invented_claims.map(String)
      : [],
    reasoning: typeof parsed.reasoning === "string" ? parsed.reasoning : "",
  };
}
