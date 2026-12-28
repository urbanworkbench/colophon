#!/bin/bash
# Builds Colophon.app — a native Mac wrapper around the web app — using the
# Swift toolchain from the Xcode command line tools (no Xcode project needed).
set -euo pipefail

MAC_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$MAC_DIR/.." && pwd)"
BUILD_DIR="$MAC_DIR/build"
APP="$BUILD_DIR/Colophon.app"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web"

cp "$MAC_DIR/Info.plist" "$APP/Contents/Info.plist"
printf 'APPL????' > "$APP/Contents/PkgInfo"

# Bundle the web app as-is.
for item in index.html styles.css favicon.png apple-touch-icon.png js fonts; do
  cp -R "$ROOT/$item" "$APP/Contents/Resources/web/"
done

ARCH="$(uname -m)"
SDK="$(xcrun --show-sdk-path)"

# App icon from the project's favicon (built directly, since iconutil is
# unreliable on recent macOS releases).
swiftc -O -swift-version 5 -target "${ARCH}-apple-macos13.0" -sdk "$SDK" \
  -framework CoreGraphics -framework ImageIO -framework UniformTypeIdentifiers \
  "$MAC_DIR/tools/MakeIcns.swift" \
  -o "$BUILD_DIR/makeicns"
"$BUILD_DIR/makeicns" "$ROOT/favicon.png" "$APP/Contents/Resources/AppIcon.icns"

swiftc -O -swift-version 5 \
  -target "${ARCH}-apple-macos13.0" \
  -sdk "$SDK" \
  -framework AppKit -framework WebKit -framework UniformTypeIdentifiers -framework ImageIO -framework CoreGraphics \
  "$MAC_DIR"/Sources/*.swift \
  -o "$APP/Contents/MacOS/Colophon"

# Ad-hoc signature so the app runs locally without a developer account.
# Newly written bundle files can carry provenance xattrs for a moment; clear
# them and retry briefly until codesign accepts the bundle.
sleep 2
SIGNED=0
for attempt in 1 2 3 4 5; do
  xattr -cr "$APP" 2>/dev/null || true
  if codesign --force --sign - "$APP" 2>/dev/null; then
    SIGNED=1
    break
  fi
  sleep 2
done
if [ "$SIGNED" -ne 1 ]; then
  echo "warning: ad-hoc codesign failed; the app may still open locally" >&2
fi

echo "Built $APP"
