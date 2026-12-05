import { apiError, handleRouteError } from "@/lib/api";
import { requireOwner } from "@/lib/auth/access";
import { requireMembership } from "@/lib/auth/current";
import { getTeam } from "@/lib/team";
import type { Team } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/team?tenantId=… -> branches and members (owners only). */
export async function GET(request: Request) {
  const tenantId = new URL(request.url).searchParams.get("tenantId");
  if (!tenantId) return apiError("Missing tenantId.", 400);
  try {
    const { membership } = await requireMembership(tenantId);
    requireOwner(membership);
    return Response.json((await getTeam(tenantId)) satisfies Team);
  } catch (error) {
    return handleRouteError(error, "GET /api/team");
  }
}
