/**
 * Retrieval evaluation — Hit@K, MRR, Precision@K against the golden set.
 *
 * Usage (from frontend/):
 *   npm run eval:retrieval
 *   npm run eval:retrieval -- --top-k 8
 *   npm run eval:retrieval -- --ids q001,q007
 */
import { resolve } from "node:path";
import { appendFileSync } from "node:fs";
import goldenSet from "../test-data/golden-set.json";
import {
  computeMrr,
  computePrecisionAtK,
  expectedPagesFor,
  isRelevantHit,
} from "../src/lib/eval/checks";
import { mean, pct, printGate, resultsDir, writeJsonReport } from "../src/lib/eval/report";
import { THRESHOLDS } from "../src/lib/eval/thresholds";
import type { GoldenItem, RetrievalEvalRow } from "../src/lib/eval/types";
import { retrieve } from "../src/lib/rag";
import { loadEvalEnv, requireEvalEnv } from "./load-env";

function parseArgs(argv: string[]) {
  let topK: number = THRESHOLDS.defaultTopK;
  let ids: Set<string> | null = null;
  let failOnThreshold = true;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--top-k") {
      topK = Math.max(1, Number(argv[++i]) || THRESHOLDS.defaultTopK);
    } else if (arg === "--ids") {
      ids = new Set(
        (argv[++i] ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      );
    } else if (arg === "--no-fail") {
      failOnThreshold = false;
    }
  }
  return { topK, ids, failOnThreshold };
}

async function main() {
  const frontendRoot = loadEvalEnv();
  requireEvalEnv([
    "GEMINI_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
  ]);

  const { topK, ids, failOnThreshold } = parseArgs(process.argv.slice(2));
  const items = (goldenSet as GoldenItem[]).filter((item) => {
    if (item.should_refuse) return false;
    if (item.category === "chitchat") return false;
    if (ids && !ids.has(item.id)) return false;
    return Boolean(item.manual && expectedPagesFor(item).length);
  });

  if (!items.length) {
    console.error("No retrieval items to evaluate.");
    process.exit(1);
  }

  console.log(`Evaluating retrieval for ${items.length} questions (top_k=${topK})…\n`);

  const rows: RetrievalEvalRow[] = [];
  for (const item of items) {
    process.stdout.write(`  ${item.id}… `);
    try {
      const hits = await retrieve(item.question, topK);
      const hit = hits.some((h) => isRelevantHit(h, item));
      const row: RetrievalEvalRow = {
        id: item.id,
        question: item.question,
        hit,
        mrr: computeMrr(hits, item),
        precisionAtK: computePrecisionAtK(hits, item),
        topScore: hits[0]?.score ?? null,
        topSource: hits[0]?.source ?? null,
        topPage: hits[0]?.page ?? null,
        expectedPages: expectedPagesFor(item),
        retrieved: hits.map((h) => ({
          source: h.source,
          page: h.page,
          score: h.score,
        })),
      };
      rows.push(row);
      console.log(hit ? "HIT" : "MISS");
    } catch (err) {
      console.log("ERROR");
      console.error(`    ${err instanceof Error ? err.message : err}`);
      rows.push({
        id: item.id,
        question: item.question,
        hit: false,
        mrr: 0,
        precisionAtK: 0,
        topScore: null,
        topSource: null,
        topPage: null,
        expectedPages: expectedPagesFor(item),
        retrieved: [],
      });
    }
  }

  const hitRate = rows.filter((r) => r.hit).length / rows.length;
  const mrr = mean(rows.map((r) => r.mrr));
  const precision = mean(rows.map((r) => r.precisionAtK));
  const avgTopScore = mean(
    rows.map((r) => r.topScore).filter((n): n is number => n != null),
  );

  console.log("\n=== Retrieval summary ===");
  console.log(`  Questions: ${rows.length}`);
  console.log(`  Hit@${topK}: ${pct(hitRate)}`);
  console.log(`  MRR: ${mrr.toFixed(3)}`);
  console.log(`  Precision@${topK}: ${pct(precision)}`);
  console.log(`  Avg top similarity: ${avgTopScore.toFixed(4)}`);

  console.log("\n=== Gates ===");
  const threshold =
    topK >= 8 ? THRESHOLDS.hitAt8 : THRESHOLDS.hitAtK;
  const gateOk = printGate(`Hit@${topK}`, hitRate, threshold);

  const misses = rows.filter((r) => !r.hit);
  if (misses.length) {
    console.log("\n=== Misses ===");
    for (const miss of misses) {
      console.log(
        `  ${miss.id}: expected pages [${miss.expectedPages.join(", ")}]` +
          ` → got ${
            miss.retrieved
              .map((h) => `${h.source} p${h.page} (${h.score})`)
              .join("; ") || "(none)"
          }`,
      );
    }

    const stamp = new Date().toISOString().slice(0, 10);
    const failureLog = resolve(
      frontendRoot,
      "test-data",
      "retrieval-failures.md",
    );
    const block =
      `\n### ${stamp} — Hit@${topK} = ${pct(hitRate)}\n\n` +
      misses
        .map(
          (m) =>
            `- ${m.id}: expected [${m.expectedPages.join(", ")}] / got ` +
            `${
              m.retrieved.map((h) => `p${h.page}`).join(", ") || "none"
            }\n` +
            `  - Cause: (annotation error | chunk split | phrasing | embedding miss)\n` +
            `  - Next: …\n`,
        )
        .join("") +
      "\n";
    appendFileSync(failureLog, block, "utf8");
    console.log(`\nAppended misses to test-data/retrieval-failures.md`);
  }

  const outPath = resolve(resultsDir(frontendRoot), `retrieval-${Date.now()}.json`);
  writeJsonReport(outPath, {
    generatedAt: new Date().toISOString(),
    topK,
    hitRate,
    mrr,
    precision,
    avgTopScore,
    threshold,
    gateOk,
    rows,
  });
  console.log(`Wrote ${outPath}`);

  if (failOnThreshold && !gateOk) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
