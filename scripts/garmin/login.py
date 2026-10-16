# /// script
# requires-python = ">=3.12"
# dependencies = ["garminconnect==0.3.19", "curl_cffi"]
# ///
"""One-time interactive Garmin login. Run on your own machine (home IP):

    uv run scripts/garmin/login.py

Asks for email, password and the MFA code if Garmin sends one. The password is
used once and never stored. The resulting session tokens are uploaded to trkr
(encrypted at rest) so scheduled syncs can resume without a password.
"""

import getpass
import os
import sys

from trkr_garmin import ENV_FILE, Trkr, TrkrError, get_setting


def ensure_env() -> None:
    """Make sure TRKR_URL and TRKR_API_TOKEN are known; offer to write ~/.config/trkr/env."""
    url, token = get_setting("TRKR_URL"), get_setting("TRKR_API_TOKEN")
    if url and token:
        print(f"Using TRKR_URL={url}")
        return
    print("TRKR_URL / TRKR_API_TOKEN not found in the environment or " + str(ENV_FILE))
    url = url or input("trkr URL (e.g. https://trkr.vercel.app): ").strip()
    token = token or getpass.getpass("TRKR_API_TOKEN (input hidden): ").strip()
    if not url or not token:
        sys.exit("Both values are required.")
    os.environ["TRKR_URL"], os.environ["TRKR_API_TOKEN"] = url, token
    if input(f"Save them to {ENV_FILE} (mode 600) for scheduled syncs? [Y/n] ").strip().lower() in ("", "y", "yes"):
        ENV_FILE.parent.mkdir(parents=True, exist_ok=True)
        ENV_FILE.write_text(f"TRKR_URL={url}\nTRKR_API_TOKEN={token}\n")
        ENV_FILE.chmod(0o600)
        print(f"Wrote {ENV_FILE}")


def main() -> int:
    ensure_env()
    trkr = Trkr()
    try:
        trkr.call("garmin_status", retries=0)
    except TrkrError as e:
        print(f"Cannot reach trkr: {e}")
        return 1

    from garminconnect import Garmin, GarminConnectAuthenticationError, GarminConnectTooManyRequestsError

    email = os.environ.get("GARMIN_EMAIL") or input("Garmin email: ").strip()
    password = getpass.getpass("Garmin password (input hidden, never stored): ")
    g = Garmin(email, password, prompt_mfa=lambda: input("Garmin MFA code: ").strip())
    try:
        g.login()
    except GarminConnectTooManyRequestsError as e:
        print(f"Garmin is rate limiting logins: {e}\nWait 15-30 minutes and try again.")
        return 1
    except GarminConnectAuthenticationError as e:
        print(f"Login failed: {e}")
        return 1
    except Exception as e:  # blocked network, Cloudflare challenge, library breakage
        print(f"Login failed ({type(e).__name__}): {e}\nSee docs/GARMIN.md, 'Failure modes'.")
        return 1
    finally:
        password = ""

    print(f"Logged in as {g.full_name or g.display_name}")
    trkr.call("garmin_save_tokens", {"tokens": g.client.dumps()})
    print("Tokens uploaded to trkr (encrypted at rest).")

    print("Running a first 7 day sync...")
    from trkr_garmin import run_sync

    res = run_sync(days=7)
    print(f"status={res.status}", res.error or "", res.summary.get("pushed", ""))
    print("Done. Check Settings in trkr, or: uv run scripts/garmin/sync.py --dry-run -v")
    return 0 if res.status in ("ok", "partial") else 1


if __name__ == "__main__":
    sys.exit(main())
