/**
 * All settings in one place. Environment values are read lazily, so modules can be
 * imported (for example by unit tests) without a .env file.
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return value;
}

export const config = {
  databaseUrl: () => required("DATABASE_URL"),
  geminiApiKey: () => required("GEMINI_API_KEY"),
  groqApiKey: () => process.env.GROQ_API_KEY || undefined,
  geminiChatModel: () => process.env.GEMINI_CHAT_MODEL || "gemini-3.8-flash",
  groqChatModel: () => process.env.GROQ_CHAT_MODEL || "llama-3.3-70b-versatile",
  /** Google OAuth client for the Gmail connector. Optional: without it the Gmail card says "not set up". */
  googleClientId: () => process.env.GOOGLE_CLIENT_ID || undefined,
  googleClientSecret: () => process.env.GOOGLE_CLIENT_SECRET || undefined,
  /** 32 random bytes, base64. Encrypts stored Gmail refresh tokens. */
  tokenEncryptionKey: () => required("TOKEN_ENCRYPTION_KEY"),
  /** Resend API key for sign-in emails. Without it, local development prints codes to the terminal. */
  resendApiKey: () => process.env.RESEND_API_KEY || undefined,
  /** Sender of sign-in emails, e.g. "Branch Assistant <login@your-domain.com>" (a domain verified in Resend). */
  emailFrom: () => process.env.EMAIL_FROM || "Branch Assistant <onboarding@resend.dev>",
  isProduction: () => process.env.NODE_ENV === "production",
};

/** Working product name, shown in the header, emails and page titles. */
export const APP_NAME = "Branch Assistant";

export const AUTH = {
  /** Digits in an emailed sign-in code. */
  codeDigits: 6,
  codeLifetimeMinutes: 10,
  /** Wrong guesses allowed per code before it stops working. */
  maxAttempts: 5,
  /** Codes one email address may request per hour. */
  maxCodesPerHour: 5,
  sessionDays: 30,
  sessionCookie: "session",
} as const;

/**
 * Fixed on purpose: stored vectors only match query vectors from the same model and size.
 * Changing either means emptying the chunks table and re-running `npm run ingest`.
 * EMBEDDING_DIMENSIONS must equal vector(768) in db/schema.sql.
 */
export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768;

export const RETRIEVAL = {
  /** Candidates taken from each search method before fusion. */
  candidatesPerMethod: 20,
  /** Chunks passed to the model after fusion. */
  finalSources: 8,
  /** Standard Reciprocal Rank Fusion constant. */
  rrfK: 60,
} as const;

export const IMPORT_LIMITS = {
  /** Largest file accepted by the upload API (Vercel's request limit is 4.5 MB). */
  maxUploadBytes: 4 * 1024 * 1024,
  /** Most chunks one web request may embed; bigger imports go through `npm run ingest`. */
  maxChunksPerRequest: 400,
  /** Gmail messages fetched per account per sync. */
  gmailMessagesPerSync: 50,
  /** First Gmail sync looks back this many days. */
  gmailFirstSyncDays: 30,
} as const;

/** Sources older than this get a "may be outdated" note. */
export const OUTDATED_AFTER_MONTHS = 12;

export const DONT_KNOW = "I don't know based on the available sources.";
