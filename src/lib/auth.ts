import { cookies } from "next/headers";

// Single-user auth.
// - Web UI: password login sets an HMAC-signed session cookie.
// - API / MCP: `Authorization: Bearer $TRKR_API_TOKEN`.
// - claude.ai connectors (no custom headers): /api/mcp/$TRKR_MCP_PATH_SECRET.

export const SESSION_COOKIE = "trkr_session";
const SESSION_DAYS = 90;

const enc = new TextEncoder();

async function hmac(data: string) {
  const secret = process.env.TRKR_SESSION_SECRET;
  if (!secret) throw new Error("TRKR_SESSION_SECRET is not set");
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return Buffer.from(sig).toString("base64url");
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

export async function createSessionValue() {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  return `${exp}.${await hmac(String(exp))}`;
}

export async function verifySessionValue(value: string | undefined) {
  if (!value) return false;
  const [exp, sig] = value.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(sig, await hmac(exp));
}

export function checkPassword(password: string) {
  const expected = process.env.TRKR_PASSWORD;
  return !!expected && safeEqual(password, expected);
}

export function checkBearer(req: Request) {
  const expected = process.env.TRKR_API_TOKEN;
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  return !!expected && !!token && safeEqual(token, expected);
}

/** API requests may use either a bearer token or the web session cookie. */
export async function isAuthorized(req: Request) {
  if (checkBearer(req)) return true;
  const store = await cookies();
  return verifySessionValue(store.get(SESSION_COOKIE)?.value);
}

export const sessionMaxAge = SESSION_DAYS * 86400;
