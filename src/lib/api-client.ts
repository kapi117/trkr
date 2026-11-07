/** A failed tool call. status is null when the server was never reached (offline, timeout). */
export class ToolCallError extends Error {
  constructor(
    message: string,
    public status: number | null,
  ) {
    super(message);
  }
}

/** True when the request never got an answer, so trying again later can work. */
export const isNetworkError = (e: unknown) =>
  e instanceof ToolCallError && (e.status == null || e.status >= 500 || e.status === 408 || e.status === 429);

type Options = {
  /** Give up after this long (a weak gym signal can hang a request). Off by default. */
  timeoutMs?: number;
  /** Send the browser to /login on 401. Off for background sync, which must not navigate. */
  redirectOnAuth?: boolean;
};

/**
 * Browser client for the tool registry. The session cookie authorizes the request.
 * Returns `data` on success, throws ToolCallError(message) otherwise.
 */
export async function callTool<T = unknown>(name: string, input: unknown = {}, opts: Options = {}): Promise<T> {
  const { timeoutMs, redirectOnAuth = true } = opts;
  let res: Response;
  try {
    res = await fetch(`/api/v1/tools/${encodeURIComponent(name)}`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input ?? {}),
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch {
    throw new ToolCallError("Can't reach the server. Check your connection.", null);
  }

  let body: { data?: T; error?: unknown } | null;
  try {
    body = (await res.json()) as typeof body;
  } catch {
    // A timeout mid-body, or a captive portal page instead of JSON
    if (res.ok) throw new ToolCallError("Can't reach the server. Check your connection.", null);
    body = null;
  }

  if (res.status === 401) {
    if (redirectOnAuth && typeof window !== "undefined") {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.assign(`/login?next=${next}`);
    }
    throw new ToolCallError("Session expired. Sign in again.", 401);
  }
  if (!res.ok || !body || body.error) {
    const msg = typeof body?.error === "string" ? body.error : `Request failed (${res.status})`;
    throw new ToolCallError(msg, res.ok ? 500 : res.status);
  }
  return body.data as T;
}
