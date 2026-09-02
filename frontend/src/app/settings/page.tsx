"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import {
  ApiError,
  getMe,
  getRateLimits,
  logout,
  saveRateLimits,
  type GeminiLimitBounds,
  type GeminiRateLimits,
  type SessionUser,
} from "@/lib/api";

const FALLBACK_BOUNDS: GeminiLimitBounds = {
  chatUserMax: { min: 10, max: 200, default: 40 },
  chatIpMax: { min: 10, max: 300, default: 60 },
  ingestAdminMax: { min: 1, max: 30, default: 6 },
};

type FieldErrors = Partial<{
  chatUserMax: string;
  chatIpMax: string;
  ingestAdminMax: string;
}>;

export default function SettingsPage() {
  const [me, setMe] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [bounds, setBounds] = useState<GeminiLimitBounds>(FALLBACK_BOUNDS);
  const [chatUserMax, setChatUserMax] = useState("40");
  const [chatIpMax, setChatIpMax] = useState("60");
  const [ingestAdminMax, setIngestAdminMax] = useState("6");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const user = await getMe();
        if (cancelled) return;
        if (user.role !== "admin") {
          window.location.href = "/";
          return;
        }
        setMe(user);
        try {
          const data = await getRateLimits();
          if (cancelled) return;
          setBounds(data.bounds);
          applySettings(data.settings);
        } catch (err) {
          if (cancelled) return;
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not load limits. Re-run supabase/schema.sql.",
          );
        }
      } catch {
        if (!cancelled) window.location.href = "/login";
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  function applySettings(settings: GeminiRateLimits) {
    setChatUserMax(String(settings.chatUserMax));
    setChatIpMax(String(settings.chatIpMax));
    setIngestAdminMax(String(settings.ingestAdminMax));
  }

  async function onLogout() {
    await logout();
    window.location.href = "/login";
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    setFieldErrors({});
    try {
      const settings = await saveRateLimits({
        chatUserMax: Number(chatUserMax),
        chatIpMax: Number(chatIpMax),
        ingestAdminMax: Number(ingestAdminMax),
      });
      applySettings(settings);
      setNotice("Saved. New chat and upload caps apply on the next request.");
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not save the limits.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="brand">Manual Mentor</p>
          <p className="tagline">Cap Gemini chat and uploads. Login limits stay fixed.</p>
        </div>
        <div className="topbar-actions">
          {me && (
            <div className="account">
              <span className="account-email">{me.email}</span>
              <span className={`role-badge ${me.role}`}>{me.role}</span>
              <Link className="ghost account-link" href="/users">
                Manage users
              </Link>
              <Link className="ghost account-link" href="/">
                Back to chat
              </Link>
              <button type="button" className="ghost" onClick={onLogout}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </header>

      <section className="panel users-panel">
        <h2>Rate limits</h2>
        <p className="hint">
          These numbers are per hour. Raise them for a busy training day, lower
          them to slow Gemini spend. Password guessing caps are not editable
          here.
        </p>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}

        {loading ? (
          <p className="hint">Loading limits…</p>
        ) : (
          <form className="settings-form" onSubmit={onSubmit} noValidate>
            <label className="field">
              <span>Questions per user / hour</span>
              <input
                type="number"
                inputMode="numeric"
                min={bounds.chatUserMax.min}
                max={bounds.chatUserMax.max}
                step={1}
                value={chatUserMax}
                onChange={(e) => {
                  setChatUserMax(e.target.value);
                  if (fieldErrors.chatUserMax) {
                    setFieldErrors((prev) => ({ ...prev, chatUserMax: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.chatUserMax)}
                disabled={saving}
              />
              <span className="field-hint">
                {bounds.chatUserMax.min}–{bounds.chatUserMax.max}. Stops one
                account from looping questions.
              </span>
              {fieldErrors.chatUserMax && (
                <span className="field-error">{fieldErrors.chatUserMax}</span>
              )}
            </label>

            <label className="field">
              <span>Questions per network / hour</span>
              <input
                type="number"
                inputMode="numeric"
                min={bounds.chatIpMax.min}
                max={bounds.chatIpMax.max}
                step={1}
                value={chatIpMax}
                onChange={(e) => {
                  setChatIpMax(e.target.value);
                  if (fieldErrors.chatIpMax) {
                    setFieldErrors((prev) => ({ ...prev, chatIpMax: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.chatIpMax)}
                disabled={saving}
              />
              <span className="field-hint">
                {bounds.chatIpMax.min}–{bounds.chatIpMax.max}. Backup cap if
                several people share the same office IP.
              </span>
              {fieldErrors.chatIpMax && (
                <span className="field-error">{fieldErrors.chatIpMax}</span>
              )}
            </label>

            <label className="field">
              <span>PDF uploads per admin / hour</span>
              <input
                type="number"
                inputMode="numeric"
                min={bounds.ingestAdminMax.min}
                max={bounds.ingestAdminMax.max}
                step={1}
                value={ingestAdminMax}
                onChange={(e) => {
                  setIngestAdminMax(e.target.value);
                  if (fieldErrors.ingestAdminMax) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      ingestAdminMax: undefined,
                    }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.ingestAdminMax)}
                disabled={saving}
              />
              <span className="field-hint">
                {bounds.ingestAdminMax.min}–{bounds.ingestAdminMax.max}. Caps
                embedding cost on large manuals.
              </span>
              {fieldErrors.ingestAdminMax && (
                <span className="field-error">{fieldErrors.ingestAdminMax}</span>
              )}
            </label>

            <button type="submit" className="auth-submit" disabled={saving}>
              {saving ? "Saving…" : "Save limits"}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
