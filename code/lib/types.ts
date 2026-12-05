/** Types shared by the API, the UI, ingestion and eval. */

export const SOURCE_TYPES = ["note", "email", "chat", "spreadsheet"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
export type Confidence = "low" | "medium" | "high";

export const ROLES = ["owner", "area_manager", "branch_manager"] as const;
export type Role = (typeof ROLES)[number];

export interface Tenant {
  id: string;
  name: string;
}

/** A branch of a company. */
export interface Site {
  id: string;
  name: string;
}

/**
 * What one database transaction may see: one company, and either all of its branches or
 * only some. Rows that belong to the whole company (site NULL) are always readable.
 */
export interface Scope {
  tenantId: string;
  allSites: boolean;
  siteIds: string[];
}

/** A signed-in user's access to one company. */
export interface Membership {
  tenantId: string;
  tenantName: string;
  role: Role;
  /** Branches this user may see: every branch for an owner, the assigned ones otherwise. */
  sites: Site[];
}

export interface User {
  id: number;
  email: string;
  name: string;
}

/** GET /api/me */
export interface Me {
  user: User;
  memberships: Membership[];
}

/**
 * What every source connector produces, and what ingestion stores.
 * Notes, emails, Gmail, WhatsApp and spreadsheets all become this shape.
 */
export interface SourceDocument {
  /** Stable id within a company and branch, e.g. "notes/cold-chain.md" or "gmail/ann@x.com/18c2f". Re-imports update it. */
  sourceKey: string;
  title: string;
  sourceType: SourceType;
  author: string | null;
  /** YYYY-MM-DD */
  date: string;
  text: string;
  /** The branch it belongs to; null or missing means the whole company. */
  siteId?: string | null;
}

/** A chunk found by retrieval, with the metadata needed to cite it. */
export interface RetrievedChunk {
  chunkId: number;
  title: string;
  sourceType: SourceType;
  author: string | null;
  /** Branch name, or null for a whole-company source. */
  branch: string | null;
  /** YYYY-MM-DD */
  date: string;
  content: string;
}

/** One numbered source shown under an answer. `number` matches the [n] markers in the text. */
export interface Citation {
  number: number;
  title: string;
  sourceType: SourceType;
  author: string | null;
  branch: string | null;
  date: string;
  outdated: boolean;
  snippet: string;
}

export interface ChatRequest {
  tenantId: string;
  /** Limit to one branch; omit for every branch the user may see. */
  siteId?: string;
  question: string;
}

export interface ChatResponse {
  answer: string;
  citations: Citation[];
  confidence: Confidence;
}

export interface ErrorResponse {
  error: string;
}

/** Result of one import (file upload, Gmail sync or CLI run). */
export interface ImportResult {
  /** New or changed documents that were embedded and saved. */
  imported: number;
  unchanged: number;
  removed: number;
  chunks: number;
}

export interface GmailAccount {
  account: string;
  /** Branch the emails go to; null means the whole company. */
  siteId: string | null;
  /** Gmail search filter chosen when connecting, e.g. "label:suppliers". */
  query: string;
  lastSyncedAt: string | null;
}

export interface GmailSyncResult extends ImportResult {
  /** Accounts whose access expired; they were removed and must connect again. */
  expired: string[];
}

/** GET /api/connectors */
export interface ConnectorStatus {
  gmail: { configured: boolean; accounts: GmailAccount[] };
  documents: Record<SourceType, number>;
}

/** One person in GET /api/team. */
export interface TeamMember {
  userId: number;
  email: string;
  name: string;
  role: Role;
  siteIds: string[];
}

/** GET /api/team (owners only) */
export interface Team {
  sites: Site[];
  members: TeamMember[];
}
