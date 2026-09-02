"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { ApiError, registerUser, type Role } from "@/lib/api";
import {
  normalizeEmail,
  validateRegisterFields,
  type FieldErrors,
} from "@/lib/auth/validate";

export default function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("user");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const normalized = normalizeEmail(email);
    const errors = validateRegisterFields(normalized, password, role);
    if (errors) {
      setFieldErrors(errors);
      setFormError(null);
      setSuccess(null);
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const user = await registerUser({
        email: normalized,
        password,
        role,
      });
      setSuccess(`Created ${user.email} as ${user.role}.`);
      setEmail("");
      setPassword("");
      setRole("user");
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setFormError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not create the user.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <p className="brand">Manual Mentor</p>
        <h1>Register a user</h1>
        <p className="hint">
          Only administrators can create accounts. New users cannot sign up on
          their own.
        </p>

        {formError && (
          <p className="error auth-banner" role="alert">
            {formError}
          </p>
        )}
        {success && (
          <p className="notice auth-banner" role="status">
            {success}
          </p>
        )}

        <form className="auth-form" onSubmit={onSubmit} noValidate>
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              name="email"
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({ ...prev, email: undefined }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "email-error" : undefined}
              disabled={submitting}
            />
            {fieldErrors.email && (
              <span id="email-error" className="field-error">
                {fieldErrors.email}
              </span>
            )}
          </label>

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              name="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({ ...prev, password: undefined }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={
                fieldErrors.password ? "password-error" : undefined
              }
              disabled={submitting}
            />
            {fieldErrors.password && (
              <span id="password-error" className="field-error">
                {fieldErrors.password}
              </span>
            )}
          </label>

          <label className="field">
            <span>Role</span>
            <select
              name="role"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              disabled={submitting}
            >
              <option value="user">User — chat and view manuals</option>
              <option value="admin">Admin — upload, clear, register</option>
            </select>
          </label>

          <button type="submit" className="auth-submit" disabled={submitting}>
            {submitting ? "Creating…" : "Create account"}
          </button>
        </form>

        <p className="auth-back">
          <Link href="/users">Manage users</Link>
          {" · "}
          <Link href="/settings">Rate limits</Link>
          {" · "}
          <Link href="/">Back to chat</Link>
        </p>
      </div>
    </div>
  );
}
