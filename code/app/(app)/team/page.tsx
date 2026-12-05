"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AppHeader } from "@/components/AppHeader";
import { ROLE_LABEL } from "@/components/labels";
import { useAccess } from "@/components/useAccess";
import { ROLES, type ErrorResponse, type Role, type Team, type TeamMember } from "@/lib/types";

interface MemberForm {
  email: string;
  name: string;
  role: Role;
  siteIds: string[];
}

const EMPTY_FORM: MemberForm = { email: "", name: "", role: "branch_manager", siteIds: [] };

const ROLE_HELP: Record<Role, string> = {
  owner: "Sees and manages every branch, the team and whole-company data.",
  area_manager: "Sees the branches you tick.",
  branch_manager: "Sees one branch.",
};

/** Owners manage branches and who can see which branch. */
export default function TeamPage() {
  const access = useAccess();
  const { me, membership, tenantId, error: accessError } = access;
  const [team, setTeam] = useState<Team | null>(null);
  const [form, setForm] = useState<MemberForm>(EMPTY_FORM);
  const [newSite, setNewSite] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const isOwner = membership?.role === "owner";

  const load = useCallback(async () => {
    if (!tenantId) return;
    const res = await fetch(`/api/team?tenantId=${encodeURIComponent(tenantId)}`);
    const data = (await res.json()) as Team | ErrorResponse;
    if ("error" in data) setMessage({ kind: "error", text: data.error });
    else setTeam(data);
  }, [tenantId]);

  useEffect(() => {
    if (isOwner) void load();
  }, [isOwner, load]);

  /** Sends a change, shows the result, and reloads the team. */
  async function send(method: "POST" | "PATCH" | "DELETE", url: string, body: object, done: string): Promise<boolean> {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tenantId, ...body }) });
      const data = (await res.json()) as ErrorResponse | object;
      if ("error" in data) {
        setMessage({ kind: "error", text: data.error });
        return false;
      }
      setMessage({ kind: "ok", text: done });
      await load();
      return true;
    } catch {
      setMessage({ kind: "error", text: "Could not reach the server. Please try again." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveMember(event: FormEvent) {
    event.preventDefault();
    const saved = await send("POST", "/api/team/members", form, `Saved ${form.email}. They can sign in at ${window.location.origin}/login.`);
    if (saved) setForm(EMPTY_FORM);
  }

  function editMember(member: TeamMember) {
    setForm({ email: member.email, name: member.name, role: member.role, siteIds: member.siteIds });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function removeMember(member: TeamMember) {
    if (!window.confirm(`Remove ${member.email} from ${membership?.tenantName}? They lose access right away.`)) return;
    await send("DELETE", "/api/team/members", { userId: member.userId }, `Removed ${member.email}.`);
  }

  async function addSite(event: FormEvent) {
    event.preventDefault();
    if (await send("POST", "/api/team/sites", { name: newSite }, `Added branch ${newSite}.`)) setNewSite("");
  }

  async function renameSite(event: FormEvent) {
    event.preventDefault();
    if (!renaming) return;
    if (await send("PATCH", "/api/team/sites", { siteId: renaming.id, name: renaming.name }, "Branch renamed.")) setRenaming(null);
  }

  function toggleSite(siteId: string) {
    setForm((current) => {
      if (current.role === "branch_manager") return { ...current, siteIds: [siteId] };
      const has = current.siteIds.includes(siteId);
      return { ...current, siteIds: has ? current.siteIds.filter((id) => id !== siteId) : [...current.siteIds, siteId] };
    });
  }

  const siteName = (id: string) => team?.sites.find((site) => site.id === id)?.name ?? id;

  return (
    <main className="page wide">
      <AppHeader current="team" access={access} onScopeChange={() => setTeam(null)} />
      {accessError && <p className="error">{accessError}</p>}
      {membership && !isOwner && <p className="notice">Only an owner can manage the team.</p>}
      {message && (
        <p className={message.kind === "ok" ? "success" : "error"} role="status">
          {message.text}
        </p>
      )}

      {isOwner && team && (
        <div className="cards">
          <article className="card">
            <h2>{form.email && team.members.some((m) => m.email === form.email) ? "Edit member" : "Add a member"}</h2>
            <form className="stack" onSubmit={(e) => void saveMember(e)}>
              <label className="field">
                <span>Email</span>
                <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
              </label>
              <label className="field">
                <span>Name (optional)</span>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100} />
              </label>
              <label className="field">
                <span>Role</span>
                <select
                  value={form.role}
                  onChange={(e) => {
                    const role = e.target.value as Role;
                    setForm({ ...form, role, siteIds: role === "owner" ? [] : form.siteIds.slice(0, role === "branch_manager" ? 1 : undefined) });
                  }}
                >
                  {ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABEL[role]}
                    </option>
                  ))}
                </select>
              </label>
              <p className="hint">{ROLE_HELP[form.role]}</p>
              {form.role !== "owner" && (
                <fieldset className="site-picks">
                  <legend>{form.role === "branch_manager" ? "Branch" : "Branches"}</legend>
                  {team.sites.map((site) => (
                    <label key={site.id}>
                      <input
                        type={form.role === "branch_manager" ? "radio" : "checkbox"}
                        name="sites"
                        checked={form.siteIds.includes(site.id)}
                        onChange={() => toggleSite(site.id)}
                      />
                      {site.name}
                    </label>
                  ))}
                </fieldset>
              )}
              <div className="actions">
                <button className="primary" type="submit" disabled={busy}>
                  Save
                </button>
                {form !== EMPTY_FORM && (
                  <button type="button" onClick={() => setForm(EMPTY_FORM)} disabled={busy}>
                    Clear
                  </button>
                )}
              </div>
            </form>
          </article>

          <article className="card">
            <h2>Branches</h2>
            <ul className="accounts">
              {team.sites.map((site) => (
                <li key={site.id}>
                  {renaming?.id === site.id ? (
                    <form className="inline-form" onSubmit={(e) => void renameSite(e)}>
                      <input value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} maxLength={80} autoFocus />
                      <button className="primary" type="submit" disabled={busy}>
                        Save
                      </button>
                      <button type="button" className="link-button" onClick={() => setRenaming(null)}>
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <strong>{site.name}</strong>
                      <button className="link-button" onClick={() => setRenaming({ id: site.id, name: site.name })}>
                        Rename
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <form className="inline-form" onSubmit={(e) => void addSite(e)}>
              <input value={newSite} onChange={(e) => setNewSite(e.target.value)} placeholder="New branch name" maxLength={80} aria-label="New branch name" />
              <button type="submit" disabled={busy || !newSite.trim()}>
                Add branch
              </button>
            </form>
          </article>

          <article className="card span-all">
            <h2>Members</h2>
            <table className="members">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Branches</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {team.members.map((member) => (
                  <tr key={member.userId}>
                    <td>{member.email}</td>
                    <td>{member.name}</td>
                    <td>{ROLE_LABEL[member.role]}</td>
                    <td>{member.role === "owner" ? "All" : member.siteIds.map(siteName).join(", ")}</td>
                    <td className="row-actions">
                      <button className="link-button" onClick={() => editMember(member)}>
                        Edit
                      </button>
                      {member.userId !== me?.user.id && (
                        <button className="link-button" onClick={() => void removeMember(member)}>
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
        </div>
      )}
    </main>
  );
}
