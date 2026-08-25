import { jsonError, jsonOk } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/guard";
import { createSession } from "@/lib/auth/session";
import { isRole } from "@/lib/auth/types";
import { updateUserRole } from "@/lib/auth/users";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;

  try {
    const { id } = await context.params;
    if (!id) return jsonError("User id is required.", 400);

    let body: { role?: unknown };
    try {
      body = (await request.json()) as { role?: unknown };
    } catch {
      return jsonError("Invalid request body.", 400);
    }

    if (!isRole(body.role)) {
      return jsonError("Role must be admin or user.", 400);
    }

    const user = await updateUserRole(id, body.role);
    if (user.id === auth.user.id && user.role !== auth.user.role) {
      await createSession({ id: user.id, email: user.email, role: user.role });
    }
    return jsonOk({ user });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Failed to update role";
    const status = /not found/i.test(detail)
      ? 404
      : /last admin/i.test(detail)
        ? 409
        : 500;
    return jsonError(detail, status);
  }
}
