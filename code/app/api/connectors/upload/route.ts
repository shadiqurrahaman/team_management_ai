import { apiError, handleRouteError } from "@/lib/api";
import { importTarget } from "@/lib/auth/access";
import { requireMembership } from "@/lib/auth/current";
import { IMPORT_LIMITS } from "@/lib/config";
import { toIsoDate } from "@/lib/dates";
import { ingestDocuments } from "@/lib/ingestion/pipeline";
import type { ImportResult } from "@/lib/types";
import { readUpload, UPLOAD_KINDS, type UploadKind } from "@/lib/uploads";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/connectors/upload (multipart form)
 *   tenantId, siteId (empty: see importTarget), kind ("whatsapp" | "spreadsheet"), file, lastModified (ms, optional)
 * Re-uploading the same file (same name) to the same branch replaces what it imported before.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const tenantId = form?.get("tenantId");
  const siteId = form?.get("siteId");
  const kind = form?.get("kind");
  const file = form?.get("file");
  if (typeof tenantId !== "string" || !UPLOAD_KINDS.includes(kind as UploadKind) || !(file instanceof File)) {
    return apiError("Send a form with tenantId, kind (whatsapp or spreadsheet) and file.", 400);
  }
  if (file.size > IMPORT_LIMITS.maxUploadBytes) return apiError("The file is too large (max 4 MB).", 413);

  try {
    const { membership } = await requireMembership(tenantId);
    const target = importTarget(membership, typeof siteId === "string" ? siteId : null);

    const lastModified = Number(form?.get("lastModified"));
    const fileDate = toIsoDate(Number.isFinite(lastModified) && lastModified > 0 ? new Date(lastModified) : new Date());
    const data = new Uint8Array(await file.arrayBuffer());
    const { documents, prefix } = await readUpload(kind as UploadKind, file.name, data, fileDate);

    const result: ImportResult = await ingestDocuments(
      target.scope,
      documents.map((doc) => ({ ...doc, siteId: target.siteId })),
      { replacePrefixes: [prefix], replaceInSite: target.siteId, maxNewChunks: IMPORT_LIMITS.maxChunksPerRequest },
    );
    return Response.json(result);
  } catch (error) {
    return handleRouteError(error, "POST /api/connectors/upload");
  }
}
