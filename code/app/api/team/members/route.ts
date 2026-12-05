import { z } from "zod";
import { apiError, handleRouteError, readJson } from "@/lib/api";
import { requireOwner } from "@/lib/auth/access";
import { requireMembership } from "@/lib/auth/current";
import { removeMember, saveMember } from "@/lib/team";
import { ROLES } from "@/lib/types";

export const runtime = "nodejs";

const memberRequest = z.object({
  tenantId: z.string().min(1),
  email: z.string().max(254),
  name: z.string().max(100).default(""),
  role: z.enum(ROLES),
  siteIds: z.array(z.string()).max(200).default([]),
});

/** POST /api/team/members { tenantId, email, name, role, siteIds } -> adds or updates a member (owners only). */
export async function POST(request: Request) {
  const body = memberRequest.safeParse(await readJson(request));
  if (!body.success) return apiError("Send JSON like { tenantId, email, name, role, siteIds }.", 400);
  const { tenantId, ...member } = body.data;
  try {
    const { membership } = await requireMembership(tenantId);
    requireOwner(membership);
    await saveMember(tenantId, member);
    return Response.json({ saved: true });
  } catch (error) {
    return handleRouteError(error, "POST /api/team/members");
  }
}

/** DELETE /api/team/members { tenantId, userId } -> removes a member from the company (owners only). */
export async function DELETE(request: Request) {
  const body = z.object({ tenantId: z.string().min(1), userId: z.number().int() }).safeParse(await readJson(request));
  if (!body.success) return apiError("Send JSON like { tenantId, userId }.", 400);
  try {
    const { user, membership } = await requireMembership(body.data.tenantId);
    requireOwner(membership);
    await removeMember(body.data.tenantId, body.data.userId, user.id);
    return Response.json({ removed: true });
  } catch (error) {
    return handleRouteError(error, "DELETE /api/team/members");
  }
}
