import { z } from "zod";
import { apiError, handleRouteError, readJson } from "@/lib/api";
import { viewScope } from "@/lib/auth/access";
import { requireMembership } from "@/lib/auth/current";
import { syncGmail } from "@/lib/gmail-sync";
import type { GmailSyncResult } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST /api/connectors/gmail/sync { tenantId, siteId? } -> imports new email from the accounts this user may sync. */
export async function POST(request: Request) {
  const body = z.object({ tenantId: z.string().min(1), siteId: z.string().optional() }).safeParse(await readJson(request));
  if (!body.success) return apiError("Send JSON like { tenantId }.", 400);

  try {
    const { membership } = await requireMembership(body.data.tenantId);
    const result: GmailSyncResult = await syncGmail(viewScope(membership, body.data.siteId));
    return Response.json(result);
  } catch (error) {
    return handleRouteError(error, "POST /api/connectors/gmail/sync");
  }
}
