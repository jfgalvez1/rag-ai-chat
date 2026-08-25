import { hashPassword } from "./password";
import { countUsers, createUser, findUserByEmail } from "./users";
import { validateEmail, validatePassword } from "./validate";
import type { SessionUser } from "./types";

export const DEFAULT_ADMIN_EMAIL = "admin@example.com";

export function getAdminSeedConfig() {
  const email = (process.env.AUTH_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL)
    .trim()
    .toLowerCase();
  const password = process.env.AUTH_ADMIN_PASSWORD || "";
  return { email, password };
}

export async function seedAdminUser(options?: {
  email?: string;
  password?: string;
  /** If true (default), skip seeding when any user already exists. */
  onlyIfEmpty?: boolean;
}): Promise<{ created: boolean; user?: SessionUser; skipped?: string }> {
  const email = (options?.email || getAdminSeedConfig().email).trim().toLowerCase();
  const password = options?.password || getAdminSeedConfig().password;

  const emailError = validateEmail(email);
  if (emailError) throw new Error(emailError);
  const passwordError = validatePassword(password);
  if (passwordError) {
    throw new Error(
      passwordError + " Set AUTH_ADMIN_PASSWORD in the environment.",
    );
  }

  if (options?.onlyIfEmpty !== false) {
    const existingCount = await countUsers();
    if (existingCount > 0) {
      return { created: false, skipped: "Users already exist." };
    }
  }

  const existing = await findUserByEmail(email);
  if (existing) {
    return { created: false, skipped: `Admin ${email} already exists.` };
  }

  const user = await createUser({
    email,
    password_hash: await hashPassword(password),
    role: "admin",
  });
  return { created: true, user };
}

/** First deploy: create the default admin if the table is empty. */
export async function ensureDefaultAdmin(): Promise<void> {
  if (!process.env.AUTH_ADMIN_PASSWORD) return;
  try {
    await seedAdminUser({ onlyIfEmpty: true });
  } catch (err) {
    console.error("Default admin seed failed:", err);
  }
}
