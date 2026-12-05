/** Sends sign-in codes by email through Resend (free tier: https://resend.com). */
import { APP_NAME, AUTH, config } from "../config";
import { postJson } from "../http";

export function isEmailConfigured(): boolean {
  return Boolean(config.resendApiKey());
}

/**
 * Emails a sign-in code. Without RESEND_API_KEY, local development prints the code to the
 * server terminal instead, so the app can be tried without an email account. Production
 * never does that: it refuses to start a sign-in.
 */
export async function sendLoginCode(email: string, code: string): Promise<void> {
  const apiKey = config.resendApiKey();
  if (!apiKey) {
    if (config.isProduction()) throw new Error("Sign-in email is not set up (RESEND_API_KEY).");
    console.info(`[dev] ${APP_NAME} sign-in code for ${email}: ${code}`);
    return;
  }

  await postJson(
    "https://api.resend.com/emails",
    {
      from: config.emailFrom(),
      to: [email],
      subject: `${code} is your ${APP_NAME} sign-in code`,
      text: [
        `Your ${APP_NAME} sign-in code is: ${code}`,
        "",
        `It works for ${AUTH.codeLifetimeMinutes} minutes. If you did not try to sign in, you can ignore this email.`,
      ].join("\n"),
    },
    { headers: { Authorization: `Bearer ${apiKey}` }, timeoutMs: 15_000 },
  );
}
