#!/usr/bin/env bash
set -euo pipefail

# Package & sign TDashcam Studio for Mac App Store (MAS)
# Required env vars for signed .pkg output:
#   MAS_APP_IDENTITY        e.g. "Apple Distribution: Your Name (TEAMID)" or "3rd Party Mac Developer Application: ..."
#   MAS_INSTALLER_IDENTITY  e.g. "3rd Party Mac Developer Installer: Your Name (TEAMID)"
#   MAS_PROVISION_PROFILE   path to .provisionprofile file
# Optional env vars for automatic upload to App Store Connect:
#   MAS_UPLOAD_ENABLED=true
#   MAS_ASC_KEY_ID          App Store Connect API Key ID
#   MAS_ASC_ISSUER_ID       App Store Connect Issuer ID
#   MAS_ASC_KEY_PATH        Path to AuthKey_<KEY_ID>.p8

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
TAURI_DIR="$ROOT_DIR/src-tauri"

APP_PATH="${1:-}"
OUT_PKG="${2:-$ROOT_DIR/dist-mas/TDashcamStudio-MAS.pkg}"

if [[ -z "$APP_PATH" || ! -d "$APP_PATH" ]]; then
  echo "Usage: $0 <path-to-TDashcam Studio.app> [output.pkg]" >&2
  exit 1
fi

echo "[MAS] Preparing app bundle: $APP_PATH"

# Defensive cleanup: ensure Direct-edition Node server resources are NEVER inside MAS .app
rm -rf "$APP_PATH/Contents/Resources/ai-server"
rm -f "$APP_PATH/Contents/Resources/server.js"

# Ensure Info.plist declares non-exempt encryption flag (avoids export compliance prompt on every upload)
/usr/libexec/PlistBuddy -c "Delete :ITSAppUsesNonExemptEncryption" "$APP_PATH/Contents/Info.plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :ITSAppUsesNonExemptEncryption bool false" "$APP_PATH/Contents/Info.plist"

if [[ -n "${MAS_PROVISION_PROFILE:-}" && -f "${MAS_PROVISION_PROFILE}" ]]; then
  echo "[MAS] Embedding provisioning profile..."
  cp "$MAS_PROVISION_PROFILE" "$APP_PATH/Contents/embedded.provisionprofile"
fi

if [[ -z "${MAS_APP_IDENTITY:-}" || -z "${MAS_INSTALLER_IDENTITY:-}" ]]; then
  echo "[MAS] MAS_APP_IDENTITY / MAS_INSTALLER_IDENTITY not set; skipping codesign and .pkg creation."
  exit 0
fi

mkdir -p "$(dirname "$OUT_PKG")"

# 1. Sign bundled FFmpeg sidecar with sandbox inheritance entitlement
FFMPEG_BIN="$APP_PATH/Contents/MacOS/ffmpeg"
if [[ -f "$FFMPEG_BIN" ]]; then
  echo "[MAS] Signing bundled ffmpeg with Entitlements.ffmpeg.plist..."
  codesign --force --timestamp --options runtime \
    --entitlements "$TAURI_DIR/Entitlements.ffmpeg.plist" \
    --sign "$MAS_APP_IDENTITY" \
    "$FFMPEG_BIN"
fi

# 2. Sign any nested frameworks/dylibs if present
if [[ -d "$APP_PATH/Contents/Frameworks" ]]; then
  find "$APP_PATH/Contents/Frameworks" -maxdepth 2 \( -name "*.dylib" -o -name "*.framework" \) -print0 | \
    while IFS= read -r -d '' item; do
      codesign --force --timestamp --options runtime --sign "$MAS_APP_IDENTITY" "$item"
    done
fi

# 3. Sign main .app bundle with App Sandbox entitlements
echo "[MAS] Signing main .app bundle with Entitlements.mas.plist..."
codesign --force --timestamp --options runtime \
  --entitlements "$TAURI_DIR/Entitlements.mas.plist" \
  --sign "$MAS_APP_IDENTITY" \
  "$APP_PATH"

echo "[MAS] Verifying codesign..."
codesign --verify --deep --strict --verbose=2 "$APP_PATH"

# 4. Build signed Mac App Store installer .pkg
echo "[MAS] Building signed .pkg -> $OUT_PKG"
productbuild \
  --component "$APP_PATH" /Applications \
  --sign "$MAS_INSTALLER_IDENTITY" \
  "$OUT_PKG"

echo "[MAS] Verifying .pkg signature..."
pkgutil --check-signature "$OUT_PKG"

# 5. Optional automatic upload to App Store Connect via API Key
if [[ "${MAS_UPLOAD_ENABLED:-false}" == "true" ]]; then
  if [[ -n "${MAS_ASC_KEY_ID:-}" && -n "${MAS_ASC_ISSUER_ID:-}" && -n "${MAS_ASC_KEY_PATH:-}" ]]; then
    echo "[MAS] Uploading .pkg to App Store Connect..."
    mkdir -p "$HOME/.appstoreconnect/private_keys"
    cp "$MAS_ASC_KEY_PATH" "$HOME/.appstoreconnect/private_keys/AuthKey_${MAS_ASC_KEY_ID}.p8"
    xcrun altool --upload-package "$OUT_PKG" \
      --type macos \
      --apiKey "$MAS_ASC_KEY_ID" \
      --apiIssuer "$MAS_ASC_ISSUER_ID"
    echo "[MAS] Upload to App Store Connect completed!"
  else
    echo "[MAS] MAS_UPLOAD_ENABLED=true but API key secrets are missing; skipping upload."
  fi
fi
