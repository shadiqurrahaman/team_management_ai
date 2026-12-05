"use client";

import { useEffect, useState } from "react";
import type { ErrorResponse, Me } from "@/lib/types";

/**
 * Loads the signed-in user and their companies, and keeps the chosen company and branch in
 * the URL (?tenant=…&site=…), so every page and the Gmail sign-in round trip stay on them.
 * Signed-out users are sent to /login.
 */
export function useAccess() {
  const [me, setMe] = useState<Me | null>(null);
  const [tenantId, setTenantIdState] = useState("");
  const [siteId, setSiteIdState] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/me")
      .then(async (res) => {
        if (res.status === 401) {
          window.location.href = "/login";
          return;
        }
        const data = (await res.json()) as Me | ErrorResponse;
        if ("error" in data) throw new Error(data.error);
        const params = new URLSearchParams(window.location.search);
        const membership = data.memberships.find((m) => m.tenantId === params.get("tenant")) ?? data.memberships[0];
        const site = membership?.sites.find((s) => s.id === params.get("site"));
        setMe(data);
        setTenantIdState(membership?.tenantId ?? "");
        setSiteIdState(site?.id ?? "");
      })
      .catch((err: Error) => setError(`Could not load your account: ${err.message}`));
  }, []);

  function setTenantId(id: string) {
    setTenantIdState(id);
    setSiteIdState("");
    updateUrl(id, "");
  }

  function setSiteId(id: string) {
    setSiteIdState(id);
    updateUrl(tenantId, id);
  }

  const membership = me?.memberships.find((m) => m.tenantId === tenantId) ?? null;
  return { me, membership, tenantId, siteId, setTenantId, setSiteId, error };
}

export type AccessState = ReturnType<typeof useAccess>;

/** "?tenant=…&site=…" for links between pages. */
export function accessQuery(tenantId: string, siteId: string): string {
  const params = new URLSearchParams();
  if (tenantId) params.set("tenant", tenantId);
  if (siteId) params.set("site", siteId);
  const query = params.toString();
  return query ? `?${query}` : "";
}

function updateUrl(tenantId: string, siteId: string) {
  const url = new URL(window.location.href);
  url.search = accessQuery(tenantId, siteId);
  for (const [key, value] of new URLSearchParams(window.location.search)) {
    if (key !== "tenant" && key !== "site") url.searchParams.set(key, value);
  }
  window.history.replaceState(null, "", url);
}
