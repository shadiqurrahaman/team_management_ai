/** Shared helpers for API route handlers. */
import {
  AccessDeniedError,
  ImportTooLargeError,
  InvalidInputError,
  InvalidUploadError,
  RateLimitError,
  TooManyAttemptsError,
  UnauthorizedError,
} from "./errors";
import type { ErrorResponse } from "./types";

export function apiError(message: string, status: number): Response {
  return Response.json({ error: message } satisfies ErrorResponse, { status });
}

/** Turns known errors into clear messages; logs the rest and hides their details. */
export function handleRouteError(error: unknown, route: string): Response {
  if (error instanceof RateLimitError) {
    return apiError("The free AI quota is used up for the moment. Wait a minute and try again.", 429);
  }
  if (error instanceof UnauthorizedError) return apiError("Please sign in again.", 401);
  if (error instanceof AccessDeniedError) return apiError(error.message, 403);
  if (error instanceof InvalidInputError) return apiError(error.message, 400);
  if (error instanceof TooManyAttemptsError) return apiError(error.message, 429);
  if (error instanceof ImportTooLargeError) return apiError(error.message, 413);
  if (error instanceof InvalidUploadError) return apiError(error.message, 422);
  console.error(`${route} failed:`, error);
  return apiError("Something went wrong. Please try again.", 500);
}

/** Reads JSON from a request, or null when the body is not JSON. */
export function readJson(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}
