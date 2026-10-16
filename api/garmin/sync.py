"""Vercel cron entry point for the Garmin sync: GET /api/garmin/sync?days=3

Authorized with `Authorization: Bearer $CRON_SECRET` (what Vercel cron sends once
CRON_SECRET is set in the project env) or `Bearer $TRKR_API_TOKEN` (manual runs).
Runs the same code as scripts/garmin/sync.py, then pushes through trkr's REST tools.
"""

import hmac
import json
import os
import sys
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "scripts", "garmin"))

import trkr_garmin  # noqa: E402


def _authorized(header: str) -> bool:
    token = header[7:] if header.startswith("Bearer ") else ""
    if not token:
        return False
    secrets = [s for s in (os.environ.get("CRON_SECRET"), os.environ.get("TRKR_API_TOKEN")) if s]
    return any(hmac.compare_digest(token.encode(), s.encode()) for s in secrets)


def _probe_garmin() -> dict:
    """Can this network reach Garmin's token endpoint? Sends one deliberately invalid refresh token.

    HTTP 400/401 with a JSON body means Garmin answered (not blocked). 403 or an HTML
    body (Cloudflare challenge) means this IP range is blocked.
    """
    try:
        from garminconnect.client import DI_CLIENT_IDS, Client

        c = Client()
        cid = DI_CLIENT_IDS[0]
        r = c._di_token_post(cid, "application/json", {"grant_type": "refresh_token", "client_id": cid, "refresh_token": "invalid"})
        body = (r.text or "")[:160].replace("\n", " ")
        return {"status": r.status_code, "content_type": r.headers.get("content-type"), "body": body}
    except Exception as e:
        return {"error": f"{type(e).__name__}: {str(e)[:200]}"}


def _probe() -> dict:
    """Runtime check without touching Garmin or trkr: are the libraries importable here?"""
    out: dict = {"python": sys.version.split()[0], "platform": sys.platform}
    for mod in ("garminconnect", "curl_cffi"):
        try:
            m = __import__(mod)
            out[mod] = getattr(m, "__version__", "ok")
        except Exception as e:
            out[mod] = f"import failed: {type(e).__name__}: {e}"
    try:
        from curl_cffi import requests as cffi

        out["curl_cffi_request_class"] = bool(cffi.Session)
    except Exception as e:
        out["curl_cffi_request_class"] = f"failed: {e}"
    out["garmin_reachability"] = _probe_garmin()
    out["trkr_url_resolves_to"] = os.environ.get("TRKR_URL") or os.environ.get("VERCEL_PROJECT_PRODUCTION_URL")
    return out


class handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: dict) -> None:
        data = json.dumps(body, default=str).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if not _authorized(self.headers.get("Authorization", "")):
            return self._send(401, {"error": "Unauthorized"})
        qs = parse_qs(urlparse(self.path).query)
        if qs.get("probe"):
            return self._send(200, _probe())
        try:
            days = max(1, min(int(qs.get("days", ["3"])[0]), 30))
        except ValueError:
            return self._send(400, {"error": "days must be an integer"})
        logs: list[str] = []
        try:
            res = trkr_garmin.run_sync(days=days, log=logs.append)
        except BaseException as e:  # SystemExit from missing config included
            return self._send(500, {"status": "error", "error": f"{type(e).__name__}: {e}", "log": logs})
        code = 200 if res.status in ("ok", "partial") else 502
        return self._send(code, {"status": res.status, "error": res.error, "summary": res.summary, "log": logs})

    do_POST = do_GET
