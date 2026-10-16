# /// script
# requires-python = ">=3.12"
# dependencies = ["garminconnect==0.3.19", "curl_cffi"]
# ///
"""Sync Garmin Connect into trkr using the saved session (no password).

    uv run scripts/garmin/sync.py              # last 3 days
    uv run scripts/garmin/sync.py --days 90    # backfill
    uv run scripts/garmin/sync.py --dry-run -v # pull and print, push nothing
"""

import sys

from trkr_garmin import cli

if __name__ == "__main__":
    sys.exit(cli())
