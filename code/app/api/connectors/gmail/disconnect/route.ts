import { z } from "zod";
import { apiError, handleRouteError, readJson } from "@/lib/api";
import { exactTarget } from "@/lib/auth/access";
import { requireMembership } from "@/lib/auth/current";
import { deleteGmailConnection } from "@/lib/connections";
import { revokeToken } from "@/lib/google";

export const runtime = "nodejs";

const disconnectRequest = z.object({
  tenantId: z.string().min(1),
  /** The connection's branch; null for a whole-company connection. */
  siteId: z.string().nullable(),
  account: z.string().min(1),
});

/**
 * POST /api/connectors/gmail/disconnect { tenantId, siteId, account }
 * Deletes the stored token and revokes it at Google. Emails already imported stay searchable.
 */
export async function POST(request: Request) {
  const body = disconnectRequest.safeParse(await readJson(request));
  if (!body.success) return apiError("Send JSON like { tenantId, siteId, account }.", 400);

  try {
    const { membership } = await requireMembership(body.data.tenantId);
    const refreshToken = await deleteGmailConnection(exactTarget(membership, body.data.siteId), body.data.account);
    if (!refreshToken) return apiError("This account is not connected.", 404);
    await revokeToken(refreshToken);
    return Response.json({ disconnected: body.data.account });
  } catch (error) {
    return handleRouteError(error, "POST /api/connectors/gmail/disconnect");
  }
}
