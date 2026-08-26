/**
 * Validate golden-set.json schema without calling Gemini/Supabase.
 *
 * Usage: npm run eval:validate
 */
import goldenSet from "../test-data/golden-set.json";
import { expectedPagesFor } from "../src/lib/eval/checks";
import type { EvalCategory, GoldenItem } from "../src/lib/eval/types";

const CATEGORIES = new Set<EvalCategory>([
  "how-to",
  "lookup",
  "troubleshooting",
  "multi-hop",
  "chitchat",
  "out-of-scope",
]);

function main() {
  const items = goldenSet as GoldenItem[];
  const errors: string[] = [];
  const ids = new Set<string>();

  if (!Array.isArray(items) || items.length < 10) {
    errors.push(`Expected at least 10 golden items, got ${items?.length ?? 0}`);
  }

  for (const item of items ?? []) {
    if (!item?.id) {
      errors.push("Item missing id");
      continue;
    }
    if (ids.has(item.id)) errors.push(`Duplicate id: ${item.id}`);
    ids.add(item.id);

    if (!item.question?.trim()) errors.push(`${item.id}: empty question`);
    if (!CATEGORIES.has(item.category)) {
      errors.push(`${item.id}: invalid category ${item.category}`);
    }
    if (typeof item.should_refuse !== "boolean") {
      errors.push(`${item.id}: should_refuse must be boolean`);
    }

    if (item.should_refuse) {
      if (item.manual) {
        errors.push(`${item.id}: should_refuse items should have manual=null`);
      }
    } else if (item.category !== "chitchat") {
      if (!item.manual) {
        errors.push(`${item.id}: answerable items need a manual filename`);
      }
      if (!expectedPagesFor(item).length) {
        errors.push(`${item.id}: answerable items need expected_page(s)`);
      }
    }
  }

  const byCategory = Object.fromEntries(
    [...CATEGORIES].map((c) => [
      c,
      items.filter((i) => i.category === c).length,
    ]),
  );
  const refuseCount = items.filter((i) => i.should_refuse).length;

  console.log("=== Golden set validation ===");
  console.log(`  Items: ${items.length}`);
  console.log(`  Should-refuse: ${refuseCount}`);
  console.log("  By category:", byCategory);

  if (errors.length) {
    console.error("\nValidation errors:");
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log("\nOK — golden set schema is valid.");
}

main();
