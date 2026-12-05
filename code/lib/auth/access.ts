/**
 * Who may see and change what. Pure functions: the caller loads the user's memberships,
 * these turn a request ("company X, branch Y") into a database Scope or refuse it.
 */
import { companyScope } from "../db";
import { AccessDeniedError, InvalidInputError } from "../errors";
import { ROLES, type Membership, type Role, type Scope, type Site } from "../types";

export function findMembership(memberships: Membership[], tenantId: string): Membership {
  const membership = memberships.find((m) => m.tenantId === tenantId);
  if (!membership) throw new AccessDeniedError("You do not have access to this company.");
  return membership;
}

function requireSite(membership: Membership, siteId: string): void {
  if (!membership.sites.some((site) => site.id === siteId)) {
    throw new AccessDeniedError("You do not have access to this branch.");
  }
}

/**
 * What a user may read: one chosen branch, or every branch they may see.
 * Whole-company rows are readable in every scope.
 */
export function viewScope(membership: Membership, siteId?: string | null): Scope {
  if (siteId) {
    requireSite(membership, siteId);
    return { tenantId: membership.tenantId, allSites: false, siteIds: [siteId] };
  }
  if (membership.role === "owner") return companyScope(membership.tenantId);
  return { tenantId: membership.tenantId, allSites: false, siteIds: membership.sites.map((site) => site.id) };
}

export interface ImportTarget {
  /** Where the imported documents go; null means the whole company. */
  siteId: string | null;
  /** The narrowest scope that can write there, so an import can never touch other branches. */
  scope: Scope;
}

/**
 * Where an upload or a Gmail connection adds its documents.
 * A chosen branch must be one the user may see. Without a choice: owners add to the whole
 * company, a manager with exactly one branch adds to it, anyone else must choose.
 */
export function importTarget(membership: Membership, siteId?: string | null): ImportTarget {
  const tenantId = membership.tenantId;
  if (siteId) {
    requireSite(membership, siteId);
    return { siteId, scope: { tenantId, allSites: false, siteIds: [siteId] } };
  }
  if (membership.role === "owner") return { siteId: null, scope: companyScope(tenantId) };
  const [only] = membership.sites;
  if (membership.sites.length === 1 && only) {
    return { siteId: only.id, scope: { tenantId, allSites: false, siteIds: [only.id] } };
  }
  throw new AccessDeniedError("Choose one branch to add data to.");
}

/** Exactly this branch, or (null) the whole company, which only an owner may change. */
export function exactTarget(membership: Membership, siteId: string | null): ImportTarget {
  if (siteId === null) {
    if (membership.role !== "owner") throw new AccessDeniedError("Only an owner can change whole-company data.");
    return { siteId: null, scope: companyScope(membership.tenantId) };
  }
  return importTarget(membership, siteId);
}

export function requireOwner(membership: Membership): void {
  if (membership.role !== "owner") throw new AccessDeniedError("Only an owner can manage the team and branches.");
}

export interface MemberInput {
  email: string;
  name: string;
  role: Role;
  siteIds: string[];
}

/**
 * Checks a new or edited team member. Owners see every branch, so they get no branch list;
 * an area manager needs one or more branches; a branch manager exactly one.
 */
export function validateMember(input: MemberInput, companySites: Site[]): MemberInput {
  const email = normalizeEmail(input.email);
  if (!email) throw new InvalidInputError("Enter a valid email address.");
  if (!ROLES.includes(input.role)) throw new InvalidInputError("Choose a role.");

  const known = new Set(companySites.map((site) => site.id));
  const siteIds = [...new Set(input.siteIds)];
  if (siteIds.some((id) => !known.has(id))) throw new InvalidInputError("Unknown branch.");

  if (input.role === "owner") return { email, name: input.name.trim(), role: input.role, siteIds: [] };
  if (input.role === "area_manager" && siteIds.length === 0) {
    throw new InvalidInputError("An area manager needs at least one branch.");
  }
  if (input.role === "branch_manager" && siteIds.length !== 1) {
    throw new InvalidInputError("A branch manager needs exactly one branch.");
  }
  return { email, name: input.name.trim(), role: input.role, siteIds };
}

/** Lower-cased, trimmed email, or null when it does not look like one. */
export function normalizeEmail(email: string): string | null {
  const value = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254 ? value : null;
}

/** "Gulshan Branch" -> "gulshan-branch". Branch ids are slugs, so they can never contain the "," that separates app.site_ids. */
export function siteIdFromName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}
