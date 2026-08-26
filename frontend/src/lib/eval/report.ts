import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function pct(n: number): string {
  if (!Number.isFinite(n)) return "n/a";
  return `${(n * 100).toFixed(1)}%`;
}

export function mean(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function writeJsonReport(filePath: string, data: unknown) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export function resultsDir(frontendRoot: string): string {
  return resolve(frontendRoot, "test-data", "results");
}

export function printGate(
  label: string,
  actual: number,
  threshold: number,
  higherIsBetter = true,
): boolean {
  const ok = higherIsBetter ? actual >= threshold : actual <= threshold;
  const mark = ok ? "PASS" : "FAIL";
  console.log(
    `  [${mark}] ${label}: ${pct(actual)} (threshold ${pct(threshold)})`,
  );
  return ok;
}
