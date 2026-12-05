"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { describeImport, SOURCE_LABEL } from "@/components/labels";
import { GmailCard } from "@/components/sources/GmailCard";
import { UploadCard } from "@/components/sources/UploadCard";
import { useAccess } from "@/components/useAccess";
import { SOURCE_TYPES, type ConnectorStatus, type ErrorResponse, type GmailSyncResult, type Membership } from "@/lib/types";

interface Banner {
  kind: "ok" | "error";
  text: string;
}

/** Where new data goes: undefined when the user must pick one branch first (same rule as the server's importTarget). */
function importTarget(membership: Membership | null, siteId: string): string | null | undefined {
  if (!membership) return undefined;
  if (siteId) return siteId;
  if (membership.role === "owner") return null;
  return membership.sites.length === 1 ? membership.sites[0]!.id : undefined;
}

export default function SourcesPage() {
  const access = useAccess();
  const { membership, tenantId, siteId, error: accessError } = access;
  const [status, setStatus] = useState<ConnectorStatus | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [syncing, setSyncing] = useState(false);
  const handledRedirect = useRef(false);

  const siteName = (id: string | null) => (id ? (membership?.sites.find((s) => s.id === id)?.name ?? id) : "All branches");
  const target = importTarget(membership, siteId);
  const onlySite = membership?.role !== "owner" && membership?.sites.length === 1 ? membership.sites[0]!.id : "";
  const shownSite = siteId || onlySite;
  const viewName = shownSite ? `the ${siteName(shownSite)} branch` : membership?.role === "owner" ? "all branches" : "your branches";

  const loadStatus = useCallback(async () => {
    if (!tenantId) return;
    const params = new URLSearchParams({ tenantId, ...(siteId ? { siteId } : {}) });
    const res = await fetch(`/api/connectors?${params}`);
    const data = (await res.json()) as ConnectorStatus | ErrorResponse;
    if ("error" in data) setBanner({ kind: "error", text: data.error });
    else setStatus(data);
  }, [tenantId, siteId]);

  const syncGmail = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await fetch("/api/connectors/gmail/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId, ...(siteId ? { siteId } : {}) }),
      });
      const data = (await res.json()) as GmailSyncResult | ErrorResponse;
      if ("error" in data) {
        setBanner({ kind: "error", text: data.error });
      } else {
        const expired = data.expired.length ? ` Access expired for ${data.expired.join(", ")}: please connect again.` : "";
        setBanner({ kind: data.expired.length ? "error" : "ok", text: `Gmail: ${describeImport(data)}${expired}` });
      }
    } catch {
      setBanner({ kind: "error", text: "Gmail sync failed. Please try again." });
    } finally {
      setSyncing(false);
      void loadStatus();
    }
  }, [tenantId, siteId, loadStatus]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Coming back from Google sign-in: show the result, then run the first sync.
  useEffect(() => {
    if (!tenantId || handledRedirect.current) return;
    handledRedirect.current = true;
    const url = new URL(window.location.href);
    const connected = url.searchParams.get("connected");
    const error = url.searchParams.get("error");
    if (!connected && !error) return;

    url.searchParams.delete("connected");
    url.searchParams.delete("error");
    window.history.replaceState(null, "", url);
    if (error) {
      setBanner({ kind: "error", text: error });
    } else {
      setBanner({ kind: "ok", text: `Connected ${connected}. Importing recent email…` });
      void syncGmail();
    }
  }, [tenantId, syncGmail]);

  async function disconnect(account: string, accountSite: string | null) {
    if (!window.confirm(`Disconnect ${account}? Emails already imported stay searchable.`)) return;
    const res = await fetch("/api/connectors/gmail/disconnect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId, siteId: accountSite, account }),
    });
    const data = (await res.json()) as { disconnected: string } | ErrorResponse;
    setBanner("error" in data ? { kind: "error", text: data.error } : { kind: "ok", text: `Disconnected ${account}.` });
    void loadStatus();
  }

  const onImported = (text: string) => {
    setBanner({ kind: "ok", text });
    void loadStatus();
  };

  return (
    <main className="page wide">
      <AppHeader
        current="sources"
        access={access}
        onScopeChange={() => {
          setStatus(null);
          setBanner(null);
        }}
      />
      {accessError && <p className="error">{accessError}</p>}

      <section className="intro">
        <p>
          Showing {viewName}.{" "}
          {target === undefined ? (
            <strong>Choose one branch above to add data.</strong>
          ) : (
            <>
              New data goes to <strong>{siteName(target)}</strong>
              {target === null ? " (everyone in the company can read it)." : " (only people with this branch can read it)."}
            </>
          )}
        </p>
        {status && (
          <ul className="counts" aria-label="Documents by source">
            {SOURCE_TYPES.map((type) => (
              <li key={type}>
                <b>{status.documents[type]}</b> {SOURCE_LABEL[type]}
              </li>
            ))}
          </ul>
        )}
      </section>

      {banner && (
        <p className={banner.kind === "ok" ? "success" : "error"} role="status">
          {banner.text}
        </p>
      )}

      <div className="cards">
        <GmailCard
          tenantId={tenantId}
          target={target}
          configured={status?.gmail.configured ?? null}
          accounts={status?.gmail.accounts ?? []}
          siteName={siteName}
          syncing={syncing}
          onSync={() => void syncGmail()}
          onDisconnect={(account, accountSite) => void disconnect(account, accountSite)}
        />

        <UploadCard tenantId={tenantId} target={target} kind="whatsapp" icon="💬" title="WhatsApp" accept=".txt,.zip" onImported={onImported}>
          <p>WhatsApp does not allow apps to read chats directly, so export the chat on your phone and upload it:</p>
          <ol>
            <li>Open the chat → ⋮ (or the chat name on iPhone) → More → Export chat.</li>
            <li>Choose “Without media” and save or email the file to yourself.</li>
            <li>Upload the .txt or .zip here. Uploading the same chat again updates it.</li>
          </ol>
        </UploadCard>

        <UploadCard tenantId={tenantId} target={target} kind="spreadsheet" icon="📊" title="Excel / CSV" accept=".xlsx,.csv" onImported={onImported}>
          <p>
            Upload an .xlsx or .csv file. The first row must hold the column names. Every sheet is imported; uploading a
            file with the same name again replaces it. Good for lists and notes; totals and counts are not reliable.
          </p>
        </UploadCard>
      </div>
    </main>
  );
}
