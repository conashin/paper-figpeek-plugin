#!/usr/bin/env bash
# Builds installable packages for both browsers into ./dist:
#   dist/chrome/   + dist/figpeek-chrome-<version>.zip   (Chrome, Edge, Brave …)
#   dist/firefox/  + dist/figpeek-firefox-<version>.xpi  (Firefox)
#   dist/figpeek-native-host-<version>.zip                (optional Firefox helper
#                                                          for opening local PDFs)
# Requires ./pdfjs (run scripts/setup-pdfjs.sh first) and zip.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[ -f pdfjs/web/viewer.html ] || { echo "pdfjs/ missing: run scripts/setup-pdfjs.sh" >&2; exit 1; }

version() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$1"; }
V="$(version manifest.json)"
VF="$(version firefox/manifest.json)"
[ "$V" = "$VF" ] || { echo "version mismatch: manifest.json $V vs firefox/manifest.json $VF" >&2; exit 1; }

SHARED=(figpeek pdfjs icons)
rm -rf dist
mkdir -p dist/chrome dist/firefox
cp -R "${SHARED[@]}" manifest.json background.js dist/chrome/
cp -R "${SHARED[@]}" dist/firefox/
cp firefox/manifest.json firefox/background.js dist/firefox/

(cd dist/chrome && zip -qr "../figpeek-chrome-$V.zip" .)
(cd dist/firefox && zip -qr "../figpeek-firefox-$V.xpi" .)
# Keep the Unix scripts executable inside the zip.
(cd native-host && zip -qr "../dist/figpeek-native-host-$V.zip" . -x '__pycache__/*')
echo "Built dist/figpeek-chrome-$V.zip, dist/figpeek-firefox-$V.xpi and dist/figpeek-native-host-$V.zip"
