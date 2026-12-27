#!/usr/bin/env bash
# 移除 FigPeek 本機小幫手（macOS / Linux）。
set -euo pipefail
case "$(uname -s)" in
  Darwin)
    APP_DIR="$HOME/Library/Application Support/FigPeek"
    MANIFEST_DIR="$HOME/Library/Application Support/Mozilla/NativeMessagingHosts"
    ;;
  *)
    APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/figpeek"
    MANIFEST_DIR="$HOME/.mozilla/native-messaging-hosts"
    ;;
esac
rm -f "$MANIFEST_DIR/figpeek_host.json" "$APP_DIR/figpeek-host" "$APP_DIR/figpeek_host.py"
rmdir "$APP_DIR" 2>/dev/null || true
echo "已移除 FigPeek 本機小幫手。"
