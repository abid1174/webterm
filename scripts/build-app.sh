#!/bin/sh
# Builds "Bangla Terminal.app" into build/.
#
#   sh scripts/build-app.sh                # build for this Mac
#   sh scripts/build-app.sh --install      # build and copy to /Applications
#   sh scripts/build-app.sh --release      # universal (Apple Silicon + Intel) build, zipped for GitHub
#
# VERSION=1.2.3 sets the version (the release workflow passes the git tag).
set -e
cd "$(dirname "$0")/.."

NAME="Bangla Terminal"
VERSION="${VERSION:-0.2.0}"
APP="build/$NAME.app"
BIN="$APP/Contents/MacOS/bangla-terminal"
export MACOSX_DEPLOYMENT_TARGET=11.0

INSTALL=false
RELEASE=false
for arg in "$@"; do
  case "$arg" in
    --install) INSTALL=true ;;
    --release) RELEASE=true ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

# Hides the C++ compiler warnings from the webview library.
quiet() { grep -v -E 'warning: identifier|webview\.h|In file included|^# github.com/webview' || true; }

build_arch() { # $1 = Go arch, $2 = clang arch, $3 = output
  CGO_ENABLED=1 GOOS=darwin GOARCH="$1" CC="clang -arch $2" CXX="clang++ -arch $2" \
    go build -trimpath -ldflags "-s -w" -o "$3" . 2>&1 | quiet
  [ -f "$3" ] || { echo "build for $1 failed" >&2; exit 1; }
}

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

if $RELEASE; then
  echo "Building universal binary (Apple Silicon + Intel)..."
  build_arch arm64 arm64 build/bangla-terminal-arm64
  build_arch amd64 x86_64 build/bangla-terminal-amd64
  lipo -create -output "$BIN" build/bangla-terminal-arm64 build/bangla-terminal-amd64
  rm build/bangla-terminal-arm64 build/bangla-terminal-amd64
else
  echo "Building binary..."
  CGO_ENABLED=1 go build -trimpath -ldflags "-s -w" -o "$BIN" . 2>&1 | quiet
  [ -f "$BIN" ] || { echo "build failed" >&2; exit 1; }
fi

echo "Making icon..."
[ -f assets/icon.png ] || swift scripts/make-icon.swift assets/icon.png
ICONSET="build/AppIcon.iconset"
rm -rf "$ICONSET" && mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s assets/icon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) assets/icon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"
rm -rf "$ICONSET"

cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>io.github.abid1174.bangla-terminal</string>
  <key>CFBundleExecutable</key><string>bangla-terminal</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>$MACOSX_DEPLOYMENT_TARGET</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
  <key>NSHighResolutionCapable</key><true/>
  <!-- The window talks to its own server on 127.0.0.1 over plain HTTP. -->
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict>
</plist>
EOF

# Ad-hoc signature: required to run on Apple Silicon. It is not notarized, so
# on other Macs Gatekeeper blocks the first launch (see README, "Install").
codesign --force --deep --sign - "$APP"
echo "Built: $APP ($(lipo -archs "$BIN"))"

if $RELEASE; then
  ZIP="build/Bangla-Terminal-$VERSION-macOS.zip"
  rm -f "$ZIP"
  ditto -c -k --keepParent "$APP" "$ZIP" # keeps the bundle and its signature intact
  echo "Zipped: $ZIP"
fi

if $INSTALL; then
  rm -rf "/Applications/$NAME.app"
  cp -R "$APP" /Applications/
  echo "Installed: /Applications/$NAME.app"
fi
