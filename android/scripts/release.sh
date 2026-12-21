#!/usr/bin/env bash
# Build the signed release APK, verify its certificate, publish it to public/trkr.apk and
# rewrite src/lib/app-version.ts (served by /api/app/latest).
# Usage: android/scripts/release.sh "release notes"
set -euo pipefail

NOTES="${1:?usage: release.sh \"release notes\"}"
# SHA-256 of your release signing certificate. Optional: when set, a build signed with any other key is refused.
EXPECTED_CERT="${TRKR_ANDROID_CERT_SHA256:-}"

HERE="$(cd "$(dirname "$0")" && pwd)"
ANDROID="$(cd "$HERE/.." && pwd)"
ROOT="$(cd "$ANDROID/.." && pwd)"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"

GRADLE="$ANDROID/app/build.gradle.kts"
VERSION_CODE="$(sed -nE 's/^[[:space:]]*versionCode = ([0-9]+).*/\1/p' "$GRADLE" | head -1)"
VERSION_NAME="$(sed -nE 's/^[[:space:]]*versionName = "([^"]+)".*/\1/p' "$GRADLE" | head -1)"
[ -n "$VERSION_CODE" ] && [ -n "$VERSION_NAME" ] || { echo "cannot read version from $GRADLE" >&2; exit 1; }

APKSIGNER="$(ls -d "$ANDROID_HOME"/build-tools/*/apksigner 2>/dev/null | sort -V | tail -1)"
[ -x "$APKSIGNER" ] || { echo "apksigner not found under $ANDROID_HOME/build-tools" >&2; exit 1; }

cert_of() { "$APKSIGNER" verify --print-certs "$1" | sed -nE 's/^Signer #1 certificate SHA-256 digest: ([0-9a-f]+).*/\1/p' | head -1; }

OUT="$ANDROID/app/build/outputs/apk/release/app-release.apk"
DEST="$ROOT/public/trkr.apk"

echo "Building trkr $VERSION_NAME ($VERSION_CODE)"
(cd "$ANDROID" && ./gradlew assembleRelease -q)
[ -f "$OUT" ] || { echo "release APK missing: $OUT" >&2; exit 1; }

NEW_CERT="$(cert_of "$OUT")"
[ -n "$NEW_CERT" ] || { echo "release APK is unsigned (keystore credentials missing)" >&2; exit 1; }
[ -z "$EXPECTED_CERT" ] || [ "$NEW_CERT" = "$EXPECTED_CERT" ] || { echo "certificate mismatch: $NEW_CERT, expected $EXPECTED_CERT" >&2; exit 1; }
if [ -f "$DEST" ]; then
  OLD_CERT="$(cert_of "$DEST")"
  [ "$OLD_CERT" = "$NEW_CERT" ] || { echo "certificate differs from current public/trkr.apk ($OLD_CERT)" >&2; exit 1; }
fi
echo "Certificate OK: $NEW_CERT"

cp "$OUT" "$DEST"
SHA="$(shasum -a 256 "$DEST" | cut -d' ' -f1)"
SIZE="$(stat -f%z "$DEST" 2>/dev/null || stat -c%s "$DEST")"

ESCAPED="$(printf '%s' "$NOTES" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')"
printf 'export const APP_VERSION = { versionCode: %s, versionName: "%s", notes: "%s", sha256: "%s", sizeBytes: %s } as const;\n' \
  "$VERSION_CODE" "$VERSION_NAME" "$ESCAPED" "$SHA" "$SIZE" > "$ROOT/src/lib/app-version.ts"

echo "Published $DEST ($SIZE bytes, sha256 $SHA)"
echo "Wrote src/lib/app-version.ts. Next: commit and deploy."
