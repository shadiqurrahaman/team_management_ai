import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { isEmailConfigured } from "@/lib/auth/email";
import { currentUser } from "@/lib/auth/current";
import { APP_NAME, config } from "@/lib/config";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  // Only local development without an email service prints codes to the terminal.
  const devHint = !isEmailConfigured() && !config.isProduction();
  return (
    <main className="page login">
      <h1>{APP_NAME}</h1>
      <LoginForm devHint={devHint} />
    </main>
  );
}
