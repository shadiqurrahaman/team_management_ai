import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/current";

export const dynamic = "force-dynamic";

/** Every page in this group needs a signed-in user. The API routes check again on every request. */
export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  if (!(await currentUser())) redirect("/login");
  return children;
}
