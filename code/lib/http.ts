import { ProviderError, RateLimitError } from "./errors";

interface RequestOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  /** A plain object is sent as JSON; URLSearchParams is sent as a form. */
  body?: unknown;
  /** How many times to wait and retry after HTTP 429. Keep 0 on the request path, where speed matters. */
  retries?: number;
  timeoutMs?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Calls a JSON API and returns the parsed body. Maps failures to ProviderError / RateLimitError. */
export async function requestJson(url: string, options: RequestOptions = {}): Promise<unknown> {
  const { method = "GET", headers = {}, body, retries = 0, timeoutMs = 30_000 } = options;
  const host = new URL(url).host;
  const isForm = body instanceof URLSearchParams;
  const init: RequestInit = {
    method,
    headers: body === undefined ? headers : { "Content-Type": isForm ? "application/x-www-form-urlencoded" : "application/json", ...headers },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  };

  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw new ProviderError(`Request to ${host} failed: ${(error as Error).message}`);
    }

    if (response.ok) return response.status === 204 ? null : response.json();

    const detail = (await response.text()).slice(0, 300);
    if (response.status !== 429) {
      throw new ProviderError(`${host} returned HTTP ${response.status}: ${detail}`, response.status);
    }
    if (attempt >= retries) {
      throw new RateLimitError(`${host} rate limit reached: ${detail}`, 429);
    }
    await sleep(15_000 * (attempt + 1)); // free-tier quotas reset per minute
  }
}

/** POSTs JSON and returns the parsed JSON body. */
export function postJson(url: string, body: unknown, options: Omit<RequestOptions, "method" | "body"> = {}) {
  return requestJson(url, { ...options, method: "POST", body });
}
