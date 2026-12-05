/** Encrypts secrets (Gmail refresh tokens) before they are stored in the database. */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { config } from "./config";

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";

function key(): Buffer {
  const key = Buffer.from(config.tokenEncryptionKey(), "base64");
  if (key.length !== 32) {
    throw new Error(
      "TOKEN_ENCRYPTION_KEY must be 32 random bytes in base64. Create one with: " +
        `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`,
    );
  }
  return key;
}

/** Returns "v1:<iv>:<tag>:<ciphertext>" (base64 parts). */
export function encryptSecret(plainText: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), encrypted].map((part) => (typeof part === "string" ? part : part.toString("base64"))).join(":");
}

export function decryptSecret(sealed: string): string {
  const [version, iv, tag, encrypted] = sealed.split(":");
  if (version !== VERSION || !iv || !tag || !encrypted) throw new Error("Unknown secret format");
  const decipher = createDecipheriv(ALGORITHM, key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64")), decipher.final()]).toString("utf8");
}
