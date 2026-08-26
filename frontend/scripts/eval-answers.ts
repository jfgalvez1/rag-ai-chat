/**
 * Answer quality evaluation — refusal + citations (+ optional faithfulness judge).
 *
 * Usage (from frontend/):
 *   npm run eval:answers
 *   npm run eval:answers -- --judge
 *   npm run eval:answers -- --ids q007,q027 --limit 5
 */
import { resolve } from "node:path";
import goldenSet from "../test-data/golden-set.json";
import {
  checkCitationPresence,
  checkRefusalAccuracy,
} from "../src/lib/eval/checks";
import { judgeFaithfulness } from "../src/lib/eval/judge";
import { pct, printGate, resultsDir, writeJsonReport } from "../src/lib/eval/report";
import { THRESHOLDS } from "../src/lib/eval/thresholds";
import type { AnswerEvalRow, GoldenItem } from "../src/lib/eval/types";
import { chatRag } from "../src/lib/rag";
import { loadEvalEnv, requireEvalEnv } from "./load-env";

function parseArgs(argv: string[]) {
  let ids: Set<string> | null = null;
  let judge = false;
  let limit: number | null = null;
  let failOnThreshold = true;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--ids") {
      ids = new Set(
        (argv[++i] ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      );
    } else if (arg === "--judge") {
      judge = true;
    } else if (arg === "--limit") {
      limit = Math.max(1, Number(argv[++i]) || 1);
    } else if (arg === "--no-fail") {
      failOnThreshold = false;
    }
  }
  return { ids, judge, limit, failOnThreshold };
}

function answerPassed(row: AnswerEvalRow, useJudge: boolean): boolean {
  if (!row.refusalOk) return false;
  if (!row.citationOk) return false;
  if (useJudge && row.faithfulnessOk === false) return false;
  return true;
}

