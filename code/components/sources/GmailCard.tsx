"use client";

import { useState } from "react";
import type { GmailAccount } from "@/lib/types";

interface GmailCardProps {
  tenantId: string;
  /** Branch new connections import into (null: whole company); undefined until one is chosen. */
  target: string | null | undefined;
  /** null while the status is still loading. */
  configured: boolean | null;
  accounts: GmailAccount[];
  siteName: (siteId: string | null) => string;
  syncing: boolean;
  onSync: () => void;
  onDisconnect: (account: string, siteId: string | null) => void;
}

/** Connect Gmail accounts with Google sign-in, then sync their recent email. */
export function GmailCard(props: GmailCardProps) {
  const { tenantId, target, configured, accounts, siteName, syncing, onSync, onDisconnect } = props;
  const [query, setQuery] = useState("");

  function connect() {
    if (target === undefined) return;
    const params = new URLSearchParams({ tenantId, siteId: target ?? "", query });
    window.location.href = `/api/connectors/gmail/start?${params}`;
  }

  return (
    <article className="card">
      <div className="card-head">
        <span className="card-icon" aria-hidden>
          ✉️
        </span>
        <div>
          <h2>Gmail</h2>
          <p className="muted">Sign in with Google. We read email only; we can never send, change or delete it.</p>
        </div>
      </div>

      {configured === null ? (
        <p className="hint">Checking connection…</p>
      ) : !configured ? (
        <p className="notice">
          Gmail is not set up yet. An admin must add <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code> and{" "}
          <code>TOKEN_ENCRYPTION_KEY</code> (see docs/connectors.md).
        </p>
      ) : (
        <>
          {accounts.length > 0 && (
            <ul className="accounts">
              {accounts.map((account) => (
                <li key={`${account.siteId ?? ""}/${account.account}`}>
                  <div>
                    <strong>{account.account}</strong>
                    <span className="muted">
                      {siteName(account.siteId)} · {account.query ? `Filter: ${account.query} · ` : ""}
                      {account.lastSyncedAt ? `Last sync ${new Date(account.lastSyncedAt).toLocaleString()}` : "Not synced yet"}
                    </span>
                  </div>
                  <button className="link-button" onClick={() => onDisconnect(account.account, account.siteId)}>
                    Disconnect
                  </button>
                </li>
              ))}
            </ul>
          )}

          <label className="field">
            <span>Only import emails matching (optional, Gmail search)</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. label:suppliers or from:@supplier.com"
              maxLength={300}
            />
          </label>

          <div className="actions">
            <button className="primary" onClick={connect} disabled={!tenantId || target === undefined}>
              Connect with Google
            </button>
            {accounts.length > 0 && (
              <button onClick={onSync} disabled={syncing}>
                {syncing ? "Syncing…" : "Sync now"}
              </button>
            )}
          </div>
          <p className="hint">
            The first sync imports up to 50 emails from the last 30 days. Each later sync adds new ones. Spam, trash,
            promotions and social mail are skipped.
          </p>
        </>
      )}
    </article>
  );
}
