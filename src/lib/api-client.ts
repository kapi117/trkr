/**
 * Browser client for the tool registry. The session cookie authorizes the request.
 * Returns `data` on success, throws Error(message) otherwise.
 */
export async function callTool<T = unknown>(name: string, input: unknown = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/tools/${encodeURIComponent(name)}`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input ?? {}),
    });
  } catch {
    throw new Error("Can't reach the server. Check your connection.");
  }

  const body = (await res.json().catch(() => null)) as { data?: T; error?: unknown } | null;

  if (res.status === 401 && typeof window !== "undefined") {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.assign(`/login?next=${next}`);
    throw new Error("Session expired. Sign in again.");
  }
  if (!res.ok || !body || body.error) {
    const msg = typeof body?.error === "string" ? body.error : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return body.data as T;
}
