"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ApiError,
  getMe,
  listUsers,
  logout,
  updateUserRole,
  type DirectoryUser,
  type Role,
  type SessionUser,
} from "@/lib/api";

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function UsersPage() {
  const [me, setMe] = useState<SessionUser | null>(null);
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const adminCount = useMemo(
    () => users.filter((user) => user.role === "admin").length,
    [users],
  );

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
        setUsers(await listUsers());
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

  async function onLogout() {
    await logout();
    window.location.href = "/login";
  }

  async function onRoleChange(user: DirectoryUser, role: Role) {
    if (role === user.role) return;
    setSavingId(user.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateUserRole(user.id, role);
      setUsers((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
      setNotice(`Updated ${updated.email} to ${updated.role}.`);
      if (me && updated.id === me.id && updated.role !== "admin") {
        window.location.href = "/";
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not update the role.",
      );
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="brand">Manual Mentor</p>
          <p className="tagline">Manage who can use the app and what they can do.</p>
        </div>
        <div className="topbar-actions">
          {me && (
            <div className="account">
              <span className="account-email">{me.email}</span>
              <span className={`role-badge ${me.role}`}>{me.role}</span>
              <Link className="ghost account-link" href="/register">
                Register user
              </Link>
              <Link className="ghost account-link" href="/settings">
                Rate limits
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
        <h2>Users</h2>
        <p className="hint">
          Change a person’s role here. Admins can upload manuals and register
          accounts. Users can chat and view manuals. At least one admin must
          remain.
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
          <p className="hint">Loading users…</p>
        ) : users.length === 0 ? (
          <p className="hint">No users found.</p>
        ) : (
          <div className="users-table-wrap">
            <table className="users-table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Added</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const lastAdmin =
                    user.role === "admin" && adminCount <= 1;
                  return (
                    <tr key={user.id}>
                      <td>
                        <span className="users-email">{user.email}</span>
                        {me?.id === user.id && (
                          <span className="users-you">You</span>
                        )}
                      </td>
                      <td>
                        <select
                          className="users-role"
                          value={user.role}
                          disabled={savingId === user.id || lastAdmin}
                          aria-label={`Role for ${user.email}`}
                          title={
                            lastAdmin
                              ? "Cannot demote the last admin."
                              : undefined
                          }
                          onChange={(e) =>
                            onRoleChange(user, e.target.value as Role)
                          }
                        >
                          <option value="user">User</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className="users-date">{formatDate(user.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
