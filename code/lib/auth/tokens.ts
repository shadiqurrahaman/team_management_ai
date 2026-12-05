/** Sign-in codes and session tokens. Only hashes are stored, so a database leak reveals neither. */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { AUTH } from "../config";

/** A random code like "042917" (leading zeros kept). */
export function generateCode(): string {
  return String(randomInt(0, 10 ** AUTH.codeDigits)).padStart(AUTH.codeDigits, "0");
}

/** The code is tied to the email, so a code sent to one person never works for another. */
export function hashCode(email: string, code: string): string {
  return sha256(`${email}:${code}`);
}

/** 32 random bytes for the session cookie. */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return sha256(token);
}

/** Constant-time comparison of two hex hashes. */
export function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Digits only, so "042 917" and "042-917" also work. */
export function cleanCode(input: string): string {
  return input.replace(/\D/g, "");
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
