#!/usr/bin/env bash
# 為目前的使用者安裝 FigPeek 本機小幫手（macOS / Linux 的 Firefox）。
# 用法：./install.sh [擴充功能 ID]      預設 ID：figpeek@figpeek.local
set -euo pipefail

EXT_ID="${1:-figpeek@figpeek.local}"
HERE="$(cd "$(dirname "$0")" && pwd)"

PY="$(command -v python3 || true)"
if [ -z "$PY" ] || ! "$PY" -c 'import sys; sys.exit(sys.version_info < (3, 8))' 2>/dev/null; then
  echo "需要 Python 3.8 以上（找不到可用的 python3）。" >&2
  exit 1
fi
# Firefox 從 Dock／桌面啟動時 PATH 很短，所以寫入 Python 的絕對路徑。
PY="$("$PY" -c 'import sys; print(sys.executable)')"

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

mkdir -p "$APP_DIR" "$MANIFEST_DIR"
cp "$HERE/figpeek_host.py" "$APP_DIR/figpeek_host.py"
"$PY" - "$PY" "$APP_DIR" "$MANIFEST_DIR/figpeek_host.json" "$EXT_ID" <<'PYEOF'
import json, os, shlex, sys
py, app_dir, manifest, ext_id = sys.argv[1:]
launcher = os.path.join(app_dir, "figpeek-host")
with open(launcher, "w", encoding="utf-8") as f:
    f.write("#!/bin/sh\nexec %s %s\n" % (shlex.quote(py), shlex.quote(os.path.join(app_dir, "figpeek_host.py"))))
os.chmod(launcher, 0o755)
with open(manifest, "w", encoding="utf-8") as f:
    json.dump({
        "name": "figpeek_host",
        "description": "FigPeek: read local PDF files for the FigPeek extension",
        "path": launcher,
        "type": "stdio",
        "allowed_extensions": [ext_id],
    }, f, indent=2, ensure_ascii=False)
    f.write("\n")
PYEOF

echo "已安裝 FigPeek 本機小幫手："
echo "  程式：$APP_DIR"
echo "  設定：$MANIFEST_DIR/figpeek_host.json（只允許 $EXT_ID 使用）"
echo "重新開啟本機 PDF 即可（不必重新啟動 Firefox）。"
