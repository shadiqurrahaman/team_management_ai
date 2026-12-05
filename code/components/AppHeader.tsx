"use client";

import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { ROLE_LABEL } from "./labels";
import { accessQuery, type AccessState } from "./useAccess";

interface AppHeaderProps {
  current: "ask" | "sources" | "team";
  access: AccessState;
  /** Called after the company or branch changes (pages reset their state). */
  onScopeChange?: () => void;
}

/** Title, page tabs, company and branch pickers, and sign-out. Shared by every signed-in page. */
export function AppHeader({ current, access, onScopeChange }: AppHeaderProps) {
  const { me, membership, tenantId, siteId, setTenantId, setSiteId } = access;
  const query = accessQuery(tenantId, siteId);
  const isOwner = membership?.role === "owner";
  const sites = membership?.sites ?? [];

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.href = "/login";
  }

  return (
    <header className="header">
      <div>
        <h1>{APP_NAME}</h1>
        <p className="subtitle">
          {membership ? `${membership.tenantName} · ${ROLE_LABEL[membership.role]}` : "Loading…"}
        </p>
      </div>

      <nav className="tabs" aria-label="Pages">
        <Link href={`/${query}`} className={current === "ask" ? "active" : ""}>
          Ask
        </Link>
        <Link href={`/sources${query}`} className={current === "sources" ? "active" : ""}>
          Sources
        </Link>
        {isOwner && (
          <Link href={`/team${query}`} className={current === "team" ? "active" : ""}>
            Team
          </Link>
        )}
      </nav>

      <div className="header-controls">
        {me && me.memberships.length > 1 && (
          <label className="picker">
            <span>Company</span>
            <select
              value={tenantId}
              onChange={(e) => {
                setTenantId(e.target.value);
                onScopeChange?.();
              }}
            >
              {me.memberships.map((m) => (
                <option key={m.tenantId} value={m.tenantId}>
                  {m.tenantName}
                </option>
              ))}
            </select>
          </label>
        )}

        {membership && current !== "team" && (isOwner || sites.length > 1) && (
          <label className="picker">
            <span>Branch</span>
            <select
              value={siteId}
              onChange={(e) => {
                setSiteId(e.target.value);
                onScopeChange?.();
              }}
            >
              <option value="">{isOwner ? "All branches" : "All my branches"}</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {membership && !isOwner && sites.length === 1 && <span className="muted">Branch: {sites[0]!.name}</span>}

        {me && (
          <span className="account">
            <span className="muted">{me.user.email}</span>
            <button className="link-button" onClick={() => void signOut()}>
              Sign out
            </button>
          </span>
        )}
      </div>
    </header>
  );
}
