export type Role = "admin" | "user";

export type SessionUser = {
  id: string;
  email: string;
  role: Role;
};

export type AppUser = SessionUser & {
  password_hash: string;
  created_at: string;
};

export type DirectoryUser = {
  id: string;
  email: string;
  role: Role;
  created_at: string;
};

export function isRole(value: unknown): value is Role {
  return value === "admin" || value === "user";
}
