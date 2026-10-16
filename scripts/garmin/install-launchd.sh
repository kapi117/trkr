#!/usr/bin/env bash
# Install (or remove) a macOS LaunchAgent that runs the Garmin sync every 3 hours.
#
#   scripts/garmin/install-launchd.sh              install and start
#   scripts/garmin/install-launchd.sh --uninstall  stop and remove
#   scripts/garmin/install-launchd.sh --status     show state and the last log lines
#
# Reads TRKR_URL and TRKR_API_TOKEN from ~/.config/trkr/env (written by login.py).
# Logs: ~/Library/Logs/trkr-garmin.log
set -euo pipefail

LABEL="com.trkr.garmin-sync"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/trkr-garmin.log"
INTERVAL=10800 # seconds (3 hours)
DOMAIN="gui/$(id -u)"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SYNC="$HERE/sync.py"

case "${1:-install}" in
  --uninstall)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    rm -f "$PLIST"
    echo "Removed $LABEL"
    exit 0
    ;;
  --status)
    launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -E "state|last exit|runs|run interval" || echo "$LABEL is not loaded"
    echo "--- last log lines ($LOG)"
    tail -n 15 "$LOG" 2>/dev/null || echo "(no log yet)"
    exit 0
    ;;
  install) ;;
  *) echo "usage: $0 [--uninstall|--status]" >&2; exit 2 ;;
esac

UV="$(command -v uv || true)"
[ -n "$UV" ] || { echo "uv not found. Install it: brew install uv" >&2; exit 1; }
[ -f "$HOME/.config/trkr/env" ] || echo "warning: ~/.config/trkr/env is missing. Run 'uv run scripts/garmin/login.py' first (it writes it)." >&2

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$UV</string>
    <string>run</string>
    <string>--quiet</string>
    <string>$SYNC</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$(dirname "$UV"):/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>StartInterval</key><integer>$INTERVAL</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLIST

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl bootstrap "$DOMAIN" "$PLIST"
echo "Installed $LABEL: runs now, then every 3 hours. Log: $LOG"
echo "Check:     $0 --status"
echo "Remove:    $0 --uninstall"
