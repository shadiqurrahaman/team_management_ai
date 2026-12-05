import { z } from "zod";
import { apiError, handleRouteError, readJson } from "@/lib/api";
import { requireOwner } from "@/lib/auth/access";
import { requireMembership } from "@/lib/auth/current";
import { addSite, renameSite } from "@/lib/team";

export const runtime = "nodejs";

/** POST /api/team/sites { tenantId, name } -> adds a branch (owners only). */
export async function POST(request: Request) {
  const body = z.object({ tenantId: z.string().min(1), name: z.string().max(200) }).safeParse(await readJson(request));
  if (!body.success) return apiError("Send JSON like { tenantId, name }.", 400);
  try {
    const { membership } = await requireMembership(body.data.tenantId);
    requireOwner(membership);
    return Response.json(await addSite(body.data.tenantId, body.data.name));
  } catch (error) {
    return handleRouteError(error, "POST /api/team/sites");
  }
}

/** PATCH /api/team/sites { tenantId, siteId, name } -> renames a branch (owners only). */
export async function PATCH(request: Request) {
  const body = z
    .object({ tenantId: z.string().min(1), siteId: z.string().min(1), name: z.string().max(200) })
    .safeParse(await readJson(request));
  if (!body.success) return apiError("Send JSON like { tenantId, siteId, name }.", 400);
  try {
    const { membership } = await requireMembership(body.data.tenantId);
    requireOwner(membership);
    await renameSite(body.data.tenantId, body.data.siteId, body.data.name);
    return Response.json({ renamed: true });
  } catch (error) {
    return handleRouteError(error, "PATCH /api/team/sites");
  }
}
