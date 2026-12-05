/** The signed-in user for the current request (reads the session cookie). Server only. */
import { cookies } from "next/headers";
import { AUTH } from "../config";
import { UnauthorizedError } from "../errors";
import type { Membership, User } from "../types";
import { findMembership } from "./access";
import { getSessionUser, loadMemberships } from "./sessions";

export interface Access {
  user: User;
  memberships: Membership[];
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(AUTH.sessionCookie)?.value;
  return token ? getSessionUser(token) : null;
}

/** The user and their companies, or UnauthorizedError (401) when not signed in. */
export async function requireAccess(): Promise<Access> {
  const user = await currentUser();
  if (!user) throw new UnauthorizedError();
  return { user, memberships: await loadMemberships(user.id) };
}

/** The user's membership in one company, or 401 / 403. */
export async function requireMembership(tenantId: string): Promise<{ user: User; membership: Membership }> {
  const { user, memberships } = await requireAccess();
  return { user, membership: findMembership(memberships, tenantId) };
}

/** httpOnly: scripts cannot read it. SameSite=Lax: other sites cannot send it with their POSTs. */
export function sessionCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    maxAge: AUTH.sessionDays * 24 * 60 * 60,
  };
}
