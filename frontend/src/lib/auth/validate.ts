export const MIN_PASSWORD_LENGTH = 8;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: unknown): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

export function validateEmail(email: string): string | null {
  if (!email) return "Email is required.";
  if (email.length > 254) return "Email is too long.";
  if (!EMAIL_RE.test(email)) return "Enter a valid email address.";
  return null;
}

export function validatePassword(
  password: string,
  minLength = MIN_PASSWORD_LENGTH,
): string | null {
  if (!password) return "Password is required.";
  if (password.length < minLength) {
    return `Password must be at least ${minLength} characters.`;
  }
  if (password.length > 200) return "Password is too long.";
  return null;
}

export type FieldErrors = Partial<{
  email: string;
  password: string;
  role: string;
}>;

export function validateLoginFields(
  email: string,
  password: string,
): FieldErrors | null {
  const fieldErrors: FieldErrors = {};
  const emailError = validateEmail(email);
  const passwordError = validatePassword(password);
  if (emailError) fieldErrors.email = emailError;
  if (passwordError) fieldErrors.password = passwordError;
  return Object.keys(fieldErrors).length ? fieldErrors : null;
}

export function validateRegisterFields(
  email: string,
  password: string,
  role: string,
): FieldErrors | null {
  const fieldErrors: FieldErrors = {};
  const emailError = validateEmail(email);
  const passwordError = validatePassword(password);
  if (emailError) fieldErrors.email = emailError;
  if (passwordError) fieldErrors.password = passwordError;
  if (role !== "admin" && role !== "user") {
    fieldErrors.role = "Role must be admin or user.";
  }
  return Object.keys(fieldErrors).length ? fieldErrors : null;
}
