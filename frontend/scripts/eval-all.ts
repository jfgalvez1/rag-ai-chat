/**
 * Run retrieval + answer evals (CI entrypoint).
 *
 * Usage: npm run eval
 *        npm run eval -- --judge
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const extra = process.argv.slice(2);
const sharedFlags = extra.filter((a) => a === "--no-fail");
const answerFlags = [
  ...sharedFlags,
  ...(extra.includes("--judge") ? ["--judge"] : []),
];

function run(script: string, args: string[] = []) {
  const result = spawnSync(
    "npx",
    ["tsx", `--tsconfig`, resolve(frontendRoot, "tsconfig.json"), script, ...args],
    {
      cwd: frontendRoot,
      stdio: "inherit",
      shell: true,
      env: process.env,
    },
  );
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log(">>> validate golden set");
run(resolve(frontendRoot, "scripts/eval-validate.ts"));

console.log("\n>>> retrieval eval");
run(resolve(frontendRoot, "scripts/eval-retrieval.ts"), sharedFlags);

console.log("\n>>> answer eval");
run(resolve(frontendRoot, "scripts/eval-answers.ts"), answerFlags);

console.log("\nAll eval suites finished.");
