"use client";

import { useState, type FormEvent } from "react";
import type { ErrorResponse } from "@/lib/types";

/** Two steps: enter your email, then the 6-digit code that was emailed to you. */
export function LoginForm({ devHint }: { devHint: boolean }) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post(url: string, body: object): Promise<string | null> {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return null;
    const data = (await res.json().catch(() => ({ error: "Something went wrong." }))) as ErrorResponse;
    return data.error;
  }

  async function sendCode(event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const failure = await post("/api/auth/request-code", { email });
      if (failure) setError(failure);
      else {
        setStep("code");
        setCode("");
      }
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const failure = await post("/api/auth/verify", { email, code });
      if (failure) setError(failure);
      else window.location.href = "/";
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card login-card">
      {step === "email" ? (
        <form onSubmit={(e) => void sendCode(e)}>
          <h2>Sign in</h2>
          <p className="muted">Enter your work email. We will email you a 6-digit code.</p>
          <label className="field">
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus />
          </label>
          <button className="primary" type="submit" disabled={busy || !email.trim()}>
            {busy ? "Sending…" : "Send code"}
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => void verify(e)}>
          <h2>Check your email</h2>
          <p className="muted">
            If <strong>{email}</strong> has access, a code is on its way. It works for 10 minutes.
          </p>
          {devHint && (
            <p className="notice">Development mode: no email service is set up, so the code is printed in the server terminal.</p>
          )}
          <label className="field">
            <span>Code</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              required
              autoFocus
            />
          </label>
          <div className="actions">
            <button className="primary" type="submit" disabled={busy || !code.trim()}>
              {busy ? "Checking…" : "Sign in"}
            </button>
            <button type="button" onClick={() => void sendCode()} disabled={busy}>
              Send a new code
            </button>
            <button type="button" className="link-button" onClick={() => setStep("email")} disabled={busy}>
              Use another email
            </button>
          </div>
        </form>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