async function main() {
  const frontendRoot = loadEvalEnv();
  requireEvalEnv([
    "GEMINI_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
  ]);

  const { ids, judge, limit, failOnThreshold } = parseArgs(process.argv.slice(2));
  let items = (goldenSet as GoldenItem[]).filter((item) => {
    if (ids && !ids.has(item.id)) return false;
    return true;
  });
  if (limit != null) items = items.slice(0, limit);

  if (!items.length) {
    console.error("No answer items to evaluate.");
    process.exit(1);
  }

  console.log(
    `Evaluating answers for ${items.length} questions` +
      `${judge ? " (with LLM faithfulness judge)" : ""}…\n`,
  );

  const rows: AnswerEvalRow[] = [];

  for (const item of items) {
    process.stdout.write(`  ${item.id}… `);
    try {
      const result = await chatRag(item.question, []);
      const answer = result.answer ?? "";
      const refusalOk = checkRefusalAccuracy(item, answer);
      const citationOk = checkCitationPresence(item, answer);

      let faithfulnessOk: boolean | null = null;
      let faithfulnessReason: string | null = null;
      let inventedClaims: string[] = [];

      if (judge && item.category !== "chitchat") {
        const context = (result.sources ?? [])
          .map(
            (s, i) =>
              `[${i + 1}] ${s.source} (page ${s.page ?? "?"})\n${s.snippet}`,
          )
          .join("\n\n");
        try {
          const verdict = await judgeFaithfulness(item.question, context, answer);
          faithfulnessOk = verdict.faithful;
          faithfulnessReason = verdict.reasoning;
          inventedClaims = verdict.inventedClaims;
        } catch (err) {
          faithfulnessOk = false;
          faithfulnessReason =
            err instanceof Error ? err.message : "Judge failed";
        }
      }

      const row: AnswerEvalRow = {
        id: item.id,
        question: item.question,
        category: item.category,
        shouldRefuse: item.should_refuse,
        answer,
        refusalOk,
        citationOk,
        faithfulnessOk,
        faithfulnessReason,
        inventedClaims,
        sourcesCount: result.sources?.length ?? 0,
        passed: false,
      };
      row.passed = answerPassed(row, judge);
      rows.push(row);

      const flags = [
        refusalOk ? "refusal✓" : "refusal✗",
        citationOk ? "cite✓" : "cite✗",
        judge
          ? faithfulnessOk
            ? "faithful✓"
            : "faithful✗"
          : null,
      ]
        .filter(Boolean)
        .join(" ");
      console.log(row.passed ? `PASS (${flags})` : `FAIL (${flags})`);
    } catch (err) {
      console.log("ERROR");
      console.error(`    ${err instanceof Error ? err.message : err}`);
      rows.push({
        id: item.id,
        question: item.question,
        category: item.category,
        shouldRefuse: item.should_refuse,
        answer: "",
        refusalOk: false,
        citationOk: false,
        faithfulnessOk: judge ? false : null,
        faithfulnessReason: err instanceof Error ? err.message : String(err),
        inventedClaims: [],
        sourcesCount: 0,
        passed: false,
      });
    }
  }

  const refusalItems = rows.filter(
    (r) => r.shouldRefuse || r.category === "out-of-scope",
  );
  // Evaluate refusal accuracy across ALL items (should refuse correctly when needed,
  // and should NOT refuse when answerable).
  const refusalAccuracy =
    rows.filter((r) => r.refusalOk).length / Math.max(rows.length, 1);

  const howToRows = rows.filter((r) => r.category === "how-to" && !r.shouldRefuse);
  const citationRate =
    howToRows.length === 0
      ? 1
      : howToRows.filter((r) => r.citationOk).length / howToRows.length;

  const judged = rows.filter((r) => r.faithfulnessOk !== null);
  const faithfulnessRate =
    judged.length === 0
      ? null
      : judged.filter((r) => r.faithfulnessOk).length / judged.length;

  const passRate = rows.filter((r) => r.passed).length / rows.length;

  console.log("\n=== Answer summary ===");
  console.log(`  Questions: ${rows.length}`);
  console.log(`  Overall pass: ${pct(passRate)}`);
  console.log(`  Refusal accuracy: ${pct(refusalAccuracy)}`);
  console.log(
    `  Citation rate (how-to, n=${howToRows.length}): ${pct(citationRate)}`,
  );
  if (faithfulnessRate != null) {
    console.log(`  Faithfulness: ${pct(faithfulnessRate)}`);
  }
  console.log(
    `  Out-of-scope items checked: ${refusalItems.length}`,
  );

  console.log("\n=== Gates ===");
  const refusalGate = printGate(
    "Refusal accuracy",
    refusalAccuracy,
    THRESHOLDS.refusalAccuracy,
  );
  // Inline [n] citations removed from product answers; skip citation gate.
  const citationGate = true;
  let faithfulnessGate = true;
  if (faithfulnessRate != null) {
    faithfulnessGate = printGate(
      "Faithfulness",
      faithfulnessRate,
      THRESHOLDS.faithfulness,
    );
  }

  const failures = rows.filter((r) => !r.passed);
  if (failures.length) {
    console.log("\n=== Failures ===");
    for (const fail of failures) {
      console.log(`  ${fail.id} [${fail.category}]`);
      console.log(`    Q: ${fail.question}`);
      console.log(
        `    A: ${fail.answer.slice(0, 180)}${fail.answer.length > 180 ? "…" : ""}`,
      );
      if (!fail.refusalOk) console.log("    - refusal check failed");
      if (!fail.citationOk) console.log("    - citation check failed");
      if (fail.faithfulnessOk === false) {
        console.log(`    - faithfulness: ${fail.faithfulnessReason}`);
        if (fail.inventedClaims.length) {
          console.log(`      invented: ${fail.inventedClaims.join("; ")}`);
        }
      }
    }
  }

  const outPath = resolve(resultsDir(frontendRoot), `answers-${Date.now()}.json`);
  writeJsonReport(outPath, {
    generatedAt: new Date().toISOString(),
    judge,
    passRate,
    refusalAccuracy,
    citationRate,
    faithfulnessRate,
    gates: {
      refusal: refusalGate,
      citation: citationGate,
      faithfulness: faithfulnessGate,
    },
    rows,
  });
  console.log(`Wrote ${outPath}`);

  const ok = refusalGate && citationGate && faithfulnessGate;
  if (failOnThreshold && !ok) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
