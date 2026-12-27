#!/usr/bin/env bash
# Downloads the pdf.js prebuilt viewer into ./pdfjs and hooks FigPeek into it.
# Usage: scripts/setup-pdfjs.sh [pdf.js version]
set -euo pipefail

VERSION="${1:-6.5.438}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Downloading pdf.js v$VERSION ..."
curl -fsSL -o "$TMP/pdfjs.zip" \
  "https://github.com/mozilla/pdf.js/releases/download/v$VERSION/pdfjs-$VERSION-dist.zip"
unzip -q "$TMP/pdfjs.zip" -d "$TMP/pdfjs"

rm -rf "$ROOT/pdfjs"
mkdir -p "$ROOT/pdfjs"
cp -R "$TMP/pdfjs/build" "$TMP/pdfjs/web" "$TMP/pdfjs/LICENSE" "$ROOT/pdfjs/"

# Not needed in the extension: source maps, the demo PDF, the debugger.
find "$ROOT/pdfjs" -name '*.map' -delete
rm -f "$ROOT/pdfjs/web/compressed.tracemonkey-pldi-09.pdf" \
      "$ROOT/pdfjs/web/debugger.mjs" "$ROOT/pdfjs/web/debugger.css"

# Hook the add-on in before viewer.mjs, and allow file: URLs to be fetched.
VIEWER="$ROOT/pdfjs/web/viewer.html"
python3 - "$VIEWER" <<'PY'
import sys
path = sys.argv[1]
html = open(path, encoding="utf-8").read()
hook = ('<!-- Modified by FigPeek: added viewer-addon, allowed file: in connect-src. -->\n'
        '  <link rel="stylesheet" href="../../figpeek/viewer-addon.css" />\n'
        '  <script src="../../figpeek/viewer-addon.mjs" type="module"></script>\n'
        '  <script src="viewer.mjs" type="module"></script>')
target = '<script src="viewer.mjs" type="module"></script>'
assert html.count(target) == 1, "viewer.mjs script tag not found"
html = html.replace(target, hook)
csp = "connect-src * blob: data:;"
assert csp in html, "CSP connect-src not found"
html = html.replace(csp, "connect-src * blob: data: file:;")
open(path, "w", encoding="utf-8").write(html)
PY

echo "pdf.js v$VERSION installed into $ROOT/pdfjs"
