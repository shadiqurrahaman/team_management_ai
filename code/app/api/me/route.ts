import { handleRouteError } from "@/lib/api";
import { requireAccess } from "@/lib/auth/current";
import type { Me } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/me -> the signed-in user and their companies with visible branches (401 when signed out). */
export async function GET() {
  try {
    const { user, memberships } = await requireAccess();
    return Response.json({ user, memberships } satisfies Me);
  } catch (error) {
    return handleRouteError(error, "GET /api/me");
  }
}
