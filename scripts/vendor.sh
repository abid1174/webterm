#!/bin/sh
# Copies the browser libraries and fonts from node_modules into web/vendor,
# where the Go server embeds them. Run after `npm install` when upgrading.
set -e
cd "$(dirname "$0")/.."
V=web/vendor
rm -rf "$V" && mkdir -p "$V/fonts"
cp node_modules/@xterm/xterm/lib/xterm.mjs node_modules/@xterm/xterm/css/xterm.css "$V/"
cp node_modules/@xterm/addon-fit/lib/addon-fit.mjs "$V/"
cp node_modules/@xterm/addon-unicode11/lib/addon-unicode11.mjs "$V/"
# Noto Sans Bengali as a variable font: weight 100-900 and width 62.5-100%,
# so Bangla can be condensed to fit its cells instead of shrunk.
cp node_modules/@fontsource-variable/noto-sans-bengali/files/noto-sans-bengali-bengali-wdth-normal.woff2 "$V/fonts/"
for w in 400 700; do
  cp "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-$w-normal.woff2" "$V/fonts/"
  cp "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-ext-$w-normal.woff2" "$V/fonts/"
done
cp node_modules/@fontsource-variable/noto-sans-bengali/LICENSE "$V/fonts/LICENSE-noto-sans-bengali" 2>/dev/null || true
cp node_modules/@fontsource/jetbrains-mono/LICENSE "$V/fonts/LICENSE-jetbrains-mono" 2>/dev/null || true
echo "vendored into $V"
