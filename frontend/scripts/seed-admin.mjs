import { createClient } from "@supabase/supabase-js";
import bcrypt from "bcryptjs";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function loadEnvFile(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(resolve(root, ".env.local"));
loadEnvFile(resolve(root, ".env"));

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = (process.env.AUTH_ADMIN_EMAIL || "admin@example.com")
  .trim()
  .toLowerCase();
const password = process.env.AUTH_ADMIN_PASSWORD || "";

if (!url || !key) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
if (!email.includes("@")) {
  console.error("AUTH_ADMIN_EMAIL must be a valid email.");
  process.exit(1);
}
if (password.length < 8) {
  console.error(
    "Set AUTH_ADMIN_PASSWORD in .env.local (at least 8 characters).",
  );
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: existing, error: lookupError } = await supabase
  .from("app_users")
  .select("id, email, role")
  .eq("email", email)
  .maybeSingle();

if (lookupError) {
  console.error(
    "Could not read app_users. Re-run supabase/schema.sql in the SQL Editor.",
  );
  console.error(lookupError.message);
  process.exit(1);
}

if (existing) {
  console.log(`Admin already exists: ${existing.email} (${existing.role})`);
  process.exit(0);
}

const password_hash = await bcrypt.hash(password, 12);
const { data, error } = await supabase
  .from("app_users")
  .insert({ email, password_hash, role: "admin" })
  .select("id, email, role")
  .single();

if (error) {
  console.error("Failed to create admin:", error.message);
  process.exit(1);
}

console.log(`Created admin ${data.email} (${data.id})`);
console.log("Sign in at /login — change this password after first login.");
