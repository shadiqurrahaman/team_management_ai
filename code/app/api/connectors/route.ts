import { apiError, handleRouteError } from "@/lib/api";
import { viewScope } from "@/lib/auth/access";
import { requireMembership } from "@/lib/auth/current";
import { listGmailAccounts } from "@/lib/connections";
import { isGoogleConfigured } from "@/lib/google";
import { countDocuments } from "@/lib/ingestion/store";
import type { ConnectorStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/connectors?tenantId=…&siteId=… -> visible Gmail accounts and document counts per source type. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const tenantId = params.get("tenantId");
  if (!tenantId) return apiError("Missing tenantId.", 400);
  try {
    const { membership } = await requireMembership(tenantId);
    const scope = viewScope(membership, params.get("siteId"));
    const configured = isGoogleConfigured();
    const status: ConnectorStatus = {
      gmail: { configured, accounts: configured ? await listGmailAccounts(scope) : [] },
      documents: await countDocuments(scope),
    };
    return Response.json(status);
  } catch (error) {
    return handleRouteError(error, "GET /api/connectors");
  }
}
