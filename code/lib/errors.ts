/** An outside API call failed (network, timeout, HTTP error or an unexpected response). */
export class ProviderError extends Error {
  override name = "ProviderError";

  constructor(
    message: string,
    /** HTTP status, when the provider answered. */
    readonly status?: number,
  ) {
    super(message);
  }
}

/** A provider refused the call because a free-tier quota was used up. */
export class RateLimitError extends ProviderError {
  override name = "RateLimitError";
}

/** A connected account's access was revoked or expired; the user must connect it again. */
export class ConnectionExpiredError extends Error {
  override name = "ConnectionExpiredError";
}

/** An uploaded file cannot be read (wrong type, broken file, no content). The message is shown to the user. */
export class InvalidUploadError extends Error {
  override name = "InvalidUploadError";
}

/** An upload or import would create more chunks than one web request can embed. */
export class ImportTooLargeError extends Error {
  override name = "ImportTooLargeError";
}

/** No valid session: the user must sign in. */
export class UnauthorizedError extends Error {
  override name = "UnauthorizedError";
}

/** Signed in, but not allowed to do this (wrong company, branch or role). The message is shown to the user. */
export class AccessDeniedError extends Error {
  override name = "AccessDeniedError";
}

/** A request is well-formed JSON but its values are not allowed. The message is shown to the user. */
export class InvalidInputError extends Error {
  override name = "InvalidInputError";
}

/** Too many sign-in attempts in a short time. The message is shown to the user. */
export class TooManyAttemptsError extends Error {
  override name = "TooManyAttemptsError";
}
