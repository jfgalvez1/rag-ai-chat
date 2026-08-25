import { getSupabase } from "@/lib/supabase";
import type { AppUser, DirectoryUser, Role, SessionUser } from "./types";
import { isRole } from "./types";

function throwDbError(error: { message: string }): never {
  if (/app_users|schema cache/i.test(error.message)) {
    throw new Error(
      "Auth tables are missing. Re-run supabase/schema.sql in the SQL Editor.",
    );
  }
  throw new Error(error.message);
}

function asAppUser(row: Record<string, unknown>): AppUser | null {
  if (
    typeof row.id !== "string" ||
    typeof row.email !== "string" ||
    typeof row.password_hash !== "string" ||
    !isRole(row.role) ||
    typeof row.created_at !== "string"
  ) {
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    password_hash: row.password_hash,
    role: row.role,
    created_at: row.created_at,
  };
}

export function toSessionUser(user: AppUser): SessionUser {
  return { id: user.id, email: user.email, role: user.role };
}

function asDirectoryUser(row: Record<string, unknown>): DirectoryUser | null {
  if (
    typeof row.id !== "string" ||
    typeof row.email !== "string" ||
    !isRole(row.role) ||
    typeof row.created_at !== "string"
  ) {
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    created_at: row.created_at,
  };
}

export async function countUsers(): Promise<number> {
  const { count, error } = await getSupabase()
    .from("app_users")
    .select("id", { count: "exact", head: true });
  if (error) throwDbError(error);
  return count ?? 0;
}

export async function findUserByEmail(email: string): Promise<AppUser | null> {
  const { data, error } = await getSupabase()
    .from("app_users")
    .select("id, email, password_hash, role, created_at")
    .eq("email", email)
    .maybeSingle();
  if (error) throwDbError(error);
  return data ? asAppUser(data as Record<string, unknown>) : null;
}

export async function createUser(input: {
  email: string;
  password_hash: string;
  role: Role;
}): Promise<SessionUser> {
  const { data, error } = await getSupabase()
    .from("app_users")
    .insert({
      email: input.email,
      password_hash: input.password_hash,
      role: input.role,
    })
    .select("id, email, role")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new Error("An account with this email already exists.");
    }
    throwDbError(error);
  }

  return {
    id: data.id as string,
    email: data.email as string,
    role: data.role as Role,
  };
}

export async function listUsers(): Promise<DirectoryUser[]> {
  const { data, error } = await getSupabase()
    .from("app_users")
    .select("id, email, role, created_at")
    .order("email", { ascending: true });
  if (error) throwDbError(error);
  return (data ?? [])
    .map((row) => asDirectoryUser(row as Record<string, unknown>))
    .filter((row): row is DirectoryUser => row !== null);
}

export async function findUserById(id: string): Promise<DirectoryUser | null> {
  const { data, error } = await getSupabase()
    .from("app_users")
    .select("id, email, role, created_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throwDbError(error);
  return data ? asDirectoryUser(data as Record<string, unknown>) : null;
}

export async function countAdmins(): Promise<number> {
  const { count, error } = await getSupabase()
    .from("app_users")
    .select("id", { count: "exact", head: true })
    .eq("role", "admin");
  if (error) throwDbError(error);
  return count ?? 0;
}

export async function updateUserRole(
  id: string,
  role: Role,
): Promise<DirectoryUser> {
  const existing = await findUserById(id);
  if (!existing) {
    throw new Error("User not found.");
  }
  if (existing.role === "admin" && role === "user") {
    const admins = await countAdmins();
    if (admins <= 1) {
      throw new Error("Cannot demote the last admin.");
    }
  }
  if (existing.role === role) return existing;

  const { data, error } = await getSupabase()
    .from("app_users")
    .update({ role })
    .eq("id", id)
    .select("id, email, role, created_at")
    .single();
  if (error) throwDbError(error);

  const updated = asDirectoryUser(data as Record<string, unknown>);
  if (!updated) throw new Error("Could not update the user.");
  return updated;
}
